//! OpenAiCompatProvider —— OpenAI 兼容端点（`/v1/chat/completions` + `/v1/embeddings`）的最小实现。
//!
//! 仅用作 [`crate::OllamaProvider`] 的云端 fallback（V19 §7.2「本地不可用降级
//! 云端」策略）：构造前若 `cloud_api_key` 缺失则 `is_available()=false`，路由层
//! 据此跳过。
//!
//! # 范围
//! 本轮 NOT 一个完整 OpenAI SDK；只支持最小集：
//! - `complete` → `/v1/chat/completions` 单 turn
//! - `chat` → `/v1/chat/completions` 多 turn
//! - `embed` → `/v1/embeddings`
//! - `stream_complete` → 同 MockAIProvider 退化模式：先调 `chat` 再按空格切分
//!   （不实现真正的 SSE streaming，避免引入 eventsource 依赖）
//! - `function_call` → 调 `/v1/chat/completions` 带 `tools`，解析 `tool_calls[0]`
//! - `is_available` → `cloud_api_key.is_some() && !cloud_base_url.is_empty()`
//!
//! 后续轮次（V19 §28.3 OpenAI 云端全套）如需真实 streaming/批 embed/异步透传，
//! 再升级这一文件，或替换为更完整的 crate。

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use tracing::warn;

use aurora_core::traits::ai_provider::{
    AIProvider, ChatOptions, CompletionOptions, Message, Tool, ToolCall,
};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// 策略检查闭包类型（装配层适配 `PolicyGate::guard` 注入）。
pub type PolicyCheck = std::sync::Arc<dyn Fn(&str) -> Result<(), aurora_core::Error> + Send + Sync>;

/// V30-#1 段②（一元门——key 即开）下 base_url/model 未设时的缺省值（OpenAI 兼容;
/// 装配层解析——`new("")` 会按 SSRF 检查禁用 provider,不可直传空串）。
pub const DEFAULT_BASE_URL: &str = "https://api.openai.com/v1";
pub const DEFAULT_MODEL: &str = "gpt-4o-mini";

/// OpenAI 兼容云端 AIProvider（最小实现，专做 OllamaProvider 的 fallback）。
pub struct OpenAiCompatProvider {
    base_url: String,
    api_key: String,
    model: String,
    client: reqwest::Client,
    available: AtomicBool,
    /// DK-10 第一切片：当前工作区上下文（Some(ws) 时所有出网请求前过策略 guard）。
    workspace: std::sync::RwLock<Option<String>>,
    /// 策略检查闭包（装配层把 `PolicyGate::guard` 适配进来；None = 不启用云端策略）。
    policy_check: Option<PolicyCheck>,
}

// ----- OpenAI 兼容请求/响应 DTOs（不对外暴露）-----

#[derive(Serialize)]
struct ChatCompletionsReq<'a> {
    model: &'a str,
    messages: Vec<ChatMsg<'a>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    max_tokens: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    temperature: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "top_p")]
    top_p: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "stop")]
    stop: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    tools: Option<Vec<ToolDef<'a>>>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "tool_choice")]
    tool_choice: Option<String>,
}

#[derive(Serialize)]
struct ChatMsg<'a> {
    role: &'a str,
    content: &'a str,
}

#[derive(Serialize)]
struct ToolDef<'a> {
    #[serde(rename = "type")]
    ty: &'a str,
    function: ToolFunctionDef<'a>,
}

#[derive(Serialize)]
struct ToolFunctionDef<'a> {
    name: &'a str,
    description: &'a str,
    parameters: &'a serde_json::Value,
}

#[derive(Deserialize)]
struct ChatCompletionsResp {
    choices: Vec<ChatChoice>,
}

#[derive(Deserialize)]
struct ChatChoice {
    message: ChatChoiceMsg,
}

#[derive(Deserialize)]
struct ChatChoiceMsg {
    content: Option<String>,
    #[serde(rename = "tool_calls")]
    tool_calls: Option<Vec<ChatToolCall>>,
}

#[derive(Deserialize)]
struct ChatToolCall {
    function: ChatToolCallFunc,
}

#[derive(Deserialize)]
struct ChatToolCallFunc {
    name: String,
    arguments: serde_json::Value,
}

