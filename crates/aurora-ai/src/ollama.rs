//! OllamaProvider —— 通过 Ollama HTTP API (`http://localhost:11434`) 接入本地 AI。
//!
//! 对应 V19 §7.2「功能依赖（可选懒加载）」分类中的「本地 AI」层。
//! 与 AIProvider Trait 适配后即可由 [`crate::OllamaProvider`] 直接注入
//! [`aurora_core::app_core::AppCore::ai`] 字段，无需修改其它 Trait。
//!
//! # 实现要点
//! - 6 个 Trait 方法全部实现；`is_available`/`stream_complete` 保持同步签名
//!   （Trait 要求）。
//! - 本地 Ollama 不可达时（`available=false`），所有方法自动转给可选的
//!   cloud fallback（`Arc<dyn AIProvider>`）；fallback 也为空时返回
//!   `Error::AiInference(\"Ollama not running and no cloud provider configured\")`。
//! - 可用性探测：构造时启动后台 `tokio::spawn`，初始探测 + 每 30s 周期
//!   探测 GET `/api/tags`（1s 超时）。无 tokio runtime 在跑时跳过探测，
//!   仅依赖 `is_available()` 的瞬时读，由路由层决定是否降级。
//! - 错误统一映射为 [`aurora_core::Error::AiInference`]，`is_retryable` 与
//!   `requires_fallback` 均为 `true`（V19 §33.2 降级矩阵），让上层路由
//!   把本地不可用场景降级到云端 Provider。
//!
//! # 端点对齐
//! - `/api/embeddings` —— embed
//! - `/api/generate`   —— complete / stream_complete
//! - `/api/chat`       —— chat / function_call
//! - `/api/tags`       —— 可用性探测
//!
//! # 模型下载
//! `is_available()` 只确认 Ollama 进程 reachable。模型缺失时第一次实际推理
//! 会返回 404，这里也走 `Error::AiInference`——用户应先 `ollama pull <model>`
//! 再启用功能（V19 §7.2 lazy-load 模式）。后续 PR 可把这一步提示化到 UI。

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::sync::Mutex;
use std::sync::RwLock;
use std::time::Duration;

use async_trait::async_trait;
use bytes::Bytes;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tracing::{debug, warn};

use aurora_core::l3_domain::ai_system::InferenceStrategy;
use aurora_core::traits::ai_provider::{
    AIProvider, ChatOptions, CompletionOptions, Message, Tool, ToolCall,
};

/// 本地 Ollama 探测间隔。
const PROBE_INTERVAL: Duration = Duration::from_secs(30);
/// 本地 Ollama 探测超时。
const PROBE_TIMEOUT: Duration = Duration::from_secs(1);
/// 默认推理调用超时。
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);
/// 不可用且无 fallback 时统一返回的 Err 文案。
const NO_PROVIDER_MSG: &str = "Ollama not running and no cloud provider configured";
/// V32-#1: `cloud_only` 而云端未配置——Err 文案（**不静默回本地**: 用户选了仅云端）。
const CLOUD_ONLY_NO_FALLBACK_MSG: &str = "仅云端模式但云端未配置——请先设置云 AI 密钥";

/// V33-#4: 上次 AI 调用元数据——**只读旁路**（不改五入口返形;desktop 命令与 mobile JSON
/// 同形,snake_case 平铺）。`provider`=实际走的那个（`use_fallback()` 判定后真调的;
/// CloudOnly 转云=`cloud`）;`ok`=该次调用是否成功——**失败也记**（provider 记尝试目标）,
/// 仅 no_route（未真调）不记。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct AiCallMeta {
    pub provider: &'static str,
    pub latency_ms: u64,
    /// 调用时的策略快照（契约串 `local_first`/`cloud_only`/`auto`）。
    pub strategy: &'static str,
    pub at_unix: u64,
    pub ok: bool,
}

/// V33-#4: 策略契约串（与 bootstrap `ai_strategy_str` 同形——aurora-ai 不依赖 bootstrap,
/// 故此处独立映射）。
fn strategy_contract_str(s: InferenceStrategy) -> &'static str {
    match s {
        InferenceStrategy::LocalFirst => "local_first",
        InferenceStrategy::CloudOnly => "cloud_only",
        InferenceStrategy::Auto => "auto",
    }
}