#[derive(Serialize)]
struct EmbeddingsReq<'a> {
    model: &'a str,
    input: Vec<&'a str>,
}

#[derive(Deserialize)]
struct EmbeddingsResp {
    data: Vec<EmbeddingsItem>,
}

#[derive(Deserialize)]
struct EmbeddingsItem {
    embedding: Vec<f32>,
}

impl OpenAiCompatProvider {
    /// 构造；若 `api_key` 为空，`is_available()=false` 占位。
    pub fn new(
        base_url: impl Into<String>,
        api_key: impl Into<String>,
        model: impl Into<String>,
    ) -> Self {
        let base_url = base_url.into();
        let api_key = api_key.into();
        let model = model.into();
        // SSRF 防护：仅允许 http/https scheme
        let lower = base_url.to_lowercase();
        if !lower.starts_with("http://") && !lower.starts_with("https://") {
            tracing::warn!(
                "cloud base_url SSRF check failed: {} — provider disabled",
                base_url
            );
            return Self {
                base_url,
                api_key: String::new(), // 清空 key 使 available=false
                model,
                client: reqwest::Client::new(),
                available: AtomicBool::new(false),
                workspace: std::sync::RwLock::new(None),
                policy_check: None,
            };
        }
        let available = AtomicBool::new(!api_key.is_empty() && !base_url.trim().is_empty());
        let client = reqwest::Client::builder()
            .timeout(REQUEST_TIMEOUT)
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());
        Self {
            base_url,
            api_key,
            model,
            client,
            available,
            workspace: std::sync::RwLock::new(None),
            policy_check: None,
        }
    }

    /// DK-10 第一切片：注入策略检查闭包（装配层适配 `PolicyGate::guard`）。
    /// 必须在 `set_workspace` 之前调用才生效；guard 不过 → 出网请求被拒（零 HTTP）。
    pub fn with_policy_check(mut self, check: PolicyCheck) -> Self {
        self.policy_check = Some(check);
        self
    }

    /// DK-10 第一切片：设置当前工作区上下文（None = 不关联工作区，跳过策略检查）。
    pub fn set_workspace(&self, workspace_id: Option<String>) {
        *self.workspace.write().expect("workspace ctx lock poisoned") = workspace_id;
    }

    /// 出网前策略门（fail-closed）：工作区策略为 DenyCloud 时返回
    /// `Err(PermissionDenied)` 且**不发起任何网络请求**（DK-07 DoD 2）。
    fn guard_workspace(&self) -> Result<(), aurora_core::Error> {
        match (
            &self.policy_check,
            self.workspace
                .read()
                .expect("workspace ctx lock poisoned")
                .as_deref(),
        ) {
            (Some(check), Some(ws)) => check(ws),
            _ => Ok(()),
        }
    }

    fn url(&self, path: &str) -> String {
        format!("{}{}", self.base_url.trim_end_matches('/'), path)
    }

    fn err(label: &'static str, e: impl std::fmt::Display) -> aurora_core::Error {
        aurora_core::Error::AiInference(format!("{}: {}", label, e))
    }

    /// 仅供测试：显式重置 available（生产代码不应调用，路由层用
    /// `cloud_configured()` + 真实的 API key 设置）。
    #[doc(hidden)]
    pub fn set_available_for_test(&self, value: bool) {
        self.available.store(value, Ordering::Relaxed);
    }
}