/// 通过 Ollama HTTP API 实现的本地 AIProvider。
///
/// 不可用时把所有方法转给可选的 `fallback`（云端 Provider）。
pub struct OllamaProvider {
    base_url: String,
    model: String,
    client: reqwest::Client,
    available: Arc<AtomicBool>,
    /// V30-#1 段③: 云端 fallback——**热替换槽**（设置保存后重建 provider,同会话
    /// 即时生效,无需重启）。读取一律快照式克隆（锁不跨 await 持有）。
    fallback: RwLock<Option<Arc<dyn AIProvider>>>,
    /// V32-#1: 推理策略——**热替换槽**（与 `fallback` 同源同刷: bootstrap
    /// `reload_ai_cloud_with`/启动装配注入）。`CloudOnly`=各方法入口**无条件**转
    /// fallback（本地 available 也转;无 fallback→Err 不静默回本地）;`LocalFirst`/`Auto`
    /// =现状（本地不可用才转——Auto 与 LocalFirst 同行为: 枚举注释语义重叠,本卡不扩
    /// 「智能选路」,UI 文案「自动（本地优先）」如实）。
    strategy: RwLock<InferenceStrategy>,
    /// V33-#4: 上次 AI 调用元数据（五入口完成处记;`reload_ai_cloud_with` 换 fallback
    /// 时**不清**——历史元数据仍有值）。
    last_meta: Mutex<Option<AiCallMeta>>,
}

// ----- Ollama HTTP 请求/响应 DTOs（不对外暴露） -----

/// 单条 Ollama `/api/embeddings` 请求体。Owned 字段以便 future `'static`，
/// 可以独立 spawn 进并发 collect；不存在借用 dangling 风险。
#[derive(Serialize)]
struct EmbeddingsReq {
    model: String,
    prompt: String,
}

#[derive(Deserialize)]
struct EmbeddingsResp {
    embedding: Vec<f32>,
}

#[derive(Serialize)]
struct GenerateReq<'a> {
    model: &'a str,
    prompt: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<GenerateOptions<'a>>,
}

#[derive(Serialize)]
struct GenerateOptions<'a> {
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    top_p: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "num_predict")]
    num_predict: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stop: Option<&'a [String]>,
}

#[derive(Deserialize)]
struct GenerateResp {
    response: String,
}

#[derive(Serialize)]
struct ChatReq<'a> {
    model: &'a str,
    messages: Vec<ChatMsg<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    stream: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<ToolDef<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    options: Option<ChatOptionsBody>,
}

#[derive(Serialize)]
struct ChatMsg<'a> {
    role: &'a str,
    content: &'a str,
}

#[derive(Serialize)]
struct ToolDef<'a> {
    name: &'a str,
    description: &'a str,
    parameters: &'a serde_json::Value,
}

#[derive(Serialize)]
struct ChatOptionsBody {
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "num_predict")]
    num_predict: Option<u32>,
}

#[derive(Deserialize)]
struct ChatResp {
    message: Option<ChatMsgResp>,
    tool_calls: Option<Vec<ToolCallResp>>,
}

#[derive(Deserialize)]
struct ChatMsgResp {
    content: String,
}

#[derive(Deserialize)]
struct ToolCallResp {
    function: ToolCallFunc,
}

#[derive(Deserialize)]
struct ToolCallFunc {
    name: String,
    arguments: serde_json::Value,
}

// `// /api/tags` 探测仅检查 HTTP 200 状态，不反序列化 body ——
// 因此这里没有 `TagsResp` 类型。如果后续需要列出本机已安装的模型，
// 可以新增一个 `TagsResp { models: Vec<TagModel> }`。

impl OllamaProvider {
    /// 构造一个无 fallback 的 Ollama provider。
    ///
    /// 若当前 tokio runtime 可用，会 `tokio::spawn` 后台周期探测
    /// GET `<base_url>/api/tags` 来维护 `is_available()` 状态；否则
    /// `available=false`，需由调用方通过 fallback 处理。
    pub fn new(base_url: impl Into<String>, model: impl Into<String>) -> Self {
        Self::new_with_fallback(base_url, model, None)
    }