#[async_trait]
impl AIProvider for OpenAiCompatProvider {
    async fn embed(&self, texts: &[&str]) -> Result<Vec<Vec<f32>>, aurora_core::Error> {
        if !self.available.load(Ordering::Relaxed) {
            return Err(aurora_core::Error::AiInference(
                "cloud provider not configured (no api_key/base_url)".into(),
            ));
        }
        // DK-10 第一切片：策略门在请求发起前（fail-closed，零 HTTP）
        self.guard_workspace()?;
        let req = EmbeddingsReq {
            model: &self.model,
            input: texts.to_vec(),
        };
        let resp = self
            .client
            .post(self.url("/v1/embeddings"))
            .bearer_auth(&self.api_key)
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("cloud embed http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "cloud embed status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: EmbeddingsResp = resp
            .json()
            .await
            .map_err(|e| Self::err("cloud embed decode", e))?;
        Ok(body.data.into_iter().map(|d| d.embedding).collect())
    }

    async fn complete(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
    ) -> Result<String, aurora_core::Error> {
        if !self.available.load(Ordering::Relaxed) {
            return Err(aurora_core::Error::AiInference(
                "cloud provider not configured (no api_key/base_url)".into(),
            ));
        }
        // DK-10 第一切片：策略门在请求发起前（fail-closed，零 HTTP）
        self.guard_workspace()?;
        let req = ChatCompletionsReq {
            model: &self.model,
            messages: vec![ChatMsg {
                role: "user",
                content: prompt,
            }],
            max_tokens: opts.max_tokens,
            temperature: opts.temperature,
            top_p: opts.top_p,
            stop: opts.stop.clone(),
            tools: None,
            tool_choice: None,
        };
        let resp = self
            .client
            .post(self.url("/v1/chat/completions"))
            .bearer_auth(&self.api_key)
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("cloud complete http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "cloud complete status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: ChatCompletionsResp = resp
            .json()
            .await
            .map_err(|e| Self::err("cloud complete decode", e))?;
        let content = body
            .choices
            .into_iter()
            .next()
            .and_then(|c| c.message.content)
            .ok_or_else(|| {
                aurora_core::Error::AiInference("cloud complete: empty content".into())
            })?;
        Ok(content)
    }

    fn stream_complete(
        &self,
        prompt: &str,
        opts: &CompletionOptions,
        callback: Box<dyn Fn(String) + Send + Sync>,
    ) {
        if !self.available.load(Ordering::Relaxed) {
            warn!(
                "OpenAiCompatProvider::stream_complete called while not configured; \
                 firing nothing"
            );
            return;
        }
        // 简化：本最小实现不做 SSE，先 complete() 再按空格切片回调。
        // 因为 Trait 签名同步，没法 await；用 block_on 取一次结果。
        let opts_owned = opts.clone();
        let owned_prompt = prompt.to_string();
        let handle = match tokio::runtime::Handle::try_current() {
            Ok(h) => h,
            Err(_) => {
                warn!("OpenAiCompatProvider::stream_complete outside runtime; firing nothing");
                return;
            }
        };
        let text = handle.block_on(self.complete(&owned_prompt, &opts_owned));
        match text {
            Ok(t) => {
                for word in t.split_whitespace() {
                    callback(format!("{} ", word));
                }
            }
            Err(e) => warn!(
                "OpenAiCompatProvider::stream_complete underlying complete failed: {}",
                e
            ),
        }
    }

    async fn chat(
        &self,
        messages: &[Message],
        opts: &ChatOptions,
    ) -> Result<String, aurora_core::Error> {
        if !self.available.load(Ordering::Relaxed) {
            return Err(aurora_core::Error::AiInference(
                "cloud provider not configured (no api_key/base_url)".into(),
            ));
        }
        // DK-10 第一切片：策略门在请求发起前（fail-closed，零 HTTP）
        self.guard_workspace()?;
        let msgs: Vec<(String, String)> = messages
            .iter()
            .map(|m| (m.role.clone(), m.content.clone()))
            .collect();
        let oai_msgs: Vec<ChatMsg> = msgs
            .iter()
            .map(|(r, c)| ChatMsg {
                role: r,
                content: c,
            })
            .collect();
        let req = ChatCompletionsReq {
            model: &self.model,
            messages: oai_msgs,
            max_tokens: opts.max_tokens,
            temperature: opts.temperature,
            top_p: None,
            stop: None,
            tools: None,
            tool_choice: None,
        };
        let resp = self
            .client
            .post(self.url("/v1/chat/completions"))
            .bearer_auth(&self.api_key)
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("cloud chat http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "cloud chat status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: ChatCompletionsResp = resp
            .json()
            .await
            .map_err(|e| Self::err("cloud chat decode", e))?;
        let content = body
            .choices
            .into_iter()
            .next()
            .and_then(|c| c.message.content)
            .ok_or_else(|| aurora_core::Error::AiInference("cloud chat: empty content".into()))?;
        Ok(content)
    }

    async fn function_call(
        &self,
        prompt: &str,
        tools: &[Tool],
    ) -> Result<ToolCall, aurora_core::Error> {
        if !self.available.load(Ordering::Relaxed) {
            return Err(aurora_core::Error::AiInference(
                "cloud provider not configured (no api_key/base_url)".into(),
            ));
        }
        // Alpha DK-10 复核修补：function_call 是第四个出网方法，缺 guard 则 DenyCloud
        // 工作区可经 ollama fallback 链（ollama.rs function_call）带 prompt 触网 — P1 缺口
        self.guard_workspace()?;
        let tool_defs: Vec<ToolDef> = tools
            .iter()
            .map(|t| ToolDef {
                ty: "function",
                function: ToolFunctionDef {
                    name: &t.name,
                    description: &t.description,
                    parameters: &t.parameters,
                },
            })
            .collect();
        let has_tools = !tool_defs.is_empty();
        let req = ChatCompletionsReq {
            model: &self.model,
            messages: vec![ChatMsg {
                role: "user",
                content: prompt,
            }],
            max_tokens: None,
            temperature: None,
            top_p: None,
            stop: None,
            tools: if has_tools { Some(tool_defs) } else { None },
            tool_choice: if has_tools {
                Some("auto".to_string())
            } else {
                None
            },
        };
        let resp = self
            .client
            .post(self.url("/v1/chat/completions"))
            .bearer_auth(&self.api_key)
            .json(&req)
            .send()
            .await
            .map_err(|e| Self::err("cloud function_call http", e))?;
        if !resp.status().is_success() {
            return Err(Self::err(
                "cloud function_call status",
                format!("{} {}", resp.status(), resp.url()),
            ));
        }
        let body: ChatCompletionsResp = resp
            .json()
            .await
            .map_err(|e| Self::err("cloud function_call decode", e))?;
        let call = body
            .choices
            .into_iter()
            .next()
            .and_then(|c| c.message.tool_calls)
            .and_then(|cs| cs.into_iter().next())
            .ok_or_else(|| {
                aurora_core::Error::AiInference(
                    "cloud function_call: no tool_calls in response".into(),
                )
            })?;
        Ok(ToolCall {
            tool_name: call.function.name,
            arguments: call.function.arguments,
        })
    }

    fn is_available(&self) -> bool {
        self.available.load(Ordering::Relaxed)
    }
}

/// V32-#2: 端点「测试连接」探测结果（纯数据——desktop/mobile 成形各在其命令/JSON 层;
/// 测的端点不回显: UI 已有输入值）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ModelsProbe {
    pub ok: bool,
    pub latency_ms: u64,
    pub status: Option<u16>,
    pub err: Option<String>,
}

/// V32-#2: 端点连通性探测超时（UI「测试连接」按钮——不等长）。
pub const ENDPOINT_TEST_TIMEOUT: Duration = Duration::from_secs(5);

/// V32-#2: `GET {base_url}/models` 轻探测——**不写任何配置、不建 provider**（与
/// [`OpenAiCompatProvider`] 零耦合: 不加方法、零路由改动）。2xx→`ok`;非 2xx→
/// `ok:false`+`status`;请求失败/超时→`ok:false`+`err`。有 key 加
/// `Authorization: Bearer`,无 key 裸 GET（部分自建网关无需 key）。`model` 不参与
/// （/models 不按模型过滤——调用方签名保留对称）。scheme 安全同 provider 构造: 仅
/// http/https（调用方归一已保证,此处再拦一道——Err 不出网）。
pub async fn probe_models_endpoint(
    base_url: &str,
    api_key: Option<&str>,
    timeout: Duration,
) -> ModelsProbe {
    let base = base_url.trim_end_matches('/');
    let lower = base.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return ModelsProbe {
            ok: false,
            latency_ms: 0,
            status: None,
            err: Some("端点须以 http(s):// 开头".into()),
        };
    }
    let started = std::time::Instant::now();
    let latency = || started.elapsed().as_millis() as u64;
    let client = match reqwest::Client::builder().timeout(timeout).build() {
        Ok(c) => c,
        Err(e) => {
            return ModelsProbe {
                ok: false,
                latency_ms: latency(),
                status: None,
                err: Some(format!("HTTP 客户端构造失败: {e}")),
            }
        }
    };
    let mut req = client.get(format!("{base}/models"));
    if let Some(k) = api_key.filter(|k| !k.is_empty()) {
        req = req.bearer_auth(k);
    }
    match req.send().await {
        Ok(resp) => {
            let status = resp.status();
            ModelsProbe {
                ok: status.is_success(),
                latency_ms: latency(),
                status: Some(status.as_u16()),
                err: None,
            }
        }
        Err(e) => ModelsProbe {
            ok: false,
            latency_ms: latency(),
            status: None,
            err: Some(if e.is_timeout() {
                format!("连接超时（{}ms）", timeout.as_millis())
            } else {
                e.to_string()
            }),
        },
    }
}

#[cfg(test)]
mod dk10_policy_tests {
    use super::*;
    use crate::policy::{PolicyGate, WorkspaceConfigResolver, WorkspacePolicy};

    fn provider_with_gate(
        resolver: std::sync::Arc<WorkspaceConfigResolver>,
    ) -> OpenAiCompatProvider {
        let gate = PolicyGate::new_arc(resolver);
        OpenAiCompatProvider::new("http://127.0.0.1:1", "test-key", "test-model")
            .with_policy_check(std::sync::Arc::new(move |ws| gate.guard(ws)))
    }

    /// DK-10 DoD 核心：DenyCloud 工作区出网请求被拒且**零网络流量**（fail-closed 证据）。
    #[tokio::test]
    async fn denied_workspace_produces_zero_http() {
        let resolver = std::sync::Arc::new(WorkspaceConfigResolver::new());
        resolver.set_policy("ws-private", WorkspacePolicy::DenyCloud);
        let provider = provider_with_gate(resolver);
        provider.set_workspace(Some("ws-private".into()));

        let err = provider
            .chat(
                &[Message {
                    role: "user".into(),
                    content: "hi".into(),
                }],
                &ChatOptions {
                    max_tokens: Some(8),
                    temperature: Some(0.1),
                },
            )
            .await
            .expect_err("DenyCloud 必须拒绝");
        assert!(
            matches!(err, aurora_core::Error::PermissionDenied(_)),
            "拒绝语义必须是 PermissionDenied: {err:?}"
        );

        // embed / complete 同语义
        let e = provider.embed(&["x"]).await.expect_err("embed 也要拒");
        assert!(matches!(e, aurora_core::Error::PermissionDenied(_)));
        let c = provider
            .complete(
                "hi",
                &CompletionOptions {
                    max_tokens: Some(8),
                    temperature: Some(0.1),
                    stop: None,
                    top_p: None,
                },
            )
            .await
            .expect_err("complete 也要拒");
        assert!(matches!(c, aurora_core::Error::PermissionDenied(_)));

        // function_call 同语义（复核修补配套测试：出网四方法 guard 全覆盖）
        let fc = provider
            .function_call(
                "hi",
                &[aurora_core::traits::ai_provider::Tool {
                    name: "t".into(),
                    description: "d".into(),
                    parameters: serde_json::json!({"type": "object"}),
                }],
            )
            .await
            .expect_err("function_call 也要拒");
        assert!(matches!(fc, aurora_core::Error::PermissionDenied(_)));
    }