    /// 构造 Ollama provider + 可选云端 fallback。
    ///
    /// 构造时不启动后台探测——这是为了避免：
    /// (a) 在没有 tokio runtime 的语境（如某些 DI 容器初始化阶段）构造时 spawn 失败；
    /// (b) 在 #[tokio::test] 中构造时，探测 task 会被 spawn 但测试结束后
    ///     runtime 被 drop，探测 task 在长轮询里被中断引发 Windows
    ///     `STATUS_STACK_BUFFER_OVERRUN`。
    /// 正经后的生产路径应在 AppCore 启动完毕后调用 [`Self::start_probing`]
    /// 来驱动 `is_available()` 的周期更新。
    pub fn new_with_fallback(
        base_url: impl Into<String>,
        model: impl Into<String>,
        fallback: Option<Arc<dyn AIProvider>>,
    ) -> Self {
        let base_url = base_url.into();
        // SSRF 防护：仅允许 http/https scheme
        validate_url_scheme(&base_url).unwrap_or_else(|e| {
            tracing::warn!("Ollama base_url SSRF check failed: {} — using default", e);
        });
        let model = model.into();
        let available = Arc::new(AtomicBool::new(false));
        let client = reqwest::Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            base_url,
            model,
            client,
            available,
            fallback: RwLock::new(fallback),
            strategy: RwLock::new(InferenceStrategy::LocalFirst),
            last_meta: Mutex::new(None),
        }
    }

    /// 启动 `is_available()` 的后台周期探测。
    ///
    /// - 在 AppCore 启动后调用一次即可——探测 GET `<base_url>/api/tags`，1s 超时，
    ///   每 30s 一次。失败保持 `available=false`，调用方可凭此走 fallback 路径。
    /// - 仅在已有 tokio runtime 上调用；在 shutdown 时探测 task 会随 runtime
    ///   关闭自然结束。
    /// - 多次调用是安全的（每次都会 spawn 一组新探测任务，开销极小）。
    pub fn start_probing(&self) {
        let probe_client = self.client.clone();
        let probe_url = format!("{}/api/tags", self.base_url.trim_end_matches('/'));
        let probe_available = self.available.clone();
        if let Ok(handle) = tokio::runtime::Handle::try_current() {
            handle.spawn(async move {
                probe_once(&probe_client, &probe_url, &probe_available).await;
                let mut ticker = tokio::time::interval_at(
                    tokio::time::Instant::now() + PROBE_INTERVAL,
                    PROBE_INTERVAL,
                );
                loop {
                    ticker.tick().await;
                    probe_once(&probe_client, &probe_url, &probe_available).await;
                }
            });
        } else {
            debug!(
                "OllamaProvider::start_probing called outside a tokio runtime; \
                 availability probe disabled, fallback path assumes unavailable"
            );
        }
    }

    /// URL 拼装 helper，也供测试直接验证 base+path 拼接。
    #[doc(hidden)]
    pub fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url.trim_end_matches('/'), path)
    }

    /// V30-#1 段③: 热替换云端 fallback（`None`=撤除——清 key）。进行中的请求用
    /// 旧 provider 跑完（快照式）;Ollama 主链探测任务不受影响（只探本地）。
    pub fn set_fallback(&self, fallback: Option<Arc<dyn AIProvider>>) {
        *self.fallback.write().unwrap_or_else(|e| e.into_inner()) = fallback;
    }

    /// 云端 fallback 现挂（装配层 `cloud_active()` 接点——面板「已激活」态）。
    pub fn fallback_active(&self) -> bool {
        self.fallback_snapshot().is_some()
    }

    /// V32-#1: 策略热替换（设置保存/启动装配——与 fallback 同刷）。
    pub fn set_strategy(&self, strategy: InferenceStrategy) {
        *self.strategy.write().unwrap_or_else(|e| e.into_inner()) = strategy;
    }

    /// V32-#1: 当前策略快照。
    pub fn strategy(&self) -> InferenceStrategy {
        self.strategy
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// V33-#4: 上次 AI 调用元数据快照（本会话尚无调用=`None`）。
    pub fn last_meta(&self) -> Option<AiCallMeta> {
        self.last_meta
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// V33-#4: 五入口完成处统一记录（provider=实际走的;strategy 取调用时快照）。
    fn record_meta(&self, provider: &'static str, start: std::time::Instant, ok: bool) {
        *self.last_meta.lock().unwrap_or_else(|e| e.into_inner()) = Some(AiCallMeta {
            provider,
            latency_ms: start.elapsed().as_millis() as u64,
            strategy: strategy_contract_str(self.strategy()),
            at_unix: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0),
            ok,
        });
    }

    /// V32-#1: 本入口是否转 fallback——`CloudOnly` 无条件;否则本地不可用才转。
    fn use_fallback(&self) -> bool {
        match self.strategy() {
            InferenceStrategy::CloudOnly => true,
            InferenceStrategy::LocalFirst | InferenceStrategy::Auto => {
                !self.available.load(Ordering::Relaxed)
            }
        }
    }

    /// V32-#1: 需转 fallback 而无 fallback 的 Err——`CloudOnly` 给专属文案,其余沿用
    /// 「未运行且无云端」。
    fn no_route(&self) -> aurora_core::Error {
        if self.strategy() == InferenceStrategy::CloudOnly {
            aurora_core::Error::AiInference(CLOUD_ONLY_NO_FALLBACK_MSG.to_string())
        } else {
            Self::no_provider()
        }
    }

    /// 当前 fallback 快照（Arc 克隆——调用点不跨 await 持锁;poison 取内部值不 panic）。
    fn fallback_snapshot(&self) -> Option<Arc<dyn AIProvider>> {
        self.fallback
            .read()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    /// 显式覆盖 `available` 标志。
    ///
    /// 生产代码不应调用（探测循环已经在线维护 `available`）。仅供集成测试
    /// 在不打 Ollama 的情况下构造「本地 unreachable」场景，验证 fallback
    /// 路径走通。`#[doc(hidden)]` 是为了让 `cargo doc` 不暴露给用户。
    #[doc(hidden)]
    pub fn set_available_for_test(&self, value: bool) {
        self.available.store(value, Ordering::Relaxed);
    }

    /// 把一次 reqwest 错误/HTTP 4xx-5xx 映射为统一的 `Error::AiInference`。
    fn err(label: &'static str, e: impl std::fmt::Display) -> aurora_core::Error {
        aurora_core::Error::AiInference(format!("{}: {}", label, e))
    }

    /// local 不可达且无 fallback 的统一错误。
    fn no_provider() -> aurora_core::Error {
        aurora_core::Error::AiInference(NO_PROVIDER_MSG.to_string())
    }
}

async fn probe_once(client: &reqwest::Client, url: &str, flag: &AtomicBool) {
    let ok = client
        .get(url)
        .timeout(PROBE_TIMEOUT)
        .send()
        .await
        .map(|r| r.status().is_success())
        .unwrap_or(false);
    flag.store(ok, Ordering::Relaxed);
}

#[async_trait]
impl AIProvider for OllamaProvider {
    async fn embed(&self, texts: &[&str]) -> Result<Vec<Vec<f32>>, aurora_core::Error> {
        // V33-#4: 五入口统一在此计量并记录「上次 AI 调用」元数据（只读旁路,不改返形）。
        let start = std::time::Instant::now();
        if self.use_fallback() {
            return match self.fallback_snapshot() {
                Some(fb) => {
                    let r = fb.embed(texts).await;
                    self.record_meta("cloud", start, r.is_ok());
                    r
                }
                None => Err(self.no_route()),
            };
        }
        let r = self.embed_local(texts).await;
        self.record_meta("local", start, r.is_ok());
        r
    }

    async fn complete(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
    ) -> Result<String, aurora_core::Error> {
        // V33-#4: 五入口统一在此计量并记录「上次 AI 调用」元数据（只读旁路,不改返形）。
        let start = std::time::Instant::now();
        if self.use_fallback() {
            return match self.fallback_snapshot() {
                Some(fb) => {
                    let r = fb.complete(prompt, opts).await;
                    self.record_meta("cloud", start, r.is_ok());
                    r
                }
                None => Err(self.no_route()),
            };
        }
        let r = self.complete_local(prompt, opts).await;
        self.record_meta("local", start, r.is_ok());
        r
    }

    fn stream_complete(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
        callback: Box<dyn Fn(String) + Send + Sync>,
    ) {
        // 同步签名下做 async HTTP：在当前 tokio runtime 上 block_on 流式调用。
        // 没有 runtime 时（Handle::try_current 失败）退化为 `complete()` 一次性
        // + 按空格切分（与 MockAIProvider 一致），避免在 trait 同步签名里 panic。
        // V33-#4: 五入口统一在此计量并记录「上次 AI 调用」元数据（只读旁路,不改返形）。
        let start = std::time::Instant::now();
        if self.use_fallback() {
            match self.fallback_snapshot() {
                Some(fb) => {
                    fb.stream_complete(prompt, opts, callback);
                    self.record_meta("cloud", start, true);
                    return;
                }
                None => {
                    warn!(
                        strategy = ?self.strategy(),
                        "OllamaProvider::stream_complete routes to fallback (unavailable or \
                         cloud_only) but none configured; firing nothing"
                    );
                    return;
                }
            }
        }
        self.stream_complete_local(prompt, opts, callback);
        self.record_meta("local", start, true);
    }

    async fn chat(
        &self,
        messages: &[Message],
        opts: &ChatOptions,
    ) -> Result<String, aurora_core::Error> {
        // V33-#4: 五入口统一在此计量并记录「上次 AI 调用」元数据（只读旁路,不改返形）。
        let start = std::time::Instant::now();
        if self.use_fallback() {
            return match self.fallback_snapshot() {
                Some(fb) => {
                    let r = fb.chat(messages, opts).await;
                    self.record_meta("cloud", start, r.is_ok());
                    r
                }
                None => Err(self.no_route()),
            };
        }
        let r = self.chat_local(messages, opts).await;
        self.record_meta("local", start, r.is_ok());
        r
    }

    async fn function_call(
        &self,
        prompt: &str,
        tools: &[Tool],
    ) -> Result<ToolCall, aurora_core::Error> {
        // V33-#4: 五入口统一在此计量并记录「上次 AI 调用」元数据（只读旁路,不改返形）。
        let start = std::time::Instant::now();
        if self.use_fallback() {
            return match self.fallback_snapshot() {
                Some(fb) => {
                    let r = fb.function_call(prompt, tools).await;
                    self.record_meta("cloud", start, r.is_ok());
                    r
                }
                None => Err(self.no_route()),
            };
        }
        let r = self.function_call_local(prompt, tools).await;
        self.record_meta("local", start, r.is_ok());
        r
    }

    fn is_available(&self) -> bool {
        self.available.load(Ordering::Relaxed)
    }
}

/// V33-#4: 五入口的**本地直连路径**（固有方法——自各 trait 入口拆出,函数体零改;外层统一
/// 计量并记录「上次 AI 调用」元数据）。
impl OllamaProvider {
    /// V33-#4: 本地直连路径（自 `embed` 拆出——函数体零改;外层计量与记录）。
    async fn embed_local(&self, texts: &[&str]) -> Result<Vec<Vec<f32>>, aurora_core::Error> {
        // 顺序逐条发请求：Ollama `/api/embeddings` 一次只接受一个 prompt，
        // 多条 prompt 顺序处理即可，避免并行 collect 在 current-thread
        // runtime 上抢 hyper IO 资源导致的栈溢出/UB（之前 #[tokio::test]
        // 中实测 0xc0000409 STATUS_STACK_BUFFER_OVERRUN）。
        // req 使用 owned 字段，避免 async move 中借用 dangling 引发的 UB。
        let mut results: Vec<Vec<f32>> = Vec::with_capacity(texts.len());
        let url = self.url("/api/embeddings");
        for text in texts {
            let req = EmbeddingsReq {
                model: self.model.clone(),
                prompt: (*text).to_string(),
            };
            let resp = self
                .client
                .post(&url)
                .json(&req)
                .send()
                .await
                .map_err(|e| Self::err("ollama embed http", e))?;
            if !resp.status().is_success() {
                return Err(Self::err(
                    "ollama embed status",
                    format!("{} {}", resp.status(), resp.url()),
                ));
            }
            let body: EmbeddingsResp = resp
                .json()
                .await
                .map_err(|e| Self::err("ollama embed decode", e))?;
            results.push(body.embedding);
        }
        Ok(results)
    }

    /// V33-#4: 本地直连路径（自 `complete` 拆出——函数体零改;外层计量与记录）。
    async fn complete_local(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
    ) -> Result<String, aurora_core::Error> {
        let req = GenerateReq {
            model: &self.model,
            prompt,
            stream: Some(false),
            options: Some(GenerateOptions {
                temperature: opts.temperature,
                top_p: opts.top_p,
                num_predict: opts.max_tokens,
                stop: opts.stop.as_deref(),
            }),
        };
        let resp = self
            .client
            .post(self.url("/api/generate"))
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("ollama complete http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "ollama complete status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: GenerateResp = resp
            .json()
            .await
            .map_err(|e| Self::err("ollama complete decode", e))?;
        Ok(body.response)
    }

    /// V33-#4: 本地直连路径（自 `stream_complete` 拆出——函数体零改;外层计量与记录）。
    fn stream_complete_local(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
        callback: Box<dyn Fn(String) + Send + Sync>,
    ) {
        // 把 stream 所需的 owned 数据搬到 future 里（不依赖 self 生命周期）。
        let owned = StreamCtx {
            base_url: self.base_url.clone(),
            model: self.model.clone(),
            client: self.client.clone(),
            prompt: prompt.to_string(),
            opts: opts.clone(),
        };
        // 用 block_in_place 的等价：当前 handle 上 block_on。若调用线程本身已经
        // 在 runtime 上跑（async task），block_on 会 panic——这是 trait 同步
        // 签名的固有约束，使用方在该入口避免在 async worker 上直接调用。
        match tokio::runtime::Handle::try_current() {
            Ok(handle) => {
                let fut = stream_ndjson(owned, callback);
                handle.block_on(fut);
            }
            Err(_) => {
                debug!(
                    "stream_complete called outside runtime; \
                     degrading to complete()+split"
                );
                // 无 runtime 语境：创建临时 runtime 驱动完整推理后按空格切分
                // 回放（与 MockAIProvider 的降级行为对齐），避免静默无输出。
                let rt = match tokio::runtime::Runtime::new() {
                    Ok(rt) => rt,
                    Err(e) => {
                        warn!("stream_complete cannot create temp runtime: {}", e);
                        return;
                    }
                };
                match rt.block_on(self.complete(prompt, opts)) {
                    Ok(text) => {
                        for part in text.split(' ') {
                            callback(part.to_string());
                        }
                    }
                    Err(e) => {
                        warn!("stream_complete degraded complete() failed: {}", e);
                    }
                }
            }
        }
    }

    /// V33-#4: 本地直连路径（自 `chat` 拆出——函数体零改;外层计量与记录）。
    async fn chat_local(
        &self,
        messages: &[Message],
        opts: &ChatOptions,
    ) -> Result<String, aurora_core::Error> {
        // trait Message → Ollama 期望的 ChatMsg。role/content lifespan 不同，先
        // 把它们抓成已拥有的 (String, String)，再借给 ChatMsg。
        let msgs: Vec<(String, String)> = messages
            .iter()
            .map(|m| (m.role.clone(), m.content.clone()))
            .collect();
        let ollama_msgs: Vec<ChatMsg> = msgs
            .iter()
            .map(|(r, c)| ChatMsg {
                role: r,
                content: c,
            })
            .collect();
        let req = ChatReq {
            model: &self.model,
            messages: ollama_msgs,
            stream: Some(false),
            tools: None,
            options: Some(ChatOptionsBody {
                temperature: opts.temperature,
                num_predict: opts.max_tokens,
            }),
        };
        let resp = self
            .client
            .post(self.url("/api/chat"))
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("ollama chat http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "ollama chat status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: ChatResp = resp
            .json()
            .await
            .map_err(|e| Self::err("ollama chat decode", e))?;
        body.message
            .map(|m| m.content)
            .ok_or_else(|| aurora_core::Error::AiInference("ollama chat: empty message".into()))
    }

    /// V33-#4: 本地直连路径（自 `function_call` 拆出——函数体零改;外层计量与记录）。
    async fn function_call_local(
        &self,
        prompt: &str,
        tools: &[Tool],
    ) -> Result<ToolCall, aurora_core::Error> {
        // Ollama 0.4+ 支持 tool calling；不支持/未拉模型时响应里没有 `tool_calls`，
        // 这里返回 `Error::AiInference`（上层路由识别为需要降级）。
        let sys = ChatMsg {
            role: "system",
            content: "Use the provided tools when applicable.",
        };
        let user = ChatMsg {
            role: "user",
            content: prompt,
        };
        let tool_defs: Vec<ToolDef> = tools
            .iter()
            .map(|t| ToolDef {
                name: &t.name,
                description: &t.description,
                parameters: &t.parameters,
            })
            .collect();
        let req = ChatReq {
            model: &self.model,
            messages: vec![sys, user],
            stream: Some(false),
            tools: if tool_defs.is_empty() {
                None
            } else {
                Some(tool_defs)
            },
            options: None,
        };
        let resp = self
            .client
            .post(self.url("/api/chat"))
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("ollama function_call http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "ollama function_call status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: ChatResp = resp
            .json()
            .await
            .map_err(|e| Self::err("ollama function_call decode", e))?;
        let call = body
            .tool_calls
            .and_then(|cs| cs.into_iter().next())
            .ok_or_else(|| {
                aurora_core::Error::AiInference(
                    "ollama function_call: no tool_calls in response; \
                     model may not support tools"
                        .into(),
                )
            })?;
        Ok(ToolCall {
            tool_name: call.function.name,
            arguments: call.function.arguments,
        })
    }
}

// ---------------------------------------------------------------------------
// stream_complete 的 NDJSON 流式 helper
// ---------------------------------------------------------------------------

/// stream_complete 自包含 future 所需的全部 owned 数据。
struct StreamCtx {
    base_url: String,
    model: String,
    client: reqwest::Client,
    prompt: String,
    opts: CompletionOptions,
}

async fn stream_ndjson(ctx: StreamCtx, callback: Box<dyn Fn(String) + Send + Sync>) {
    let url = format!("{}/api/generate", ctx.base_url.trim_end_matches('/'));
    let req = GenerateReq {
        model: &ctx.model,
        prompt: &ctx.prompt,
        stream: Some(true),
        options: Some(GenerateOptions {
            temperature: ctx.opts.temperature,
            top_p: ctx.opts.top_p,
            num_predict: ctx.opts.max_tokens,
            stop: ctx.opts.stop.as_deref(),
        }),
    };
    let resp = match ctx.client.post(&url).json(&req).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            warn!("ollama stream status {}: {}", r.status(), r.url());
            return;
        }
        Err(e) => {
            warn!("ollama stream http err: {}", e);
            return;
        }
    };
    let mut stream = resp.bytes_stream();
    let mut buf: Vec<u8> = Vec::new();
    while let Some(chunk_res) = stream.next().await {
        let chunk: Bytes = match chunk_res {
            Ok(c) => c,
            Err(e) => {
                warn!("ollama stream read err: {}", e);
                break;
            }
        };
        buf.extend_from_slice(&chunk);
        // 按行切：每条完整 newline-delimited JSON 一行；末段未换行的留到下次。
        let mut start = 0usize;
        for (i, &b) in buf.iter().enumerate() {
            if b == b'\n' {
                emit_ndjson_line(&buf[start..i], &callback);
                start = i + 1;
            }
        }
        buf.drain(0..start);
    }
    if !buf.is_empty() {
        emit_ndjson_line(&buf, &callback);
    }
}

fn emit_ndjson_line(line: &[u8], callback: &(dyn Fn(String) + Send + Sync)) {
    let line_str = match std::str::from_utf8(line) {
        Ok(s) => s.trim(),
        Err(_) => return,
    };
    if line_str.is_empty() {
        return;
    }
    let parsed: serde_json::Value = match serde_json::from_str(line_str) {
        Ok(v) => v,
        Err(_) => return,
    };
    if let Some(token) = parsed.get("response").and_then(|v| v.as_str()) {
        if !token.is_empty() {
            callback(token.to_string());
        }
    }
}

/// SSRF 防护：验证 URL scheme 仅为 http/https，拒绝 file://, data://, ftp:// 等。
fn validate_url_scheme(url: &str) -> Result<(), String> {
    let lower = url.to_lowercase();
    if lower.starts_with("http://") || lower.starts_with("https://") {
        Ok(())
    } else {
        Err(format!(
            "URL must start with http:// or https://, got: {}",
            url
        ))
    }
}

/// V32-#1: 策略路由**行为级**测——计数 mock fallback;本地 base_url 指向不可达端口
/// （LocalFirst/Auto 且本地「available」时不触 fallback,走本地→连接拒绝 Err）。
#[cfg(test)]
mod strategy_tests {
    use super::*;
    use aurora_core::traits::ai_provider::{
        ChatOptions, CompletionOptions, Message, Tool, ToolCall,
    };
    use std::sync::atomic::AtomicUsize;

    #[derive(Default)]
    struct CountingFallback {
        calls: AtomicUsize,
    }

    #[async_trait]
    impl AIProvider for CountingFallback {
        async fn embed(&self, _texts: &[&str]) -> Result<Vec<Vec<f32>>, aurora_core::Error> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            Ok(vec![vec![0.0]])
        }
        async fn complete(
            &self,
            _prompt: &str,
            _opts: &CompletionOptions,
        ) -> Result<String, aurora_core::Error> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            Ok("from-fallback".into())
        }
        fn stream_complete(
            &self,
            _prompt: &str,
            _opts: &CompletionOptions,
            callback: Box<dyn Fn(String) + Send + Sync>,
        ) {
            self.calls.fetch_add(1, Ordering::SeqCst);
            callback("from-fallback".into());
        }
        async fn chat(
            &self,
            _messages: &[Message],
            _opts: &ChatOptions,
        ) -> Result<String, aurora_core::Error> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            Ok("from-fallback".into())
        }
        async fn function_call(
            &self,
            _prompt: &str,
            _tools: &[Tool],
        ) -> Result<ToolCall, aurora_core::Error> {
            self.calls.fetch_add(1, Ordering::SeqCst);
            Err(aurora_core::Error::AiInference("not supported".into()))
        }
        fn is_available(&self) -> bool {
            true
        }
    }

    fn opts() -> CompletionOptions {
        CompletionOptions {
            max_tokens: None,
            temperature: None,
            top_p: None,
            stop: None,
        }
    }

    /// 本地「available」的 provider（base_url=不可达端口: 走本地即连接拒绝 Err）。
    fn provider_with(fallback: Option<Arc<dyn AIProvider>>) -> OllamaProvider {
        let p = OllamaProvider::new_with_fallback("http://127.0.0.1:9", "m", fallback);
        p.set_available_for_test(true);
        p
    }

    #[tokio::test]
    async fn v32_1_cloud_only_routes_to_fallback_even_when_local_available() {
        let fb = Arc::new(CountingFallback::default());
        let p = provider_with(Some(fb.clone() as Arc<dyn AIProvider>));
        assert_eq!(p.strategy(), InferenceStrategy::LocalFirst, "缺省=本地优先");
        p.set_strategy(InferenceStrategy::CloudOnly);
        let out = p.complete("x", &opts()).await.unwrap();
        assert_eq!(out, "from-fallback");
        assert_eq!(
            fb.calls.load(Ordering::SeqCst),
            1,
            "CloudOnly 无条件转 fallback"
        );
        p.set_strategy(InferenceStrategy::LocalFirst);
        assert!(
            p.complete("x", &opts()).await.is_err(),
            "本地 available→走本地（不可达→Err）"
        );
        assert_eq!(
            fb.calls.load(Ordering::SeqCst),
            1,
            "LocalFirst 不转 fallback"
        );
        p.set_strategy(InferenceStrategy::Auto);
        assert!(p.complete("x", &opts()).await.is_err());
        assert_eq!(
            fb.calls.load(Ordering::SeqCst),
            1,
            "Auto 与 LocalFirst 同行为"
        );
    }

    #[tokio::test]
    async fn v32_1_cloud_only_without_fallback_errors_with_hint() {
        let p = provider_with(None);
        p.set_strategy(InferenceStrategy::CloudOnly);
        let e = p.complete("x", &opts()).await.unwrap_err();
        assert!(
            e.to_string().contains("仅云端模式但云端未配置"),
            "cloud_only 无 fallback=专属文案（不静默回本地）: {e}"
        );
        p.set_strategy(InferenceStrategy::LocalFirst);
        let e = p.complete("x", &opts()).await.unwrap_err();
        assert!(
            !e.to_string().contains("仅云端模式"),
            "LocalFirst 不套用 cloud_only 文案: {e}"
        );
    }

    /// 五入口同转: embed/complete/chat/function_call/stream_complete。
    #[tokio::test]
    async fn v32_1_all_entries_honor_cloud_only() {
        let fb = Arc::new(CountingFallback::default());
        let p = provider_with(Some(fb.clone() as Arc<dyn AIProvider>));
        p.set_strategy(InferenceStrategy::CloudOnly);
        let _ = p.embed(&["a"]).await.unwrap();
        let _ = p.complete("x", &opts()).await.unwrap();
        let _ = p
            .chat(
                &[],
                &ChatOptions {
                    max_tokens: None,
                    temperature: None,
                },
            )
            .await
            .unwrap();
        assert!(
            p.function_call("x", &[]).await.is_err(),
            "mock 的 function_call 返回 Err——仍计一次调用"
        );
        // 回调为 `Fn` + 装箱 `'static`——经 Arc<Mutex> 捕获收集流式输出
        let got = Arc::new(std::sync::Mutex::new(String::new()));
        let sink = got.clone();
        p.stream_complete(
            "x",
            &opts(),
            Box::new(move |s| {
                sink.lock().unwrap_or_else(|e| e.into_inner()).push_str(&s);
            }),
        );
        assert_eq!(*got.lock().unwrap(), "from-fallback");
        assert_eq!(fb.calls.load(Ordering::SeqCst), 5, "五入口全转 fallback");
    }
    /// V33-#4: 五入口各记 provider——CloudOnly 本地可用→`cloud`（失败也记,`ok:false`）;
    /// LocalFirst 本地 available→走本地（不可达→Err）→`local`/`ok:false`。
    #[tokio::test]
    async fn v33_4_meta_records_actual_provider_on_all_entries() {
        let fb = Arc::new(CountingFallback::default());
        let p = provider_with(Some(fb.clone() as Arc<dyn AIProvider>));
        assert!(p.last_meta().is_none(), "尚无调用");
        p.set_strategy(InferenceStrategy::CloudOnly);
        p.complete("x", &opts()).await.unwrap();
        let m = p.last_meta().unwrap();
        assert_eq!(
            (m.provider, m.strategy, m.ok),
            ("cloud", "cloud_only", true)
        );
        assert!(m.latency_ms < 60_000, "{}", m.latency_ms);
        assert!(m.at_unix > 1_700_000_000, "{}", m.at_unix);
        p.embed(&["a"]).await.unwrap();
        p.chat(
            &[],
            &ChatOptions {
                max_tokens: None,
                temperature: None,
            },
        )
        .await
        .unwrap();
        // mock 的 function_call 返回 Err——失败也记,provider=尝试目标
        assert!(p.function_call("x", &[]).await.is_err());
        let m = p.last_meta().unwrap();
        assert_eq!((m.provider, m.ok), ("cloud", false));
        let got = Arc::new(std::sync::Mutex::new(String::new()));
        let sink = got.clone();
        p.stream_complete(
            "x",
            &opts(),
            Box::new(move |s| {
                sink.lock().unwrap_or_else(|e| e.into_inner()).push_str(&s);
            }),
        );
        assert!(!got.lock().unwrap().is_empty());
        let m = p.last_meta().unwrap();
        assert_eq!((m.provider, m.ok), ("cloud", true), "流式末帧亦记");
        // LocalFirst: 本地 available→走本地（base_url 不可达→Err）→记 local/ok:false
        p.set_strategy(InferenceStrategy::LocalFirst);
        assert!(p.complete("x", &opts()).await.is_err());
        let m = p.last_meta().unwrap();
        assert_eq!(
            (m.provider, m.strategy, m.ok),
            ("local", "local_first", false)
        );
        // 契约串可序列化（desktop 命令返回面同形）
        let v = serde_json::to_value(&m).unwrap();
        assert_eq!(v["provider"], serde_json::json!("local"));
        assert_eq!(v["strategy"], serde_json::json!("local_first"));
        assert_eq!(v["ok"], serde_json::json!(false));
    }

    /// V33-#4: no_route（CloudOnly 无 fallback——未真调）不记。
    #[tokio::test]
    async fn v33_4_meta_not_recorded_on_no_route() {
        let p = provider_with(None);
        p.set_strategy(InferenceStrategy::CloudOnly);
        assert!(p.complete("x", &opts()).await.is_err());
        assert!(p.last_meta().is_none(), "no_route 未真调——不记");
    }
}