    /// AllowCloud 工作区正常出网（mockito 记录请求 = guard 不拦真请求）。
    #[tokio::test]
    async fn allowed_workspace_reaches_network() {
        let mut server = mockito::Server::new_async().await;
        let m = server
            .mock("POST", "/v1/chat/completions")
            .with_status(200)
            .with_body(r#"{"choices":[{"message":{"content":"pong"}}]}"#)
            .create_async()
            .await;
        let resolver = std::sync::Arc::new(WorkspaceConfigResolver::new());
        // 未 set Deny → 缺省 AllowCloud
        let provider = OpenAiCompatProvider::new(server.url(), "test-key", "test-model")
            .with_policy_check(std::sync::Arc::new(move |ws| {
                let gate = PolicyGate::new_arc(resolver.clone());
                gate.guard(ws)
            }));
        provider.set_workspace(Some("ws-public".into()));
        let out = provider
            .chat(
                &[Message {
                    role: "user".into(),
                    content: "ping".into(),
                }],
                &ChatOptions {
                    max_tokens: Some(8),
                    temperature: Some(0.1),
                },
            )
            .await
            .expect("AllowCloud 应正常出网");
        assert_eq!(out, "pong");
        assert!(m.matched(), "guard 不应吞真请求（AllowCloud 必须真实触网）");
    }

    /// None 工作区上下文 → 不启用策略检查（向后兼容：无装配的 provider 可用）。
    #[tokio::test]
    async fn no_workspace_context_skips_guard() {
        let mut server = mockito::Server::new_async().await;
        let m = server
            .mock("POST", "/v1/chat/completions")
            .with_status(200)
            .with_body(r#"{"choices":[{"message":{"content":"ok"}}]}"#)
            .create_async()
            .await;
        let provider = OpenAiCompatProvider::new(server.url(), "test-key", "test-model");
        let out = provider
            .chat(
                &[Message {
                    role: "user".into(),
                    content: "ping".into(),
                }],
                &ChatOptions {
                    max_tokens: Some(8),
                    temperature: Some(0.1),
                },
            )
            .await
            .expect("无工作区上下文不拦");
        assert_eq!(out, "ok");
        assert!(m.matched(), "guard 不应吞真请求（AllowCloud 必须真实触网）");
    }
}

/// V32-#2: `/models` 探测四情形（mockito 本地桩——照 factory.rs 既有网络测法）。
#[cfg(test)]
mod v32_2_probe_tests {
    use super::*;

    #[tokio::test]
    async fn v32_2_probe_2xx_without_key_is_ok() {
        let mut server = mockito::Server::new_async().await;
        let m = server.mock("GET", "/models").with_status(200).create();
        let r = probe_models_endpoint(&server.url(), None, ENDPOINT_TEST_TIMEOUT).await;
        assert!(r.ok);
        assert_eq!(r.status, Some(200));
        assert!(r.err.is_none());
        m.assert();
    }

    #[tokio::test]
    async fn v32_2_probe_sends_bearer_when_key_present() {
        let mut server = mockito::Server::new_async().await;
        let m = server
            .mock("GET", "/models")
            .match_header("authorization", "Bearer sk-v32-2")
            .with_status(200)
            .create();
        let r = probe_models_endpoint(&server.url(), Some("sk-v32-2"), ENDPOINT_TEST_TIMEOUT).await;
        assert!(r.ok);
        m.assert();
    }

    #[tokio::test]
    async fn v32_2_probe_401_is_not_ok_with_status() {
        let mut server = mockito::Server::new_async().await;
        let _m = server.mock("GET", "/models").with_status(401).create();
        let r = probe_models_endpoint(&server.url(), Some("bad"), ENDPOINT_TEST_TIMEOUT).await;
        assert!(!r.ok);
        assert_eq!(r.status, Some(401));
        assert!(r.err.is_none(), "有 HTTP 状态即以状态表达失败");
    }

    #[tokio::test]
    async fn v32_2_probe_timeout_and_bad_scheme() {
        // 仓库锁定的 mockito 版本无 `with_delay`——用「接受连接但不回应」的本地桩触发超时
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}", listener.local_addr().unwrap());
        let hold = std::thread::spawn(move || {
            let (_conn, _) = listener.accept().unwrap();
            std::thread::sleep(Duration::from_millis(1500));
        });
        let r = probe_models_endpoint(&url, None, Duration::from_millis(300)).await;
        assert!(!r.ok);
        assert_eq!(r.status, None);
        let err = r.err.unwrap();
        assert!(err.contains("超时"), "{err}");
        assert!(r.latency_ms >= 250, "latency_ms={}", r.latency_ms);
        hold.join().unwrap();
        // 非 http(s) scheme——不出网即 Err
        let r = probe_models_endpoint("ftp://x/v1", None, ENDPOINT_TEST_TIMEOUT).await;
        assert!(!r.ok && r.status.is_none());
        assert_eq!(r.err.as_deref(), Some("端点须以 http(s):// 开头"));
    }
}
