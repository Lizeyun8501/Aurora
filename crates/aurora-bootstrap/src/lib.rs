//! Aurora Note 应用启动装配（V19 §36.1 共享流程）
//!
//! 桌面（Tauri）与移动（UniFFI）平台适配层共用的 AppCore 依赖注入装配，
//! 保证各平台启动流程一致、避免装配代码漂移：
//!
//! 1. 创建数据目录；
//! 2. 打开 SQLite 数据库并执行迁移（`aurora-migration`）；
//! 3. 加载/创建本地 DEK 保险库（E2EE：明文 → AES-256-GCM → 密文落库）；
//! 4. 构造 7 大 Trait 默认实现（LoroCrdtEngine / IrohSyncTarget / ...）并注入
//!    [`AppCoreBuilder`]（V19 §36.1 步骤 4-5）；
//! 5. `app_core.startup()` → 重放未消费事件 + 健康检查（ARCH-003）。
//!
//! # 平台差异
//! 平台层仍需自行决定数据目录（桌面用 `dirs_next::data_dir()`，移动端用
//! 沙盒目录），以及平台专属能力（托盘/快捷键/通知等）的注册。

use std::path::Path;
use std::sync::Arc;

use aurora_core::app_core::{AppCore, AppCoreBuilder};
use aurora_core::l3_domain::system_settings::{
    AISettings, SecretSealer, SettingsLayer, SettingsStore, SystemSettings, CLOUD_API_KEY_SEALED,
    CLOUD_API_KEY_SEAL_ALG,
};
use aurora_core::traits::kv_store::KVStore;
use aurora_security::keychain::RoutedSecretSealer;
use aurora_security::LocalDekVault;
use tracing::{error, info, warn};

/// 启动装配结果：平台层持有 core 与 vault 供 command/FFI 复用。
pub struct BootedApp {
    /// 已启动的应用核心（含 7 大 Trait + 事件总线）。
    pub core: Arc<AppCore>,
    /// 本地 DEK 保险库（笔记加解密密钥）。
    pub vault: Arc<LocalDekVault>,
    /// secret 密封器（V29-#1 段二——S-03 seam: keychain 形/secret-service 持久,不可用
    /// 降级 vault 形;命令层 `load_secret_from`/`save_secret_to` 注入点;惰性探测+kc
    /// 形 unseal 失败径重 probe）。单实例长存——KcState 会话内一致。
    pub secret_sealer: Arc<dyn SecretSealer>,
    /// AI provider 句柄（V30-#1 段③——`core.ai` 的 typed 本体: Ollama 主链+云端
    /// fallback 热替换槽;`reload_ai_cloud`/`cloud_active` 接点）。
    pub ai_provider: Arc<aurora_ai::OllamaProvider>,
    /// blocks 存储（派生索引 — DK-01 权威源三阶段的派生侧）。
    pub blocks: Option<Arc<aurora_core::blocks::BlockStore>>,
    /// 笔记内容级加密器（DK-07 S3 — vault HKDF 每笔记密钥，端到端共享）。
    pub content_cipher: Arc<aurora_core::write_path::ContentCipherPair>,
    /// 附件存储（DK-09 — 与 AppCore 同 KV，内容寻址 + seal 密封在 write_path）。
    pub attachments: Arc<dyn aurora_core::attachment_store::AttachmentStore>,
    /// 同步门（DK-08 §7.3 — 策略评估入口；引擎经 Bravo 接线消费）。
    pub sync_gate: Arc<aurora_sync::sync_gate::SyncGate>,
    /// AI 云策略 resolver（DK-10 切片 3 — `ws-policy:{id}` 内存视图，KV 权威）。
    pub ai_policy: Arc<aurora_ai::policy::WorkspaceConfigResolver>,
    /// 向量检索索引（DK-03 S1——嵌入管线/KNN 原语，boot 后由调用方按需 backfill）。
    pub vector_index: Arc<aurora_core::l2_engines::vector_search::VectorIndex>,
    /// 数据目录（DK-17 S1 — 备份面定位 aurora.db 与 backups/）。
    pub data_dir: std::path::PathBuf,
    /// 离线同步队列（与 sync_gate 同源装配；内存形态，KV 持久化随引擎
    /// 生产切片——当前无流量驱动，实例先行就位）。
    pub offline_queue: Arc<aurora_sync::offline_queue::OfflineQueue>,
    /// DK-44: 真冲突副本登记簿（内存态；同步产出真冲突时登记，
    /// 桌面冲突 UI 只读消费 + mark_resolved 闭环）。
    pub conflict_artifacts: Arc<aurora_sync::conflict::ConflictArtifactStore>,
    /// DK-44: 语义冲突解决器（内存态；CRDT 合并后仍需人工介入的冲突，
    /// 桌面冲突 UI 消费 resolve/resolve_with_value 既有面）。
    pub conflict_resolver: Arc<aurora_sync::conflict::ConflictResolver>,
    /// DK-44: 桌面 P2P 传输句柄（Option——`enable_p2p()` 运行时启用；
    /// bootstrap 不自动 bind，桌面测试/无 P2P 部署零影响）。
    pub p2p_transport: std::sync::Mutex<Option<Arc<aurora_sync::iroh_transport::IrohTransport>>>,
}

impl BootedApp {
    /// 启动时 blocks 派生重建（DK-01: notes 权威, blocks 派生）。
    /// 幂等；无 blocks 后端时为 no-op。调用方在 startup 后驱动。
    pub async fn rebuild_blocks_derivation(
        &self,
    ) -> std::result::Result<usize, aurora_core::Error> {
        let ctx = aurora_core::write_path::WriteContext {
            core: self.core.clone(),
            blocks: self.blocks.clone(),
            // 重建按明文读元数据（notes 元数据本机封存 — 解封路径与写路径一致,
            // 这里 blocks 派生仅消费 content, 明文端 vault 场景由 desktop 调用方
            // 传入已解封 ctx; 移动端 seal=None 直读）
            seal: None,
            attachments: None,
            content_cipher: Some(self.content_cipher.clone()),
        };
        aurora_core::write_path::rebuild_blocks_derivation(&ctx).await
    }

    /// 启动时投影策略决策（DK-01: 水位线 vs 事件流对比）。
    ///
    /// - 水位线超前事件流（数据源回退/换库）→ 全量重建
    /// - 落后超过 `lag_threshold` 条 → 全量重建（增量重放比全量慢）
    /// - 其余 → 正常增量 catch_up
    ///
    /// 返回 (策略, 描述)。`strategy == "rebuild"` 时调用方应执行
    /// search_projection_rebuild。
    pub async fn decide_projection_strategy(&self, lag_threshold: u64) -> (String, String) {
        let max_seq = self.core.event_bus.last_seq();
        // 搜索投影水位线（唯一持久化水位线的投影）
        let wm_fut = self
            .core
            .projections()
            .iter()
            .find(|p| p.name() == "search-index")
            .map(|p| p.watermark());
        let mut wm = 0u64;
        if let Some(fut) = wm_fut {
            wm = fut.await.unwrap_or(0);
        }

        if wm > max_seq {
            return (
                "rebuild".into(),
                format!("watermark {wm} ahead of event stream {max_seq} (store rolled back?)"),
            );
        }
        let lag = max_seq - wm;
        if lag > lag_threshold {
            return (
                "rebuild".into(),
                format!("lag {lag} > threshold {lag_threshold}; full rebuild faster than replay"),
            );
        }
        ("incremental".into(), format!("lag {lag} within threshold"))
    }

    /// 执行搜索投影全量重建（decide_projection_strategy 返回 rebuild 时调用）。
    pub async fn search_projection_rebuild(&self) -> std::result::Result<(), aurora_core::Error> {
        for p in self.core.projections() {
            if p.name() == "search-index" {
                p.rebuild().await?;
                let max_seq = self.core.event_bus.last_seq();
                p.set_watermark(max_seq).await?;
                return Ok(());
            }
        }
        Ok(())
    }
}

/// 启动装配错误。
#[derive(Debug, thiserror::Error)]
pub enum BootstrapError {
    #[error("io error: {0}")]
    Io(#[from] std::io::Error),
    #[error("database migration failed: {0}")]
    Migration(#[from] aurora_migration::MigrationError),
    #[error("vault initialization failed: {0}")]
    Vault(#[from] aurora_security::Error),
    #[error("core initialization failed: {0}")]
    Core(String),
}

impl From<aurora_core::Error> for BootstrapError {
    fn from(e: aurora_core::Error) -> Self {
        Self::Core(e.to_string())
    }
}

/// 执行完整启动装配（V19 §36.1）。
///
/// # Errors
/// 迁移、DEK 初始化、Trait 构造或 `startup()` 任一步失败均返回
/// [`BootstrapError`]（启动期早失败）。
pub fn bootstrap(
    data_dir: &Path,
    network_provider: std::sync::Arc<dyn aurora_sync::sync_gate::NetworkStateProvider>,
) -> Result<BootedApp, BootstrapError> {
    std::fs::create_dir_all(data_dir)?;

    // 打开 SQLite 数据库并执行迁移
    let db_path = data_dir.join("aurora.db");
    let migration = aurora_migration::MigrationManager::new(&db_path)?;
    migration.migrate()?;
    info!(db_path = ?db_path, "SQLite migrations complete");

    // E2EE：加载/创建本地 DEK 保险库（V19 §10：明文 → 密文落库）
    let vault = Arc::new(LocalDekVault::load_or_create(&data_dir.join("keys"))?);

    // 构造各 Trait 默认实现并注入 AppCoreBuilder
    let (built_core, secret_sealer, ai_provider) =
        build_app_core(data_dir, &db_path, vault.clone())?;
    let core = Arc::new(built_core);
    core.startup()?;
    info!(data_dir = ?data_dir, "AppCore startup complete");

    // V26 I3/DK-01: blocks 派生侧（权威源三阶段 — 派生失败不阻断装配）
    let blocks = aurora_core::blocks::BlockStore::open(&db_path).map(Arc::new);

    // DK-07 S3: 笔记内容级加密器（vault DEK → HKDF 每笔记密钥）
    let cipher_backend = aurora_security::note_cipher::NoteContentCipher::new(
        aurora_security::key_hierarchy::WorkspaceDek::from_bytes("vault-master", *vault.dek()),
    );
    let cipher_backend2 = aurora_security::note_cipher::NoteContentCipher::new(
        aurora_security::key_hierarchy::WorkspaceDek::from_bytes("vault-master", *vault.dek()),
    );
    let content_cipher = Arc::new(aurora_core::write_path::ContentCipherPair {
        encrypt: Box::new(move |note_id: &str, plaintext: &str| {
            cipher_backend.encrypt(note_id, plaintext)
        }),
        decrypt: Box::new(move |note_id: &str, sealed: &str| {
            cipher_backend2.decrypt(note_id, sealed)
        }),
    });

    let attachments: Arc<dyn aurora_core::attachment_store::AttachmentStore> = Arc::new(
        aurora_core::attachment_store::KvAttachmentStore::new(core.kv_store.clone()),
    );

    // DK-08 §7.3：同步门装配——wifi_only 用户设置自 KV 恢复（默认 OFF，
    // request 裁决口径）；平台 provider 由调用方注入（移动 =
    // mobile-ffi AndroidNetworkState，桌面 = AlwaysUnmetered 暂缓 netwatch）。
    let wifi_only = wifi_only_from_kv(&core)?;
    let sync_gate = Arc::new(aurora_sync::sync_gate::SyncGate::new(
        network_provider,
        wifi_only,
    ));
    // DK-51 案一：rusqlite 落盘真实化（data_dir/sync_queue.db，WAL）——
    // 进程重启队列不丢（桌面与移动两端共用本单点装配）。
    let offline_queue = Arc::new(
        aurora_sync::offline_queue::OfflineQueue::open(&data_dir.join("sync_queue.db"))
            .map_err(|e| BootstrapError::Core(format!("offline queue open failed: {e}")))?,
    );

    // DK-10 切片 3：AI 云策略装配——resolver 启动预载（当前 desktop 单工作区
    // "default"；多工作区立项后 ids 来源升级为工作区清单）。键缺失/读失败 →
    // 缺省 AllowCloud（DK-07 冻结契约），预载失败不阻塞启动。
    let ai_policy = Arc::new(aurora_ai::policy::WorkspaceConfigResolver::new());
    if let Err(e) = futures::executor::block_on(
        ai_policy.refresh_from(core.kv_store.as_ref(), &[AI_DEFAULT_WORKSPACE_ID]),
    ) {
        info!(error = %e, "ai policy preload failed — fallback to AllowCloud default");
    }

    let core_kv = core.kv_store.clone();
    let app = BootedApp {
        core,
        vault,
        secret_sealer,
        ai_provider,
        blocks,
        content_cipher,
        attachments,
        sync_gate,
        offline_queue,
        conflict_artifacts: Arc::new(aurora_sync::conflict::ConflictArtifactStore::new()),
        conflict_resolver: Arc::new(aurora_sync::conflict::ConflictResolver::new(
            aurora_sync::conflict::ConflictResolution::ManualSelect,
        )),
        p2p_transport: std::sync::Mutex::new(None),
        ai_policy,
        vector_index: std::sync::Arc::new(
            aurora_core::l2_engines::vector_search::VectorIndex::new(
                core_kv.clone(),
                "nomic-embed-text",
                768,
            ),
        ),
        data_dir: data_dir.to_path_buf(),
    };

    // DK-17 S1：boot 水位备份（失败不阻塞启动——备份是尽力而为面）
    match app.maybe_backup_on_boot() {
        Ok(Some(r)) => info!(path = ?r.path, "boot backup created"),
        Ok(None) => {}
        Err(e) => warn!(error = %e, "boot backup failed (non-blocking)"),
    }

    // DK-17 S2：每周完整性校验（水位 >7 天触发；失败不阻塞启动）
    match app.verify_backups_if_due() {
        Ok(Some(true)) => info!("weekly backup verify passed at boot"),
        Ok(Some(false)) => {
            warn!("weekly backup verify FAILED at boot — see settings:backup.last_error")
        }
        Ok(None) => {}
        Err(e) => warn!(error = %e, "weekly backup verify errored (non-blocking)"),
    }

    Ok(app)
}

/// `wifi_only` 用户设置的 KV 持久化键。
pub const WIFI_ONLY_KV_KEY: &str = "settings:sync.wifi_only";

/// AI 云策略的缺省工作区（desktop 单工作区口径；多工作区立项后由前端传实际 id）。
pub const AI_DEFAULT_WORKSPACE_ID: &str = "default";

/// DK-17 S1 备份水位键（上次成功备份的 UNIX 秒）。
pub const BACKUP_KV_LAST_TS: &str = "settings:backup.last_ts";
/// DK-17 S1 上次成功备份 SHA-256。
pub const BACKUP_KV_LAST_SHA: &str = "settings:backup.last_sha";
/// DK-17 S1 上次备份错误（空窗=无错误）。
pub const BACKUP_KV_LAST_ERROR: &str = "settings:backup.last_error";
/// RPO ≤ 1h（DK-17 DoD）——boot 水位触发间隔。
const BACKUP_INTERVAL_SECS: u64 = 3600;
/// 每周完整性校验间隔（DK-17 DoD：无演练的备份等于没有备份）。
const BACKUP_VERIFY_INTERVAL_SECS: u64 = 7 * 24 * 3600;
/// 备份保留份数（KV settings:backup.keep 覆盖；缺省 7）。
pub const BACKUP_KV_KEEP: &str = "settings:backup.keep";
/// 每周校验水位键。
pub const BACKUP_KV_LAST_VERIFY_TS: &str = "settings:backup.last_verify_ts";
const BACKUP_DEFAULT_KEEP: usize = 7;

/// V29-#1 段二：AI secret 设置的 KV 持久视图键（`settings:` 命名空间——S-01 SealedKv
/// 白名单外透传,零影响测锁定;值为**密封密文/alg 标记**非明文;单层=User、跨
/// 工作区——AI cloud key 为全局键,恒 `(User, None)`）。全仓此前
/// **无生产级持久 SettingsStore**（`SystemSettings::new()` 默认值——L599 自注）:
/// 本视图即 secret 的落库面,命令层 hydrate→load/save→persist。
pub const AI_KEY_SEALED_KV: &str = "settings:ai.cloud_api_key.sealed";
pub const AI_KEY_SEAL_ALG_KV: &str = "settings:ai.cloud_api_key.seal_alg";
/// V30-#1 段①: 云端点两键（非 secret——明文配置;空串=未设→装配层走缺省端点）。
pub const AI_CLOUD_BASE_URL_KV: &str = "settings:ai.cloud_base_url";
pub const AI_CLOUD_MODEL_KV: &str = "settings:ai.cloud_model";
/// V32-#1: 推理策略键（非 secret——明文配置 `local_first`/`cloud_only`/`auto`;
/// **本卡补的持久键**: 此前 `ai.strategy` 仅存内存视图,save_to 后重启即回缺省）。
pub const AI_STRATEGY_KV: &str = "settings:ai.strategy";
/// AI 设置视图键表（KV 键 ↔ `AISettings::load_from/save` 存储键）——hydrate/persist
/// 共用（V29-#1 secret 两键 + V30-#1 云端点两键）。表驱动: 加键只改此处。
const AI_SETTINGS_KEYS: [(&str, &str); 5] = [
    (AI_KEY_SEALED_KV, CLOUD_API_KEY_SEALED),
    (AI_KEY_SEAL_ALG_KV, CLOUD_API_KEY_SEAL_ALG),
    (AI_CLOUD_BASE_URL_KV, "ai.cloud_base_url"),
    (AI_CLOUD_MODEL_KV, "ai.cloud_model"),
    // V32-#1: 策略（恒有值——非 Option,hydrate 未落则走 AISettings 缺省 local_first）
    (AI_STRATEGY_KV, "ai.strategy"),
];

/// V30-#1: 云 provider 构造单源（启动装配与热替换同形）——**一元门**: key 已设即建
/// （`cloud_configured()`）;base_url/model 未设走 OpenAI 兼容缺省
/// （`OpenAiCompatProvider::DEFAULT_*`——`new("")` 会按 SSRF 检查禁用,不可直传）。
/// 注意: 空 key 串按未设（防御——面板空串=清的契约在存储层已是 None）。
pub fn build_cloud_provider(
    settings: &AISettings,
) -> Option<Arc<dyn aurora_core::traits::ai_provider::AIProvider>> {
    fn non_empty(v: &Option<String>) -> Option<&str> {
        v.as_deref().filter(|x| !x.is_empty())
    }
    let key = non_empty(&settings.cloud_api_key)?;
    Some(Arc::new(aurora_ai::OpenAiCompatProvider::new(
        non_empty(&settings.cloud_base_url).unwrap_or(aurora_ai::cloud::DEFAULT_BASE_URL),
        key,
        non_empty(&settings.cloud_model).unwrap_or(aurora_ai::cloud::DEFAULT_MODEL),
    )))
}
/// OS keychain 服务名/账户名（TA 手测口径: `security find-generic-password -s aurora-note`）。
pub const KEYCHAIN_SERVICE: &str = "aurora-note";
pub const CLOUD_API_KEY_ACCOUNT: &str = "ai.cloud_api_key";

/// KV → `SettingsStore` 水合（AI 设置视图: secret 两键+云端点两键——`AI_SETTINGS_KEYS`
/// 表驱动;空串/缺失不落=未设置;全局键无 workspace 维度）。**async 主版**——零 runtime 构造,任意 async 上下文（tauri/移动
/// 命令、`#[tokio::test]`）直调（V29-#1 CI 红: sync 壳内 `block_on` 在 runtime
/// 上下文必 panic——Bravo f07d9e5 归因）。
pub async fn hydrate_secret_settings(kv: &dyn KVStore) -> Result<SettingsStore, String> {
    let store = SettingsStore::new();
    for (kv_key, store_key) in AI_SETTINGS_KEYS {
        match kv.get(kv_key).await {
            Ok(Some(bytes)) => match String::from_utf8(bytes) {
                // 层键语义: 非 Workspace 层恒 `(Layer, None)`（get_effective 同形）。
                Ok(v) if !v.is_empty() => store.set(
                    SettingsLayer::User,
                    None,
                    store_key,
                    serde_json::Value::String(v),
                ),
                Ok(_) => {} // 空串=已清（未设置）
                Err(e) => return Err(format!("{kv_key}: 值非 UTF-8: {e}")),
            },
            Ok(None) => {}
            Err(e) => return Err(format!("{kv_key}: 读失败: {e}")),
        }
    }
    Ok(store)
}

/// 阻塞壳（仅启动期装配位——sync fn 无 runtime 句柄处）。**线程形**: 独立线程内
/// 建临时 runtime 驱动 async 主版——任意调用上下文零前提（调用方是否已在 runtime
/// 内均可;`KVStore: Send + Sync`）。sync 路径内嵌 `block_on`=「Cannot start a
/// runtime from within a runtime」panic——已实证于 `bootstrap()` 测内调用。
pub fn hydrate_secret_settings_blocking(kv: &dyn KVStore) -> Result<SettingsStore, String> {
    std::thread::scope(|s| {
        s.spawn(|| {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("secret settings hydrate runtime: {e}"))?;
            rt.block_on(hydrate_secret_settings(kv))
        })
        .join()
        .map_err(|_| "secret settings hydrate thread panicked".to_string())?
    })
}

/// `SettingsStore` → KV 回写（`load_secret_from` 惰性迁移/`save_secret_to`/端点改后
/// 调用——写径统一经此持久;四键仅写 store 内存在者——水合未落的键不凭空写;清空=空串持久）。
pub async fn persist_secret_settings(
    kv: &dyn KVStore,
    store: &SettingsStore,
) -> Result<(), String> {
    for (kv_key, store_key) in AI_SETTINGS_KEYS {
        if let Some(serde_json::Value::String(v)) = store.get_effective(None, store_key) {
            kv.set(kv_key, v.as_bytes())
                .await
                .map_err(|e| format!("{kv_key}: 写失败: {e}"))?;
        }
    }
    Ok(())
}

/// 阻塞壳（仅启动期装配位——同 hydrate 阻塞壳: 线程形,零上下文前提）。
pub fn persist_secret_settings_blocking(
    kv: &dyn KVStore,
    store: &SettingsStore,
) -> Result<(), String> {
    std::thread::scope(|s| {
        s.spawn(|| {
            let rt = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
                .map_err(|e| format!("secret settings persist runtime: {e}"))?;
            rt.block_on(persist_secret_settings(kv, store))
        })
        .join()
        .map_err(|_| "secret settings persist thread panicked".to_string())?
    })
}

/// 备份状态（tauri/前端展示面）。
#[derive(Debug, Clone, serde::Serialize)]
pub struct BackupStatus {
    pub last_ts: Option<u64>,
    pub last_sha: Option<String>,
    pub last_error: Option<String>,
}

/// 从 KV 读取 `wifi_only`（缺省 = false，request 裁决默认放行）。
pub(crate) fn wifi_only_from_kv(core: &AppCore) -> Result<bool, BootstrapError> {
    // futures executor：bootstrap 可能被同步线程或 tokio::test 调用——
    // tokio block_on 在 runtime 内会 panic；KV async 体为同步包装（无真
    // 挂起点），executor block_on 跨上下文安全。
    futures::executor::block_on(async {
        match core.kv_store.get(WIFI_ONLY_KV_KEY).await {
            Ok(Some(v)) => Ok(v.as_slice() == b"true"),
            Ok(None) => Ok(false),
            Err(e) => Err(BootstrapError::Core(format!("wifi_only load: {e}"))),
        }
    })
}

impl BootedApp {
    /// V30-#1 段③: 云端 provider **热重建**（set/清 key 或改端点后调——KV 为权威现读;
    /// 同会话即时生效,无需重启）。返回=激活态。Err=视图不可读（provider 不动——
    /// fail-stale,调用方按读取失败呈现）;惰性迁移写回同 persist。
    pub async fn reload_ai_cloud(&self) -> Result<bool, String> {
        // V30-#2: 单源委托（mobile-ffi 同一函数——无句柄形三件直传）。
        reload_ai_cloud_with(
            self.core.kv_store.as_ref(),
            self.secret_sealer.as_ref(),
            self.ai_provider.as_ref(),
        )
        .await
    }

    /// V31-#1: 云端点有效值（缺省回填）——KV 现读;Err=视图不可读。
    pub async fn cloud_endpoint(&self) -> Result<(String, String, bool, bool), String> {
        let store = self.settings_store().await?;
        Ok(resolve_cloud_endpoint(&AISettings::load_from(&store, None)))
    }

    /// V31-#1: 写/清云端点+热重建（desktop cmd 入口——无句柄形同源委托）。
    pub async fn set_ai_cloud_endpoint(
        &self,
        base_url: Option<String>,
        model: Option<String>,
    ) -> Result<bool, String> {
        set_ai_cloud_endpoint_with(
            self.core.kv_store.as_ref(),
            self.secret_sealer.as_ref(),
            self.ai_provider.as_ref(),
            base_url,
            model,
        )
        .await
    }

    /// V32-#1: 当前策略契约串（KV 现读;未设=缺省 `local_first`;Err=视图不可读）。
    pub async fn ai_strategy(&self) -> Result<&'static str, String> {
        let store = self.settings_store().await?;
        Ok(ai_strategy_str(
            AISettings::load_from(&store, None).strategy,
        ))
    }

    /// V32-#1: 写策略+热重建（desktop cmd 入口——无句柄形同源委托;Ok=有效值串）。
    pub async fn set_ai_strategy(&self, strategy: &str) -> Result<&'static str, String> {
        set_ai_strategy_with(
            self.core.kv_store.as_ref(),
            self.secret_sealer.as_ref(),
            self.ai_provider.as_ref(),
            strategy,
        )
        .await
    }

    /// V32-#2: 端点「测试连接」（desktop cmd 入口——无句柄形同源委托;纯探测不写）。
    pub async fn test_ai_cloud_endpoint(
        &self,
        base_url: Option<String>,
        model: Option<String>,
    ) -> Result<aurora_ai::cloud::ModelsProbe, String> {
        test_ai_cloud_endpoint_with(
            self.core.kv_store.as_ref(),
            self.secret_sealer.as_ref(),
            base_url,
            model,
        )
        .await
    }

    /// V33-#4: 上次 AI 调用元数据（只读旁路;本会话尚无调用→Err「尚无 AI 调用」——
    /// UI 显文案非空白）。
    pub fn ai_last_meta(&self) -> Result<aurora_ai::ollama::AiCallMeta, String> {
        self.ai_provider
            .last_meta()
            .ok_or_else(|| "尚无 AI 调用".to_string())
    }

    /// V30-#1 接点④: 云端 provider 现挂（门 true 且已建）——面板「已激活」态数据源。
    pub fn cloud_active(&self) -> bool {
        self.ai_provider.fallback_active()
    }

    /// V29-#1 3b 接点①: secret 密封器（单实例长存——`load_secret_from`/`save_secret_to`
    /// 注入;惰性探测状态会话内一致）。
    pub fn secret_sealer(&self) -> &Arc<dyn SecretSealer> {
        &self.secret_sealer
    }

    /// V29-#1 3b 接点②: AI secret 设置 KV 视图水合（命令层 `load_secret_from` 前调——
    /// KV 为权威,每命令现读;Err=视图不可读,调用方按「读取失败」呈现非静默）。
    /// **async**（tauri 命令=async fn——sync 壳在 runtime 上下文必 panic,f07d9e5）。
    pub async fn settings_store(&self) -> Result<SettingsStore, String> {
        hydrate_secret_settings(self.core.kv_store.as_ref()).await
    }

    /// V29-#1 3b 接点③: 写回（`save_secret_to`/惰性迁移后调——写径统一经此持久;
    /// 失败=本次设置未落盘,Err 透 UI 勿吞）。
    pub async fn persist_secret_settings(&self, store: &SettingsStore) -> Result<(), String> {
        persist_secret_settings(self.core.kv_store.as_ref(), store).await
    }

    /// 查询「仅 Wi-Fi 同步」开关（KV 权威值）。
    /// DK-44: 启用桌面 P2P 传输（运行时显式调用；bind 失败返回错误，
    /// 不影响已启动的其余面）。启用后 cmd_queue_drain 可触发真实补发。
    /// 幂等：重复启用直接成功。
    ///
    /// # Errors
    /// iroh Endpoint bind 失败。
    pub async fn enable_p2p(&self, peer_id: &str) -> Result<(), BootstrapError> {
        {
            let guard = self
                .p2p_transport
                .lock()
                .map_err(|_| BootstrapError::Core("p2p_transport mutex poisoned".into()))?;
            if guard.is_some() {
                return Ok(()); // 幂等
            }
        }
        let transport = aurora_sync::iroh_transport::IrohTransport::new(
            aurora_sync::p2p::PeerId::from_str(peer_id),
        )
        .await
        .map_err(|e| BootstrapError::Core(format!("P2P bind 失败: {e}")))?;
        let mut guard = self
            .p2p_transport
            .lock()
            .map_err(|_| BootstrapError::Core("p2p_transport mutex poisoned".into()))?;
        *guard = Some(Arc::new(transport));
        Ok(())
    }

    /// DK-44: 取当前 P2P 传输句柄（未启用返回 None）。
    pub fn p2p(&self) -> Option<Arc<aurora_sync::iroh_transport::IrohTransport>> {
        self.p2p_transport.lock().ok().and_then(|g| g.clone())
    }

    pub fn wifi_only(&self) -> Result<bool, BootstrapError> {
        wifi_only_from_kv(&self.core)
    }

    /// 设置「仅 Wi-Fi 同步」开关：先 KV 持久化（崩溃安全——重启读 KV
    /// 为准），后同步门运行时切换（即时生效，无需重建）。
    pub fn set_wifi_only(&self, on: bool) -> Result<(), BootstrapError> {
        // 同 wifi_only_from_kv：futures executor 跨上下文安全
        futures::executor::block_on(async {
            self.core
                .kv_store
                .set(WIFI_ONLY_KV_KEY, if on { b"true" } else { b"false" })
                .await
                .map_err(|e| BootstrapError::Core(format!("wifi_only save: {e}")))
        })?;
        self.sync_gate.set_wifi_only(on);
        info!(wifi_only = on, "sync gate wifi_only updated");
        // B-06/T6: 门禁切换发布（Low 通道——徽标 3s 内增量刷新）
        let gate = match self.sync_gate.evaluate() {
            aurora_sync::sync_gate::GateDecision::Allow => "Allow".to_string(),
            _ => "DeferUntilUnmetered".to_string(),
        };
        let queue_len = self.offline_queue.len() as u32;
        self.core.event_bus.publish(
            aurora_core::event_bus::layered::AppEvent::SyncStateChanged {
                gate,
                queue_len,
                reason: "gate_switch".to_string(),
            },
        );
        Ok(())
    }

    /// 查询工作区 AI 云策略（DK-10 切片 3 — 预载内存视图；KV 为权威）。
    pub fn ai_cloud_policy(&self, workspace_id: &str) -> aurora_ai::policy::WorkspacePolicy {
        use aurora_ai::policy::PolicyResolver;
        self.ai_policy.policy_for(workspace_id)
    }

    /// 设置工作区 AI 云策略：`persist_policy`（KV 落库崩溃安全 + resolver
    /// 内存直写即时生效——未来 provider 装配消费此视图）。
    pub fn set_ai_cloud_policy(
        &self,
        workspace_id: &str,
        deny: bool,
    ) -> Result<(), BootstrapError> {
        use aurora_ai::policy::WorkspacePolicy;
        let policy = if deny {
            WorkspacePolicy::DenyCloud
        } else {
            WorkspacePolicy::AllowCloud
        };
        futures::executor::block_on(self.ai_policy.persist_policy(
            self.core.kv_store.as_ref(),
            workspace_id,
            policy,
        ))
        .map_err(|e| BootstrapError::Core(format!("ai policy save: {e}")))?;
        info!(workspace_id, deny, "ai cloud policy updated");
        Ok(())
    }

    /// DK-17 S1：立即执行一次备份（KV 水位/SHA 更新；失败记录 last_error 且
    /// 返回 Ok(None)——备份失败不阻塞调用方）。
    pub fn run_backup_now(
        &self,
    ) -> Result<Option<aurora_core::backup::BackupReport>, BootstrapError> {
        use aurora_core::backup;
        let db_path = self.data_dir.join("aurora.db");
        let src = match rusqlite::Connection::open_with_flags(
            &db_path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY,
        ) {
            Ok(c) => c,
            Err(e) => {
                let msg = format!("backup src open: {e}");
                tracing::warn!("{}", msg);
                let _ = futures::executor::block_on(
                    self.core.kv_store.set(BACKUP_KV_LAST_ERROR, msg.as_bytes()),
                );
                return Ok(None);
            }
        };
        let out = self.data_dir.join("backups");
        match backup::snapshot_backup(&src, &out) {
            Ok(rep) => {
                let now = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_secs();
                futures::executor::block_on(async {
                    let _ = self
                        .core
                        .kv_store
                        .set(BACKUP_KV_LAST_TS, now.to_string().as_bytes())
                        .await;
                    let _ = self
                        .core
                        .kv_store
                        .set(BACKUP_KV_LAST_SHA, rep.sha256_hex.as_bytes())
                        .await;
                    let _ = self.core.kv_store.delete(BACKUP_KV_LAST_ERROR).await;
                });
                info!(path = ?rep.path, sha = %rep.sha256_hex, size = rep.size_bytes, "backup created");
                // DK-17 S2：轮转（失败 warn 不阻塞备份主流程）
                let keep = futures::executor::block_on(self.core.kv_store.get(BACKUP_KV_KEEP))
                    .ok()
                    .flatten()
                    .and_then(|b| String::from_utf8(b).ok())
                    .and_then(|s| s.parse::<usize>().ok())
                    .unwrap_or(BACKUP_DEFAULT_KEEP);
                match backup::rotate_backups(&out, keep) {
                    Ok(removed) if !removed.is_empty() => {
                        info!(
                            count = removed.len(),
                            "backup rotation removed old snapshots"
                        );
                    }
                    Ok(_) => {}
                    Err(e) => warn!(error = %e, "backup rotation failed (non-blocking)"),
                }
                Ok(Some(rep))
            }
            Err(e) => {
                let msg = format!("{e}");
                tracing::warn!("backup failed: {msg}");
                let _ = futures::executor::block_on(
                    self.core.kv_store.set(BACKUP_KV_LAST_ERROR, msg.as_bytes()),
                );
                Ok(None)
            }
        }
    }

    /// DK-17 S1：boot 水位触发（距上次成功 >1h；RPO≤1h 桌面假设）。
    pub fn maybe_backup_on_boot(
        &self,
    ) -> Result<Option<aurora_core::backup::BackupReport>, BootstrapError> {
        let last: u64 = futures::executor::block_on(self.core.kv_store.get(BACKUP_KV_LAST_TS))
            .ok()
            .flatten()
            .and_then(|b| String::from_utf8(b).ok())
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        if now.saturating_sub(last) < BACKUP_INTERVAL_SECS {
            return Ok(None);
        }
        self.run_backup_now()
    }

    /// DK-17 S2：每周完整性校验（水位 >7 天触发）——对最新备份 integrity + SHA
    /// 对账 KV last_sha；失败 error 留痕 + last_error。校验后更新水位（无论成败——
    /// 校验本身已发生，重试周期归下周）。
    pub fn verify_backups_if_due(&self) -> Result<Option<bool>, BootstrapError> {
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_secs();
        let last: u64 =
            futures::executor::block_on(self.core.kv_store.get(BACKUP_KV_LAST_VERIFY_TS))
                .ok()
                .flatten()
                .and_then(|b| String::from_utf8(b).ok())
                .and_then(|s| s.parse().ok())
                .unwrap_or(0);
        if now.saturating_sub(last) < BACKUP_VERIFY_INTERVAL_SECS {
            return Ok(None);
        }
        let out = self.data_dir.join("backups");
        let latest = std::fs::read_dir(&out)
            .map_err(|e| BootstrapError::Core(format!("verify read_dir: {e}")))?
            .filter_map(|e| e.ok())
            .map(|e| e.path())
            .filter(|p| {
                p.file_name()
                    .map(|n| {
                        let n = n.to_string_lossy();
                        n.starts_with("aurora-backup-") && n.ends_with(".db")
                    })
                    .unwrap_or(false)
            })
            .max(); // 字典序最大 = 最新
        let Some(latest) = latest else {
            futures::executor::block_on(
                self.core
                    .kv_store
                    .set(BACKUP_KV_LAST_VERIFY_TS, now.to_string().as_bytes()),
            )
            .map_err(|e| BootstrapError::Core(format!("verify watermark: {e}")))?;
            return Ok(None); // 无备份可校验（首启），水位照写
        };
        use aurora_core::backup::verify_backup;
        let expected = futures::executor::block_on(self.core.kv_store.get(BACKUP_KV_LAST_SHA))
            .ok()
            .flatten()
            .and_then(|b| String::from_utf8(b).ok());
        let vr = verify_backup(&latest, expected.as_deref())
            .map_err(|e| BootstrapError::Core(format!("verify run: {e}")))?;
        let ok = vr.integrity_ok && vr.sha_matched.unwrap_or(false);
        if !ok {
            let msg = format!("weekly backup verify FAILED: {latest:?}");
            error!("{}", msg);
            let _ = futures::executor::block_on(
                self.core.kv_store.set(BACKUP_KV_LAST_ERROR, msg.as_bytes()),
            );
        } else {
            info!(path = ?latest, "weekly backup verify passed");
        }
        futures::executor::block_on(
            self.core
                .kv_store
                .set(BACKUP_KV_LAST_VERIFY_TS, now.to_string().as_bytes()),
        )
        .map_err(|e| BootstrapError::Core(format!("verify watermark: {e}")))?;
        Ok(Some(ok))
    }

    /// DK-17 S1：备份状态查询（水位/SHA/错误）。
    pub fn backup_status(&self) -> Result<BackupStatus, BootstrapError> {
        let vals = futures::executor::block_on(self.core.kv_store.batch_get(&[
            BACKUP_KV_LAST_TS,
            BACKUP_KV_LAST_SHA,
            BACKUP_KV_LAST_ERROR,
        ]))
        .map_err(|e| BootstrapError::Core(format!("backup status: {e}")))?;
        let parse_ts = |b: &Option<Vec<u8>>| {
            b.as_ref()
                .and_then(|v| String::from_utf8(v.clone()).ok())
                .and_then(|s| s.parse().ok())
        };
        Ok(BackupStatus {
            last_ts: parse_ts(&vals[0]),
            last_sha: vals[1]
                .as_ref()
                .and_then(|v| String::from_utf8(v.clone()).ok()),
            last_error: vals[2]
                .as_ref()
                .and_then(|v| String::from_utf8(v.clone()).ok()),
        })
    }
}

/// V30-#2: 无 `BootedApp` 句柄形的云端 provider 热重建（mobile-ffi 从 BootedApp
/// 提取 KV/密封器/provider 三件后装配——`BootedApp::reload_ai_cloud` 同源委托,
/// 语义一致: KV 为权威现读→惰性迁移写回→`set_fallback`;视图不可读=Err 且
/// provider 不动 fail-stale;返回=激活态）。
pub async fn reload_ai_cloud_with(
    kv: &dyn KVStore,
    sealer: &dyn aurora_core::l3_domain::system_settings::SecretSealer,
    provider: &aurora_ai::OllamaProvider,
) -> Result<bool, String> {
    let store = hydrate_secret_settings(kv).await?;
    let mut ai = AISettings::load_from(&store, None);
    ai.cloud_api_key = AISettings::load_secret_from(&store, None, sealer).cloud_api_key;
    persist_secret_settings(kv, &store).await?;
    let cloud = build_cloud_provider(&ai);
    provider.set_fallback(cloud);
    // V32-#1: 策略与 fallback **一源同刷**（cloud_active 与否无关——strategy 槽恒设）。
    provider.set_strategy(ai.strategy);
    Ok(provider.fallback_active())
}

/// V32-#1: 策略串→枚举（契约串=serde snake_case 三值;非法→Err 原文透 UI,**未写**）。
pub fn parse_ai_strategy(
    s: &str,
) -> Result<aurora_core::l3_domain::ai_system::InferenceStrategy, String> {
    use aurora_core::l3_domain::ai_system::InferenceStrategy;
    match s.trim() {
        "local_first" => Ok(InferenceStrategy::LocalFirst),
        "cloud_only" => Ok(InferenceStrategy::CloudOnly),
        "auto" => Ok(InferenceStrategy::Auto),
        _ => Err("策略须为 local_first / cloud_only / auto".into()),
    }
}

/// V32-#1: 策略枚举→契约串（与 serde snake_case 同形;两端 JSON/命令返回面共用）。
pub fn ai_strategy_str(s: aurora_core::l3_domain::ai_system::InferenceStrategy) -> &'static str {
    use aurora_core::l3_domain::ai_system::InferenceStrategy;
    match s {
        InferenceStrategy::LocalFirst => "local_first",
        InferenceStrategy::CloudOnly => "cloud_only",
        InferenceStrategy::Auto => "auto",
    }
}

/// V32-#1: 无句柄形策略写回+热重建（`BootedApp::set_ai_strategy` 同源委托;mobile-ffi
/// 三件直传——与 `set_ai_cloud_endpoint_with` 同族）。时序: 解析（Err=未写）→KV 现读
/// 视图→`save_to`（User 层;`ai.strategy` 恒有值——**无清键坑**;save_to 不写
/// cloud_api_key）→KV 持久（`settings:ai.strategy` 在 `AI_SETTINGS_KEYS` 表内）→
/// `reload_ai_cloud_with`（fallback 与 strategy 一源同刷）。返回=有效值串。
pub async fn set_ai_strategy_with(
    kv: &dyn KVStore,
    sealer: &dyn aurora_core::l3_domain::system_settings::SecretSealer,
    provider: &aurora_ai::OllamaProvider,
    strategy: &str,
) -> Result<&'static str, String> {
    let parsed = parse_ai_strategy(strategy)?;
    let store = hydrate_secret_settings(kv).await?;
    let next = AISettings {
        strategy: parsed.clone(),
        ..AISettings::load_from(&store, None)
    };
    next.save_to(&store, SettingsLayer::User, None);
    persist_secret_settings(kv, &store).await?;
    reload_ai_cloud_with(kv, sealer, provider).await?;
    Ok(ai_strategy_str(parsed))
}

/// V32-#2: 端点「测试连接」（无句柄形——desktop cmd / mobile FFI 同源委托）。
/// **纯探测不写任何配置**: 候选 `None`/空串=当前有效值（`resolve_cloud_endpoint` 缺省
/// 回填）;`Some` 须过 `normalize_cloud_endpoint_input`（非法→Err 原文,**未探测**）;
/// key 自 KV 视图经 secret 面读出（有则 `Authorization: Bearer`,无则裸 GET）。
/// `model` **预留不消费**（/models 不按模型过滤;签名对称免双端两套参数形）。
pub async fn test_ai_cloud_endpoint_with(
    kv: &dyn KVStore,
    sealer: &dyn aurora_core::l3_domain::system_settings::SecretSealer,
    base_url: Option<String>,
    model: Option<String>,
) -> Result<aurora_ai::cloud::ModelsProbe, String> {
    let _ = &model;
    let store = hydrate_secret_settings(kv).await?;
    let settings = AISettings::load_from(&store, None);
    let candidate = normalize_cloud_endpoint_input(base_url, None)?.0;
    let base_url = match candidate {
        Some(b) => b,
        None => resolve_cloud_endpoint(&settings).0,
    };
    let key = AISettings::load_secret_from(&store, None, sealer).cloud_api_key;
    Ok(aurora_ai::cloud::probe_models_endpoint(
        &base_url,
        key.as_deref(),
        aurora_ai::cloud::ENDPOINT_TEST_TIMEOUT,
    )
    .await)
}

/// V31-#1: 云端点输入归一（desktop cmd / mobile FFI 同源纯函数）。
/// `None`/纯空白 → `None`（=回缺省——装配层走 `DEFAULT_*`）;`base_url` 有值须以
/// `http://`/`https://` 开头（scheme 按 RFC 3986 大小写不敏感;原串保留不改写）否则
/// Err「端点须以 http(s):// 开头」;`model` trim 后非空。
pub fn normalize_cloud_endpoint_input(
    base_url: Option<String>,
    model: Option<String>,
) -> Result<(Option<String>, Option<String>), String> {
    fn norm(v: Option<String>) -> Option<String> {
        v.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
    }
    let base_url = norm(base_url);
    let model = norm(model);
    if let Some(u) = &base_url {
        let lower = u.to_ascii_lowercase();
        if !lower.starts_with("http://") && !lower.starts_with("https://") {
            return Err("端点须以 http(s):// 开头".into());
        }
    }
    Ok((base_url, model))
}

/// V31-#1: 云端点有效值（**缺省回填**）——`(base_url, model, base_url_is_default,
/// model_is_default)`;缺省常量与 `build_cloud_provider` 同源。
pub fn resolve_cloud_endpoint(settings: &AISettings) -> (String, String, bool, bool) {
    fn non_empty(v: &Option<String>) -> Option<&str> {
        v.as_deref().filter(|x| !x.is_empty())
    }
    (
        non_empty(&settings.cloud_base_url)
            .unwrap_or(aurora_ai::cloud::DEFAULT_BASE_URL)
            .to_string(),
        non_empty(&settings.cloud_model)
            .unwrap_or(aurora_ai::cloud::DEFAULT_MODEL)
            .to_string(),
        non_empty(&settings.cloud_base_url).is_none(),
        non_empty(&settings.cloud_model).is_none(),
    )
}

/// V31-#1: 云端点 KV 写回（**清键语义**）——`AISettings::save_to` 的 `if let Some`
/// 才写、None 不写不清,故回缺省须显式 `delete` KV 键（幂等: 键不存在亦 Ok）——
/// 否则下次 hydrate 把旧值读回,「回缺省」只在本会话成立。视图为准: 有值=set,
/// 无值/空串=delete。
pub async fn persist_ai_cloud_endpoint(
    kv: &dyn KVStore,
    store: &SettingsStore,
) -> Result<(), String> {
    for (kv_key, store_key) in [
        (AI_CLOUD_BASE_URL_KV, "ai.cloud_base_url"),
        (AI_CLOUD_MODEL_KV, "ai.cloud_model"),
    ] {
        let value = match store.get_effective(None, store_key) {
            Some(serde_json::Value::String(s)) if !s.is_empty() => Some(s),
            _ => None,
        };
        match value {
            Some(s) => kv.set(kv_key, s.as_bytes()).await,
            None => kv.delete(kv_key).await,
        }
        .map_err(|e| format!("{kv_key}: 写回失败: {e}"))?;
    }
    Ok(())
}

/// V31-#1: 无句柄形端点写回+热重建（`BootedApp::set_ai_cloud_endpoint` 同源委托;
/// mobile-ffi 三件直传——与 `reload_ai_cloud_with` 同族）。时序: 归一校验（Err=
/// 原样透 UI,**未写**）→KV 现读视图→User 层写/清（None 不写→显式 unset）→KV
/// 持久（清键）→`reload_ai_cloud_with`。reload 失败=Err（此前端点已落 KV,不回滚
/// ——与 key 卡同语义）。返回=云端激活态（key 在场才 true——端点不改变门）。
pub async fn set_ai_cloud_endpoint_with(
    kv: &dyn KVStore,
    sealer: &dyn aurora_core::l3_domain::system_settings::SecretSealer,
    provider: &aurora_ai::OllamaProvider,
    base_url: Option<String>,
    model: Option<String>,
) -> Result<bool, String> {
    let (base_url, model) = normalize_cloud_endpoint_input(base_url, model)?;
    let store = hydrate_secret_settings(kv).await?;
    for (key, value) in [("ai.cloud_base_url", base_url), ("ai.cloud_model", model)] {
        match value {
            Some(s) => store.set(SettingsLayer::User, None, key, serde_json::Value::String(s)),
            None => {
                store.unset(SettingsLayer::User, None, key);
            }
        }
    }
    persist_ai_cloud_endpoint(kv, &store).await?;
    reload_ai_cloud_with(kv, sealer, provider).await
}

/// `build_app_core` 装配产物（外层入 `BootedApp`: core + secret 密封器 + AI provider
/// 热替换句柄）。
type BuiltAppParts = (
    AppCore,
    Arc<dyn SecretSealer>,
    Arc<aurora_ai::OllamaProvider>,
);

/// 构造 AppCore 并注入各 Trait 默认实现（V19 §36.1 步骤 4-5）。
fn build_app_core(
    data_dir: &Path,
    db_path: &Path,
    vault: Arc<LocalDekVault>,
) -> Result<BuiltAppParts, BootstrapError> {
    // 加载系统设置（V19 §16）：默认值基底;V29-#1 段二起 AI cloud key 自 KV
    // 持久视图（settings:ai.*）经 secret 密封器读回（见下方装配位）。
    let mut core_settings = SystemSettings::new();

    // KVStore：基于 SQLite 的实现
    let kv_store: Arc<dyn aurora_core::traits::kv_store::KVStore> = Arc::new(
        aurora_core::l1_infrastructure::storage::SqliteStorage::new(db_path)?,
    );

    // SearchBackend：基于 Tantivy 的全文检索（V19 §28.7）
    let index_dir = data_dir.join("tantivy_index");
    let search: Arc<dyn aurora_core::traits::search_backend::SearchBackend> =
        Arc::new(aurora_core::l1_infrastructure::search::TantivySearchBackend::new(&index_dir)?);

    // CryptoProvider：AES-256-GCM + Argon2id + ML-KEM-768（V19 §28.6 注入式实现）
    let crypto: Arc<dyn aurora_core::traits::crypto_provider::CryptoProvider> =
        Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new());

    // S-01（O-02 债 ×7 清偿）: KV value 级密封透明层——白名单前缀（event:/
    // cal-task:/cal:/bm:/dbview:/liq:/theme:user:——按实际落库键形）内 value
    // seal（vault DEK——DK-37 ai: 位同款注入）+legacy 明文读回退迁移;白名单外
    // 全透传（sync 域零影响——前缀边界即停手边界）。七 store/调用方零改。
    let kv_store: Arc<dyn aurora_core::traits::kv_store::KVStore> =
        Arc::new(aurora_core::traits::sealed_kv::SealedKv::new(
            kv_store,
            Arc::new(aurora_security::VaultSecretSealer::new(
                vault.clone(),
                crypto.clone(),
            )),
        ));

    // V29-#1 段二（AI 设置消费卡）: secret 密封器装配（S-03 seam 真消费点）——
    // RoutedSecretSealer 惰性探测（1a secret-service 持久形 / 1b lazy+重 probe）;
    // cloud key 自 KV 持久视图水合 → provider 构造读**真实 key**（默认值径仅此键
    // 退役）。V30-#1: 端点两键同视图读回+**一元门**（key 即开——缺省端点由
    // `build_cloud_provider` 解析）→ 设 key 即建云 provider。
    let secret_sealer: Arc<dyn SecretSealer> = Arc::new(RoutedSecretSealer::probe_or_vault(
        Arc::new(aurora_security::VaultSecretSealer::new(
            vault.clone(),
            crypto.clone(),
        )),
        KEYCHAIN_SERVICE,
        CLOUD_API_KEY_ACCOUNT,
    ));
    let secret_settings = hydrate_secret_settings_blocking(kv_store.as_ref()).unwrap_or_else(|e| {
        warn!(error = %e, "AI secret settings hydrate failed; treating cloud key as unset");
        SettingsStore::new()
    });
    core_settings.ai.cloud_api_key =
        AISettings::load_secret_from(&secret_settings, None, secret_sealer.as_ref()).cloud_api_key;
    // V30-#1 段①: 云端点（base_url/model）自 KV 视图读回（load_opt_string 同口径:
    // 空串=未设）;其余 AI 段仍默认值。
    let endpoint_view = AISettings::load_from(&secret_settings, None);
    core_settings.ai.cloud_base_url = endpoint_view.cloud_base_url;
    core_settings.ai.cloud_model = endpoint_view.cloud_model;
    // V32-#1: 策略初值（KV 持久 `settings:ai.strategy`;未设=缺省 local_first）。
    core_settings.ai.strategy = endpoint_view.strategy;
    // 惰性迁移写回（dek-v1→keychain-v1 / legacy 直迁）经 KV 持久;失败仅 warn
    // （内存态有效,下次启动重试——迁移幂等）。
    if let Err(e) = persist_secret_settings_blocking(kv_store.as_ref(), &secret_settings) {
        warn!(error = %e, "AI secret settings persist failed; lazy migration not durable this boot");
    }

    // SyncTarget：iroh P2P 同步
    let sync_target: Arc<dyn aurora_core::traits::sync_target::SyncTarget> =
        Arc::new(aurora_core::l1_infrastructure::p2p::IrohSyncTarget::new());

    // AIProvider：本地 Ollama HTTP（V19 §7.2「本地 AI」），本地不可达时降级到
    // 可选的云 Provider（OpenAI 兼容端点）。云端 fallback 仅在用户通过
    // SystemSettings.ai.cloud_api_key 配置之后才会启用（V30-#1: 设 key 即建——
    // 一元门;同会话热替换经 `BootedApp::reload_ai_cloud`）。
    let ai_settings = &core_settings.ai;
    // V30-#1: 构造单源 `build_cloud_provider`（一元门;启动与热替换同形）。
    let cloud = build_cloud_provider(ai_settings);
    let ai_provider = Arc::new(aurora_ai::OllamaProvider::new_with_fallback(
        ai_settings.ollama_base_url.clone(),
        ai_settings.ollama_model.clone(),
        cloud,
    ));
    // 后台周期探测 is_available；无 tokio runtime 时自动跳过探测。
    ai_provider.start_probing();
    let ai: Arc<dyn aurora_core::traits::ai_provider::AIProvider> = ai_provider.clone();

    // OcrProvider：PaddleOCR（本地）
    let ocr: Arc<dyn aurora_core::traits::ocr_provider::OcrProvider> =
        Arc::new(aurora_core::l1_infrastructure::ocr::PaddleOcrEngine::new());

    // PluginRuntime：Wasmtime WASM 运行时（V19 §28.5）
    let plugin: Arc<dyn aurora_core::traits::plugin_runtime::PluginRuntime> =
        Arc::new(aurora_core::l1_infrastructure::wasm::WasmtimeRuntime::new()?);

    // EventBus 持久化：SQLite event_queue 表（ARCH-003）
    let event_bus_store: Arc<dyn aurora_core::event_bus::layered::EventQueueStore> = Arc::new(
        aurora_core::event_bus::sqlite_queue::SqliteEventQueue::new(db_path)?,
    );

    // V20 Phase 1 §4.5: 搜索索引投影（读模型）— 消费事件投影到 Tantivy，
    // 水位线存 KVStore；启动 catch_up 增量追赶，verify 失败自动全量重建。
    // 全量数据源: KVStore `note:` 前缀（NoteRecord JSON）— rebuild 自愈可用。
    // 注意: 回调在 block_on 内执行（投影 rebuild 由 async 上下文驱动），
    // 此处用阻塞读 kv 的方式不可行（kv 是 async trait）→ 改为捕获 runtime
    // 句柄 + dedicated blocking thread。
    let kv_for_source = kv_store.clone();
    // DK-02 S1 补丁：unseal 能力进回调（'static move 语义 → 闭包外克隆捕获）
    let vault_for_source = vault.clone();
    let crypto_for_source = crypto.clone();
    let search_projection: Arc<aurora_core::l2_engines::search_projection::SearchIndexProjection> =
        Arc::new(
            aurora_core::l2_engines::search_projection::SearchIndexProjection::new(
                search.clone(),
                kv_store.clone(),
                Box::new(move || {
                    // 数据源回调（同步签名）: 经独立线程 + 轻量 runtime 驱动 async kv 扫描。
                    // 重建为低频操作（verify 失败/手动），线程开销可接受。
                    let kv = kv_for_source.clone();
                    let vault = vault_for_source.clone();
                    let crypto = crypto_for_source.clone();
                    // DK-02 S1 补丁：捕获 unseal 能力——desktop seal 形态下 note: 落库
                    // 为密文，回调需 vault.decrypt 解封装后反序列化（曾致 rebuild
                    // 产空索引且无告警——挂起项 #2 根因）。
                    std::thread::scope(|s| {
                        s.spawn(move || {
                        tokio::runtime::Builder::new_current_thread()
                            .enable_all()
                            .build()
                            .ok().map(|rt| rt.block_on(async {
                                    // DK-02 S1: 软删笔记不进搜索源（trash:{id} 在册者
                                    // 排除——rebuild 不索回回收站笔记）。scan 失败不再
                                    // 静默吞掉（曾致 rebuild 产空索引无告警），warn 留痕。
                                    let notes_scan = kv.scan_prefix("note:").await;
                                    let trash_scan = kv.scan_prefix("trash:").await;
                                    if let Err(e) = &notes_scan {
                                        tracing::warn!(error = %e, "search source: note: scan failed; rebuild yields empty index");
                                    }
                                    let trashed: std::collections::HashSet<String> =
                                        trash_scan
                                            .unwrap_or_default()
                                            .into_iter()
                                            .map(|(k, _)| {
                                                k.trim_start_matches("trash:").to_string()
                                            })
                                            .collect();
                                    let pairs = notes_scan.unwrap_or_default();
                                    pairs
                                        .iter()
                                        .filter(|(k, _)| {
                                            k.strip_prefix("note:")
                                                .map(|id| !trashed.contains(id))
                                                .unwrap_or(false)
                                        })
                                        .filter_map(|(k, bytes)| {
                                            // note:{id} → IndexEntry（NoteRecord JSON 反序列化）
                                            let id = k.strip_prefix("note:")?.to_string();
                                            #[derive(serde::Deserialize)]
                                            struct Rec {
                                                title: String,
                                                content: String,
                                                updated_at: String,
                                                #[serde(default)]
                                                encryption: String,
                                            }
                                            let rec: Rec = match serde_json::from_slice(bytes)
                                            {
                                                Ok(r) => r,
                                                Err(_) => {
                                                    // seal 密文 → unseal 后再解
                                                    let plain =
                                                        vault.decrypt(crypto.as_ref(), bytes).ok()?;
                                                    serde_json::from_slice(&plain).ok()?
                                                }
                                            };
                                            Some(aurora_core::traits::search_backend::IndexEntry {
                                                note_id: id,
                                                content: rec.content,
                                                metadata:
                                                    aurora_core::traits::search_backend::NoteMetadata {
                                                        title: rec.title,
                                                        tags: vec![],
                                                        workspace_id: String::new(),
                                                        // DK-07 S3: 密级传播 — 加密笔记进索引前被投影过滤（锁定态不可见）
                                                        encryption: if rec.encryption
                                                            == "aes256gcm"
                                                        {
                                                            aurora_core::traits::search_backend::IndexEncryption::Encrypted
                                                        } else {
                                                            aurora_core::traits::search_backend::IndexEncryption::Plaintext
                                                        },
                                                        updated_at: chrono::DateTime::parse_from_rfc3339(&rec.updated_at)
                                                            .ok()
                                                            .map(|dt| dt.with_timezone(&chrono::Utc)),
                                                    },
                                            })
                                        })
                                        .collect::<Vec<_>>()
                                }))
                            .unwrap_or_default()
                    })
                    .join()
                    .unwrap_or_default()
                    })
                }),
            ),
        );

    // V20 Phase 2: 双链投影接 SQLite links 表 — 事件驱动双写
    // （内存投影 + links 表持久化），跨进程可用; 数据源读表（rebuild）。
    let links_conn = rusqlite::Connection::open(db_path)
        .map_err(|e| BootstrapError::Core(format!("links connection: {e}")))?;
    let db_path_for_links = db_path;
    let bidi_link_projection: Arc<
        aurora_core::l2_engines::bidi_link_projection::BidiLinkProjection,
    > = Arc::new(
        aurora_core::l2_engines::bidi_link_projection::BidiLinkProjection::new_with_sqlite(
            kv_store.clone(),
            links_conn,
        ),
    );
    // 启动期: 从 links 表重建内存投影（跨进程恢复）
    for row in aurora_core::l2_engines::bidi_link_projection::links_from_sqlite(db_path_for_links) {
        bidi_link_projection.apply_link(
            &row.source_note_id,
            &row.target_note_id,
            &aurora_core::event_bus::layered::LinkAction::Created,
        );
    }

    // 四投影之三: 任务投影（TodayView 数据源 — §5.4.2 架构约束:
    // 聚合结果由 Rust 侧产出，前端只渲染）。数据源: KVStore note: 前缀
    // 播种行（与 FFI note_created_seed 语义一致 — 保证 rebuild 后
    // TodayView 有内容 + verify 数量一致性闭环; 任务容器结构化数据
    // 接入 FFI 事件后由存储层提供全量行）。
    let kv_for_tasks = kv_store.clone();
    let task_projection: Arc<aurora_core::l2_engines::task_projection::TaskProjection> = Arc::new(
        aurora_core::l2_engines::task_projection::TaskProjection::new(
            kv_store.clone(),
            Box::new(move || {
                let kv = kv_for_tasks.clone();
                std::thread::scope(|s| {
                    s.spawn(move || {
                        tokio::runtime::Builder::new_current_thread()
                            .enable_all()
                            .build()
                            .ok().map(|rt| rt.block_on(async {
                                    // dk02_s2 根因二层: 软删笔记不播种——note: 物理
                                    // 键在软删后保留（restore 数据源）,须排除 trash:
                                    // 标记键覆盖的笔记（与 list_notes/mobile list_notes_impl
                                    // 同口径）,否则 rebuild/verify 把级联清理的行复活成幽灵任务。
                                    let (notes, trashed) = tokio::join!(
                                        kv.scan_prefix("note:"),
                                        kv.scan_prefix("trash:")
                                    );
                                    let trash_ids: std::collections::HashSet<String> = trashed
                                        .unwrap_or_default()
                                        .iter()
                                        .filter_map(|(k, _)| {
                                            k.strip_prefix("trash:").map(str::to_string)
                                        })
                                        .collect();
                                    notes
                                        .unwrap_or_default()
                                        .iter()
                                        .filter_map(|(k, _bytes)| {
                                            let note_id = k.strip_prefix("note:")?.to_string();
                                            if trash_ids.contains(&note_id) {
                                                return None; // 已软删——回收站内不播种
                                            }
                                            Some(aurora_core::l2_engines::task_projection::TaskViewRow {
                                                task_id: format!("seed:{note_id}"),
                                                note_id,
                                                title: String::new(),
                                                status: "inbox".into(),
                                                priority: "medium".into(),
                                                due_date: None,
                    block_id: String::new(),
                    estimate_minutes: 0,
                    actual_minutes: 0,
                    parent_task_id: String::new(),
                    progress: 0.0,
                    completed_at: None,
                                            })
                                        })
                                        .collect::<Vec<_>>()
                                }))
                            .unwrap_or_default()
                    })
                    .join()
                    .unwrap_or_default()
                })
            }),
        ),
    );

    // DK-28: 任务投影注入状态历史源——rebuild 时重放 TaskStatusChanged
    // 历史（seq 升序），存量任务 completed_at 激活（在线路径同口径：
    // 终态 stamp / 回退清 None；stamp=重建时刻口径注记见投影 doc）。
    {
        let store_for_hist = event_bus_store.clone();
        task_projection.with_status_history(Box::new(move || {
            store_for_hist
                .events_after(0)
                .unwrap_or_default()
                .iter()
                .filter_map(|ev| {
                    let ev: aurora_core::event_bus::layered::AppEvent =
                        serde_json::from_str(&ev.payload).ok()?;
                    match ev {
                        aurora_core::event_bus::layered::AppEvent::TaskStatusChanged {
                            task_id,
                            new_status,
                            ..
                        } => Some((task_id, new_status)),
                        _ => None,
                    }
                })
                .collect()
        }));
    }

    // DK-27: 标签投影（tag↔note 轻量映射 — 智能文件夹 tags 条件数据源）。
    // 数据源: KV note: 前缀 NoteRecord.tags（serde default 兼容存量——
    // 存量笔记首次标签变更前投影态为空集，诚实化口径）。
    let kv_for_tags = kv_store.clone();
    let tags_projection: Arc<aurora_core::l2_engines::tags_projection::TagsProjection> = Arc::new(
        aurora_core::l2_engines::tags_projection::TagsProjection::new(
            kv_store.clone(),
            Box::new(move || {
                let kv = kv_for_tags.clone();
                std::thread::scope(|s| {
                    s.spawn(move || {
                        tokio::runtime::Builder::new_current_thread()
                            .enable_all()
                            .build()
                            .ok()
                            .map(|rt| {
                                rt.block_on(async {
                                    let (notes, trashed) = tokio::join!(
                                        kv.scan_prefix("note:"),
                                        kv.scan_prefix("trash:")
                                    );
                                    // dk02_s2 根因二层同类清扫: 软删笔记的 tags 不进
                                    // 智能文件夹数据源（note: 物理键保留——须滤 trash:,
                                    // 否则 verify-rebuild 把级联清理的行复活成幽灵笔记）。
                                    let trash_ids: std::collections::HashSet<String> = trashed
                                        .unwrap_or_default()
                                        .iter()
                                        .filter_map(|(k, _)| {
                                            k.strip_prefix("trash:").map(str::to_string)
                                        })
                                        .collect();
                                    notes
                                        .unwrap_or_default()
                                        .iter()
                                        .filter_map(|(k, bytes)| {
                                            let note_id = k.strip_prefix("note:")?.to_string();
                                            if trash_ids.contains(&note_id) {
                                                return None; // 已软删——回收站内不播种
                                            }
                                            let rec: aurora_core::write_path::NoteRecord =
                                                serde_json::from_slice(bytes).ok()?;
                                            Some((note_id, rec.tags))
                                        })
                                        .collect::<Vec<_>>()
                                })
                            })
                            .unwrap_or_default()
                    })
                    .join()
                    .unwrap_or_default()
                })
            }),
        ),
    );

    let core = AppCoreBuilder::new()
        .kv_store(kv_store)
        .search(search)
        .crypto(crypto)
        .sync_target(sync_target)
        .ai(ai)
        .ocr(ocr)
        .plugin(plugin)
        .event_bus_store(event_bus_store)
        .projection(search_projection)
        .projection(bidi_link_projection)
        .projection(task_projection)
        .projection(tags_projection)
        .build();
    // secret 密封器+AI provider 句柄随 core 一并交出（单实例长存;外层入 BootedApp
    // ——热替换/激活态接点）。
    Ok((core, secret_sealer, ai_provider))
}

// ── DK-1.3 setup 巨石下沉（Alpha 批复 2026-10-18：跨 crate 签名预批授权）──
// 装配逻辑下沉本 crate（desktop 侧只留壳）——批复三块中可独立子段：
// ①混合检索装配（类型全 core/ai 自有面）②插件启动恢复（组合两个 restore）
// ③每小时 tick 定时器（BootedApp 自有方法+审计 flush）。

/// 混合检索装配（DK-03 S3b——向量路 768 = nomic-embed-text 本地口径）。
/// 返回三件套由 desktop 侧挂 static 锁（manage/挂载留壳语义——批复③）。
/// 诚实标注（原文照搬）：维度按配置口径冻结，AIProvider 实际模型维度
/// 不符时 index_note 维度守卫报错 → 索引管线 log warn 静默失效，BM25 兜底。
pub fn build_hybrid_searcher(
    core: &aurora_core::app_core::AppCore,
    model: &str,
    dim: u32,
) -> (
    std::sync::Arc<aurora_core::l2_engines::vector_search::VectorIndex>,
    std::sync::Arc<dyn aurora_core::l2_engines::vector_search::EmbedProvider>,
    std::sync::Arc<aurora_core::l2_engines::hybrid_search::HybridSearcher>,
) {
    let vec_idx = std::sync::Arc::new(aurora_core::l2_engines::vector_search::vector_index_for(
        core, model, dim,
    ));
    let embed: std::sync::Arc<dyn aurora_core::l2_engines::vector_search::EmbedProvider> =
        std::sync::Arc::new(aurora_ai::embed::EmbedFromAiProvider::new(
            core.ai.clone(),
            model,
            dim,
        ));
    let hybrid = std::sync::Arc::new(aurora_core::l2_engines::hybrid_search::HybridSearcher::new(
        core.search.clone(),
        vec_idx.clone(),
        embed.clone(),
    ));
    (vec_idx, embed, hybrid)
}

/// 插件启动恢复组合面：restore_installed + restore_audit（损坏不阻断启动
/// ——installer 语义；审计快照损坏 fail-open 返回 0）。
/// 返回 (已恢复安装件数, 已回灌审计条数)——desktop 侧负责 block_on+日志。
pub async fn restore_plugin_runtime(
    runtime: &std::sync::Arc<aurora_plugin::wasm_runtime::WasmRuntime>,
    kv: &std::sync::Arc<dyn aurora_core::traits::kv_store::KVStore>,
) -> (usize, usize) {
    let restored = aurora_plugin::installer::restore_installed(runtime, kv).await;
    let audit_restored = aurora_plugin::audit::restore_audit(runtime, kv.as_ref())
        .await
        .unwrap_or(0);
    (restored, audit_restored)
}

/// 每小时 tick 定时器（DK-17 S2——备份水位+每周完整性校验+审计 flush，
/// check_and_backup 内含水位/校验判断，幂等）。
/// 首跳立即返回跳过（boot 已做过水位备份/校验）——语义与原 desktop 内联
/// 实现逐行等价；tokio::spawn 等价 tauri::async_runtime::spawn（批复确认）。
pub fn spawn_hourly_ticker(
    booted: std::sync::Arc<BootedApp>,
    runtime: std::sync::Arc<aurora_plugin::wasm_runtime::WasmRuntime>,
) {
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(std::time::Duration::from_secs(3600));
        ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        ticker.tick().await; // 首跳立即返回——boot 已做过水位备份/校验，跳过
        loop {
            ticker.tick().await;
            match booted.maybe_backup_on_boot() {
                Ok(Some(r)) => tracing::info!(path = ?r.path, "hourly tick backup created"),
                Ok(None) => {}
                Err(e) => tracing::warn!(error = %e, "hourly tick backup failed"),
            }
            match booted.verify_backups_if_due() {
                Ok(Some(true)) => tracing::info!("hourly tick weekly verify passed"),
                Ok(Some(false)) => tracing::warn!("hourly tick weekly verify FAILED"),
                Ok(None) => {}
                Err(e) => tracing::warn!(error = %e, "hourly tick verify errored"),
            }
            // DK-审计面落盘：每小时 flush 审计快照到 KV
            match aurora_plugin::audit::persist_audit(&runtime, booted.core.kv_store.as_ref()).await
            {
                Ok(n) if n > 0 => tracing::debug!(n, "hourly audit snapshot flushed"),
                Ok(_) => {}
                Err(e) => tracing::warn!(error = %e, "hourly audit flush errored"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bootstrap_creates_runnable_core() {
        let dir = tempfile::tempdir().unwrap();
        let app = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        assert_eq!(app.core.crypto.algorithm_version(), 1);
        assert!(dir.path().join("aurora.db").exists());
        assert!(dir.path().join("keys").join("dek.bin").exists());
    }

    /// DK-17 S1：boot 备份链——force 备份产出+水位/SHA 更新+水位新鲜不重复触发。
    #[test]
    fn dk17_backup_boot_watermark() {
        let dir = tempfile::tempdir().unwrap();
        let app = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        futures::executor::block_on(app.core.kv_store.set("k", b"v")).unwrap();

        let rep = app.run_backup_now().unwrap().expect("首次强制备份必有产物");
        assert!(rep.size_bytes > 0);

        let st = app.backup_status().unwrap();
        assert_eq!(st.last_sha.as_deref(), Some(rep.sha256_hex.as_str()));
        assert!(st.last_ts.is_some());
        assert!(st.last_error.is_none());

        // 水位刚更新 → maybe 不重复触发
        assert!(app.maybe_backup_on_boot().unwrap().is_none());

        // 备份目录存在产物文件
        assert!(dir.path().join("backups").read_dir().unwrap().count() >= 1);
    }

    /// DK-17 S2：每周校验水位——首次触发→立即再调不重复；轮转在 run_backup_now
    /// 内联（造 3 份备份后 keep=2 收敛）。
    #[test]
    fn dk17_verify_watermark_and_rotation() {
        let dir = tempfile::tempdir().unwrap();
        let app = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        // 首次校验（无备份可验——水位照写，返回 None）
        assert_eq!(app.verify_backups_if_due().unwrap(), None);
        // 水位已写 → 立即再调不重复
        assert_eq!(app.verify_backups_if_due().unwrap(), None);

        // 造两份备份（boot 水位已有一份 → 共三份；keep 缺省 7 全保留）
        app.run_backup_now().unwrap();
        app.run_backup_now().unwrap();
        let backups = dir.path().join("backups");
        assert_eq!(
            std::fs::read_dir(&backups).unwrap().count(),
            3,
            "boot 1 + 测试 2 = 3；keep=7 不轮转"
        );
        // keep=2 → 第四次备份触发轮转收敛到 2 份（真删除行为断言）
        futures::executor::block_on(app.core.kv_store.set(BACKUP_KV_KEEP, b"2")).unwrap();
        app.run_backup_now().unwrap();
        assert_eq!(
            std::fs::read_dir(&backups).unwrap().count(),
            2,
            "keep=2 轮转收敛——最旧两份被删"
        );
    }

    /// O-11（2026-12-06 Leo 直执行）: 备份演练 RPO/RTO 实证——现实规模全链计时。
    ///
    /// **RTO 面**: 2000 篇 ×~1KB（KV note:{id} 通道——与生产写入同径）→
    /// 备份→SHA 校验→恢复→行数对账 wall-clock;数字进 `--nocapture` 输出
    /// （dk17_drill.sh 周 artifact 载体）。目标 ≤15min（DK-17 口径）。
    /// **RPO 面**: 触发链实证——周期水位门 3600s（1h 窗）+ boot 兜底（水位
    /// 过期补备）+ 手动零门槛;最坏数据损失窗口=1h ≤ 目标。桌面假设: 应用
    /// 重启节奏覆盖窗;长会话场景手动触发可用（观察项入实证文档）。
    #[test]
    fn o11_drill_rto_rpo() {
        use aurora_core::backup;
        let dir = tempfile::tempdir().unwrap();
        let app = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        // 现实规模种子: 2000 篇 ×~1KB
        let t_seed = std::time::Instant::now();
        for i in 0..2000u32 {
            let content = format!("note-{i:04} {}", "A".repeat(1024));
            futures::executor::block_on(
                app.core
                    .kv_store
                    .set(&format!("note:{i}"), content.as_bytes()),
            )
            .unwrap();
        }
        let seed_ms = t_seed.elapsed().as_millis();

        // ── RTO: 备份（BackupReport 自带 duration_ms 交叉对账）──
        let t_backup = std::time::Instant::now();
        let rep = app.run_backup_now().unwrap().expect("实证备份必有产物");
        let backup_ms = t_backup.elapsed().as_millis();
        assert!(
            rep.size_bytes > 2_000_000,
            "2000×1KB 应有 MB 级产物: {}",
            rep.size_bytes
        );
        assert!(rep.duration_ms > 0, "BackupReport 自计时在案");

        // ── RTO: SHA 校验（integrity+对账）──
        let t_verify = std::time::Instant::now();
        let vrep = backup::verify_backup(&rep.path, Some(&rep.sha256_hex)).unwrap();
        let verify_ms = t_verify.elapsed().as_millis();
        assert!(vrep.integrity_ok, "integrity 快照校验过");
        assert_eq!(vrep.sha_matched, Some(true), "SHA 对账过");

        // ── RTO: 恢复（sqlite online-backup API 入新库）+ 行数对账 ──
        let t_restore = std::time::Instant::now();
        let target_path = dir.path().join("restore_target.db");
        let mut target = rusqlite::Connection::open(&target_path).unwrap();
        backup::restore_backup(&rep.path, &mut target).unwrap();
        let restore_ms = t_restore.elapsed().as_millis();
        let rows: i64 = target
            .query_row("SELECT COUNT(*) FROM kv_store", [], |r| r.get(0))
            .unwrap();
        assert!(rows >= 2000, "恢复库 kv 行数 ≥2000: {rows}");

        let rto_total = backup_ms + verify_ms + restore_ms;
        println!(
            "O11-RTO-DRILL seed={seed_ms}ms size={}B backup={backup_ms}ms verify={verify_ms}ms restore={restore_ms}ms total_rto={rto_total}ms target=900000ms PASS",
            rep.size_bytes
        );
        assert!(rto_total < 900_000, "RTO 实测 {rto_total}ms 超 15min 目标");

        // ── RPO: 触发链实证 ──
        // ① 机制窗常量=3600s（1h——RPO 上界机制）
        assert_eq!(BACKUP_INTERVAL_SECS, 3600, "RPO 机制窗=1h");
        // ② 水位新鲜 → boot 兜底窗内幂等不重复
        assert!(
            app.maybe_backup_on_boot().unwrap().is_none(),
            "水位新鲜窗内不触发"
        );
        // ③ 水位过期 → boot 兜底补备（伪造过期水位）
        futures::executor::block_on(app.core.kv_store.set(BACKUP_KV_LAST_TS, b"0")).unwrap();
        assert!(
            app.maybe_backup_on_boot().unwrap().is_some(),
            "过期水位触发补备份"
        );
        println!(
            "O11-RPO-DRILL interval=3600s boot_catchup=on manual=unconditional worst_case_window=1h target=1h PASS"
        );
    }

    /// DK-10 切片 3：AI 云策略 set → 内存即时 + 重启 KV 预载恢复（闭环）。
    #[test]
    fn ai_policy_round_trip_across_restart() {
        use aurora_ai::policy::WorkspacePolicy;
        let dir = tempfile::tempdir().unwrap();
        let ws = AI_DEFAULT_WORKSPACE_ID;
        {
            let app = bootstrap(
                dir.path(),
                std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
            )
            .unwrap();
            assert_eq!(
                app.ai_cloud_policy(ws),
                WorkspacePolicy::AllowCloud,
                "缺省 AllowCloud（DK-07 冻结契约）"
            );
            app.set_ai_cloud_policy(ws, true).unwrap();
            assert_eq!(
                app.ai_cloud_policy(ws),
                WorkspacePolicy::DenyCloud,
                "set 后内存即时一致"
            );
        } // drop = 模拟杀进程
        let app2 = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        assert_eq!(
            app2.ai_cloud_policy(ws),
            WorkspacePolicy::DenyCloud,
            "重启后 KV 预载恢复 Deny（闭环）"
        );
        app2.set_ai_cloud_policy(ws, false).unwrap();
        assert_eq!(app2.ai_cloud_policy(ws), WorkspacePolicy::AllowCloud);
    }

    /// V20 Phase 1 退出条件: 杀进程后索引自动补齐（投影水位线增量追赶）。
    #[tokio::test]
    async fn bootstrap_projection_catch_up_across_restart() {
        let dir = tempfile::tempdir().unwrap();

        // ── 第一次启动: 发事件 → 投影追赶 ──
        {
            let app = bootstrap(
                dir.path(),
                std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
            )
            .unwrap();
            app.core.startup().unwrap();
            app.core
                .event_bus
                .publish(aurora_core::event_bus::layered::AppEvent::NoteCreated {
                    note_id: "n1".into(),
                    title: "架构投影验证".into(),
                    content: "V20 Phase 1".into(),
                });
            app.core.catch_up_projections().await.unwrap();

            let hits = app
                .core
                .search
                .search(
                    "架构",
                    &aurora_core::traits::search_backend::SearchOptions::default(),
                )
                .await
                .unwrap();
            assert_eq!(hits.hits.len(), 1, "中文事件应已投影到索引（jieba）");
        } // core drop = 模拟杀进程

        // ── 第二次启动: seq 恢复 + 新事件 + 增量追赶 ──
        {
            let app2 = bootstrap(
                dir.path(),
                std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
            )
            .unwrap();
            app2.core.startup().unwrap(); // restore_seq + replay
            app2.core
                .event_bus
                .publish(aurora_core::event_bus::layered::AppEvent::NoteCreated {
                    note_id: "n2".into(),
                    title: "重启后新增笔记".into(),
                    content: String::new(),
                });
            app2.core.catch_up_projections().await.unwrap();

            // 分开查询两篇（空查询在 QueryParser 下不可靠）
            let old = app2
                .core
                .search
                .search(
                    "架构",
                    &aurora_core::traits::search_backend::SearchOptions::default(),
                )
                .await
                .unwrap();
            let ids: Vec<&str> = old.hits.iter().map(|h| h.note_id.as_str()).collect();
            assert!(ids.contains(&"n1"), "旧索引跨重启保留: {ids:?}");

            let new = app2
                .core
                .search
                .search(
                    "重启",
                    &aurora_core::traits::search_backend::SearchOptions::default(),
                )
                .await
                .unwrap();
            let ids2: Vec<&str> = new.hits.iter().map(|h| h.note_id.as_str()).collect();
            assert!(ids2.contains(&"n2"), "新事件增量投影: {ids2:?}");
        }
    }

    #[test]
    fn bootstrap_is_idempotent_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let first = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        // writerchurn（b657e77）后 IndexWriter 常驻持锁——先释放 first 再 boot
        //（幂等断言语义不变：DEK 重用验证的是持久化恢复，非双实例并存）。
        let dek1 = first.vault.dek().to_vec();
        drop(first);
        let second = bootstrap(
            dir.path(),
            std::sync::Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        assert_eq!(
            dek1.as_slice(),
            second.vault.dek(),
            "restart must reuse DEK"
        );
    }

    /// V31-#1: 端点输入归一——空白/空串=回缺省(None);前缀校验 http(s)://
    /// （大小写不敏感,原串保留）;trim 生效;model 空白=None。
    #[test]
    fn v31_1_normalize_cloud_endpoint_input() {
        use super::normalize_cloud_endpoint_input as norm;
        assert_eq!(norm(None, None).unwrap(), (None, None));
        assert_eq!(
            norm(Some("  ".into()), Some(String::new())).unwrap(),
            (None, None),
            "纯空白/空串=回缺省"
        );
        assert_eq!(
            norm(
                Some(" https://api.example.com/v1 ".into()),
                Some(" gpt-x ".into())
            )
            .unwrap(),
            (
                Some("https://api.example.com/v1".into()),
                Some("gpt-x".into())
            ),
            "trim+原串保留"
        );
        assert_eq!(
            norm(Some("HTTP://Example.com/v1".into()), None)
                .unwrap()
                .0
                .unwrap(),
            "HTTP://Example.com/v1",
            "scheme 大小写不敏感"
        );
        for bad in [
            "api.openai.com/v1",
            "ftp://x",
            "https:/x",
            "localhost:11434",
        ] {
            let e = norm(Some(bad.into()), None).unwrap_err();
            assert_eq!(e, "端点须以 http(s):// 开头", "{bad}");
        }
        assert!(norm(None, Some("   ".into())).unwrap().1.is_none());
    }

    /// V31-#1: 缺省回填+`*_is_default` 标记（空串 model 按未设→缺省）。
    #[test]
    fn v31_1_resolve_cloud_endpoint_defaults() {
        let (b, m, bd, md) = resolve_cloud_endpoint(&AISettings::default());
        assert_eq!(
            (b.as_str(), m.as_str()),
            (
                aurora_ai::cloud::DEFAULT_BASE_URL,
                aurora_ai::cloud::DEFAULT_MODEL
            )
        );
        assert!(bd && md);
        let custom = AISettings {
            cloud_base_url: Some("https://x/v1".into()),
            cloud_model: Some(String::new()),
            ..AISettings::default()
        };
        let (b, m, bd, md) = resolve_cloud_endpoint(&custom);
        assert_eq!(b, "https://x/v1");
        assert_eq!(m, aurora_ai::cloud::DEFAULT_MODEL);
        assert!(!bd && md, "空串 model=未设→缺省");
    }

    /// V31-#1: 端点写回往返+**回缺省清键**（KV 键 delete 而非留旧值）+热重建
    /// 调用（key 在场→全程 active;校验 Err=未写——KV 零变）。
    #[tokio::test]
    async fn v31_1_endpoint_roundtrip_clear_and_reload() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(LocalDekVault::load_or_create(dir.path()).unwrap());
        let sealer = aurora_security::VaultSecretSealer::new(
            vault,
            Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new()),
        );
        let kv = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        // 存 key（经 secret 面）→ provider 激活
        let store = hydrate_secret_settings(&kv).await.unwrap();
        AISettings {
            cloud_api_key: Some("sk-v31".into()),
            ..AISettings::default()
        }
        .save_secret_to(&store, SettingsLayer::User, None, &sealer)
        .unwrap();
        persist_secret_settings(&kv, &store).await.unwrap();
        let provider = aurora_ai::OllamaProvider::new("http://127.0.0.1:11434", "llama3");
        assert!(!provider.fallback_active());
        assert!(
            reload_ai_cloud_with(&kv, &sealer, &provider).await.unwrap(),
            "key 在场→激活"
        );
        // 写端点
        assert!(set_ai_cloud_endpoint_with(
            &kv,
            &sealer,
            &provider,
            Some("https://api.example.com/v1".into()),
            Some("m2".into()),
        )
        .await
        .unwrap());
        assert!(kv.get(AI_CLOUD_BASE_URL_KV).await.unwrap().is_some());
        let view = hydrate_secret_settings(&kv).await.unwrap();
        let (b, m, bd, md) = resolve_cloud_endpoint(&AISettings::load_from(&view, None));
        assert_eq!(
            (b.as_str(), m.as_str()),
            ("https://api.example.com/v1", "m2")
        );
        assert!(!bd && !md);
        // 校验失败=未写（KV 零变）
        assert!(set_ai_cloud_endpoint_with(
            &kv,
            &sealer,
            &provider,
            Some("no-scheme".into()),
            None
        )
        .await
        .is_err());
        assert_eq!(
            kv.get(AI_CLOUD_BASE_URL_KV).await.unwrap(),
            Some(b"https://api.example.com/v1".to_vec())
        );
        // 回缺省=显式清键——**逐字段**语义: None/空串=该字段回缺省。
        // ① 只清 base_url（model 照传保留）
        assert!(
            set_ai_cloud_endpoint_with(&kv, &sealer, &provider, None, Some("m2".into()))
                .await
                .unwrap()
        );
        assert!(
            kv.get(AI_CLOUD_BASE_URL_KV).await.unwrap().is_none(),
            "空串=回缺省→KV 键删除"
        );
        assert_eq!(
            kv.get(AI_CLOUD_MODEL_KV).await.unwrap(),
            Some(b"m2".to_vec()),
            "model 照传→保留"
        );
        let view = hydrate_secret_settings(&kv).await.unwrap();
        let (b, m, bd, md) = resolve_cloud_endpoint(&AISettings::load_from(&view, None));
        assert_eq!(
            (b.as_str(), m.as_str()),
            (aurora_ai::cloud::DEFAULT_BASE_URL, "m2")
        );
        assert!(bd && !md);
        // ② 两参皆空 → 两键同清（全回缺省;跨「重启」hydrate 读回仍是缺省）
        assert!(set_ai_cloud_endpoint_with(
            &kv,
            &sealer,
            &provider,
            Some(String::new()),
            Some("  ".into()),
        )
        .await
        .unwrap());
        assert!(kv.get(AI_CLOUD_MODEL_KV).await.unwrap().is_none());
        let view = hydrate_secret_settings(&kv).await.unwrap();
        let (b, m, bd, md) = resolve_cloud_endpoint(&AISettings::load_from(&view, None));
        assert_eq!(
            (b.as_str(), m.as_str()),
            (
                aurora_ai::cloud::DEFAULT_BASE_URL,
                aurora_ai::cloud::DEFAULT_MODEL
            )
        );
        assert!(bd && md);
        assert!(
            provider.fallback_active(),
            "reload 调用后 key 仍在→端点改动不丢激活"
        );
    }

    /// V32-#1: 三值往返（跨「重启」hydrate 读回——持久键 `settings:ai.strategy`）
    /// +reload 后 provider 策略变 + 非法值 Err 未写。
    #[tokio::test]
    async fn v32_1_strategy_roundtrip_reload_and_invalid() {
        use aurora_core::l3_domain::ai_system::InferenceStrategy;
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(LocalDekVault::load_or_create(dir.path()).unwrap());
        let sealer = aurora_security::VaultSecretSealer::new(
            vault,
            Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new()),
        );
        let kv = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        let provider = aurora_ai::OllamaProvider::new("http://127.0.0.1:11434", "llama3");
        assert_eq!(
            provider.strategy(),
            InferenceStrategy::LocalFirst,
            "缺省=本地优先"
        );
        for (s, expected) in [
            ("cloud_only", InferenceStrategy::CloudOnly),
            ("auto", InferenceStrategy::Auto),
            ("local_first", InferenceStrategy::LocalFirst),
        ] {
            assert_eq!(
                set_ai_strategy_with(&kv, &sealer, &provider, s)
                    .await
                    .unwrap(),
                s
            );
            assert_eq!(provider.strategy(), expected, "reload 后策略变: {s}");
            assert_eq!(
                kv.get(AI_STRATEGY_KV).await.unwrap(),
                Some(s.as_bytes().to_vec())
            );
            let reboot = hydrate_secret_settings(&kv).await.unwrap();
            assert_eq!(
                AISettings::load_from(&reboot, None).strategy,
                expected,
                "跨重启读回: {s}"
            );
        }
        // 非法值=Err 未写（仍是上一次有效值）
        assert_eq!(
            set_ai_strategy_with(&kv, &sealer, &provider, "yolo")
                .await
                .unwrap_err(),
            "策略须为 local_first / cloud_only / auto"
        );
        let view = hydrate_secret_settings(&kv).await.unwrap();
        assert_eq!(
            AISettings::load_from(&view, None).strategy,
            InferenceStrategy::LocalFirst
        );
        assert_eq!(ai_strategy_str(InferenceStrategy::CloudOnly), "cloud_only");
    }

    /// V32-#2: 一次性 HTTP 桩——收到请求即回 `200 OK`;返回请求是否带 Authorization 头。
    fn v32_2_stub_ok() -> (String, std::thread::JoinHandle<bool>) {
        use std::io::{Read, Write};
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/v1", listener.local_addr().unwrap());
        let handle = std::thread::spawn(move || {
            let (mut s, _) = listener.accept().unwrap();
            let mut buf = [0u8; 4096];
            let n = s.read(&mut buf).unwrap_or(0);
            let req = String::from_utf8_lossy(&buf[..n]).to_ascii_lowercase();
            s.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok")
                .unwrap();
            req.contains("authorization:")
        });
        (url, handle)
    }

    /// V32-#2: 「测试连接」——None/空串=当前有效值;key 在场→Bearer 随行,无 key→裸 GET;
    /// 非法前缀=Err 未探测;`model` 预留不消费。
    #[tokio::test]
    async fn v32_2_test_connection_uses_effective_endpoint_and_key() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(LocalDekVault::load_or_create(dir.path()).unwrap());
        let sealer = aurora_security::VaultSecretSealer::new(
            vault,
            Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new()),
        );
        let provider = aurora_ai::OllamaProvider::new("http://127.0.0.1:11434", "llama3");
        // 有 key 环境: 存 key + 端点=桩
        let kv = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        let store = hydrate_secret_settings(&kv).await.unwrap();
        AISettings {
            cloud_api_key: Some("sk-v32-2".into()),
            ..AISettings::default()
        }
        .save_secret_to(&store, SettingsLayer::User, None, &sealer)
        .unwrap();
        persist_secret_settings(&kv, &store).await.unwrap();
        let (url, seen) = v32_2_stub_ok();
        set_ai_cloud_endpoint_with(&kv, &sealer, &provider, Some(url), Some("m".into()))
            .await
            .unwrap();
        // None=当前有效值（打到桩）;key 在场→Bearer 随行
        let r = test_ai_cloud_endpoint_with(&kv, &sealer, None, None)
            .await
            .unwrap();
        assert!(r.ok, "{:?}", r.err);
        assert_eq!(r.status, Some(200));
        assert!(seen.join().unwrap(), "key 在场→Authorization 头随行");
        // 空串同义 + model 预留不消费
        let (url2, seen2) = v32_2_stub_ok();
        set_ai_cloud_endpoint_with(&kv, &sealer, &provider, Some(url2), Some("m".into()))
            .await
            .unwrap();
        let r = test_ai_cloud_endpoint_with(&kv, &sealer, Some(String::new()), Some("x".into()))
            .await
            .unwrap();
        assert!(r.ok, "空串=当前有效值（已切到第二桩）: {:?}", r.err);
        assert!(seen2.join().unwrap(), "key 仍在场→Bearer 随行");
        // 候选非法前缀=Err 原文（未探测）
        assert_eq!(
            test_ai_cloud_endpoint_with(&kv, &sealer, Some("ftp://x".into()), None)
                .await
                .unwrap_err(),
            "端点须以 http(s):// 开头"
        );
        // 无 key 环境: 裸 GET 2xx→ok（无 Authorization 头）
        let kv2 = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        let (url3, seen3) = v32_2_stub_ok();
        let r = test_ai_cloud_endpoint_with(&kv2, &sealer, Some(url3), None)
            .await
            .unwrap();
        assert!(r.ok && r.status == Some(200));
        assert!(!seen3.join().unwrap(), "无 key→裸 GET");
    }

    /// V33-#4: 跨 reload 保留——`reload_ai_cloud_with` 换 fallback/策略后历史元数据仍在。
    #[tokio::test]
    async fn v33_4_last_meta_survives_reload() {
        use aurora_core::traits::ai_provider::AIProvider as _;
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(LocalDekVault::load_or_create(dir.path()).unwrap());
        let sealer = aurora_security::VaultSecretSealer::new(
            vault,
            Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new()),
        );
        let kv = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        let cloud = aurora_ai::OpenAiCompatProvider::new("http://127.0.0.1:1", "k", "m");
        let provider = aurora_ai::OllamaProvider::new_with_fallback(
            "http://127.0.0.1:11434",
            "llama3",
            Some(Arc::new(cloud) as Arc<dyn aurora_core::traits::ai_provider::AIProvider>),
        );
        assert!(provider.last_meta().is_none(), "尚无调用");
        // 仅云端→转兜底（不可达端口）→失败也记（provider=cloud,ok:false）
        provider.set_strategy(aurora_core::l3_domain::ai_system::InferenceStrategy::CloudOnly);
        assert!(provider
            .complete(
                "x",
                &aurora_core::traits::ai_provider::CompletionOptions {
                    max_tokens: None,
                    temperature: None,
                    top_p: None,
                    stop: None,
                }
            )
            .await
            .is_err());
        let before = provider.last_meta().unwrap();
        assert_eq!((before.provider, before.ok), ("cloud", false));
        // 热重建: KV 无 key→兜底摘除+策略回缺省;**历史元数据不清**
        assert!(!reload_ai_cloud_with(&kv, &sealer, &provider).await.unwrap());
        assert!(!provider.fallback_active());
        assert_eq!(
            provider.strategy(),
            aurora_core::l3_domain::ai_system::InferenceStrategy::LocalFirst
        );
        assert_eq!(provider.last_meta(), Some(before), "跨 reload 保留");
    }

    /// V29-#1 段二: AI secret 设置 KV 持久视图往返（跨「重启」hydrate 读回）+
    /// 清空=空串持久+零明文不变量（KV 值内无 key 明文子串）。
    #[tokio::test]
    async fn v29_1_secret_settings_kv_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let vault = Arc::new(LocalDekVault::load_or_create(dir.path()).unwrap());
        let sealer = aurora_security::VaultSecretSealer::new(
            vault,
            Arc::new(aurora_security::crypto_provider_impl::SecurityCryptoProvider::new()),
        );
        let kv = aurora_core::l1_infrastructure::storage_engine::MemoryKVStore::default();
        // 1) 未设置
        let empty = hydrate_secret_settings(&kv).await.unwrap();
        assert!(AISettings::load_secret_from(&empty, None, &sealer)
            .cloud_api_key
            .is_none());
        // 2) 存 key → persist → 新视图（跨重启）hydrate 读回
        AISettings {
            cloud_api_key: Some("sk-v29-rt".into()),
            ..AISettings::default()
        }
        .save_secret_to(&empty, SettingsLayer::User, None, &sealer)
        .unwrap();
        persist_secret_settings(&kv, &empty).await.unwrap();
        let reboot = hydrate_secret_settings(&kv).await.unwrap();
        assert_eq!(
            AISettings::load_secret_from(&reboot, None, &sealer)
                .cloud_api_key
                .as_deref(),
            Some("sk-v29-rt"),
            "跨重启读回"
        );
        // 零明文不变量: KV 值=密封密文,无 key 明文子串
        let sealed = String::from_utf8(kv.get(AI_KEY_SEALED_KV).await.unwrap().unwrap()).unwrap();
        assert!(!sealed.is_empty() && !sealed.contains("sk-v29-rt"));
        assert_eq!(
            kv.get(AI_KEY_SEAL_ALG_KV).await.unwrap().unwrap(),
            b"dek-v1"
        );
        // 3) 清空 → 空串持久 → hydrate=未设置
        AISettings::default()
            .save_secret_to(&reboot, SettingsLayer::User, None, &sealer)
            .unwrap();
        persist_secret_settings(&kv, &reboot).await.unwrap();
        assert_eq!(kv.get(AI_KEY_SEALED_KV).await.unwrap().unwrap(), b"");
        let cleared = hydrate_secret_settings(&kv).await.unwrap();
        assert!(AISettings::load_secret_from(&cleared, None, &sealer)
            .cloud_api_key
            .is_none());
        // 4) 非 UTF-8 密文视图 → Err（fail-visible 非静默）
        kv.set(AI_KEY_SEALED_KV, &[0xFF, 0xFE]).await.unwrap();
        assert!(hydrate_secret_settings(&kv).await.is_err());
        // CI 红回归测: 阻塞壳（启动形）在 async 上下文内调用零 panic——线程形实证
        // （首版 sync 壳内 block_on=「Cannot start a runtime from within a runtime」）。
        kv.set(AI_KEY_SEALED_KV, b"").await.unwrap();
        let via_blocking = hydrate_secret_settings_blocking(&kv).unwrap();
        assert!(AISettings::load_secret_from(&via_blocking, None, &sealer)
            .cloud_api_key
            .is_none());
        persist_secret_settings_blocking(&kv, &via_blocking).unwrap();
        // BootedApp 三接点 async 形真走（settings_store→sealer→persist）
        let booted = bootstrap(
            dir.path(),
            Arc::new(aurora_sync::sync_gate::AlwaysUnmetered),
        )
        .unwrap();
        let store = booted.settings_store().await.unwrap();
        assert!(matches!(
            booted.secret_sealer().seal_alg(),
            "dek-v1" | "keychain-v1"
        ));
        booted.persist_secret_settings(&store).await.unwrap();
    }

    /// V30-#1: 设 key（端点未设→缺省）→未 reload 仍旧态→reload 同会话激活;改端点
    /// 持久读回+重建;跨重启启动装配即激活（一元门+端点持久）;清 key→reload 撤除。
    #[tokio::test]
    async fn v30_1_cloud_activation_hot_and_across_restart() {
        let dir = tempfile::tempdir().unwrap();
        let gate = || Arc::new(aurora_sync::sync_gate::AlwaysUnmetered);
        let booted = bootstrap(dir.path(), gate()).unwrap();
        assert!(!booted.cloud_active(), "无 key 不建云 provider");
        // 存 key（base/model 未设）
        let store = booted.settings_store().await.unwrap();
        AISettings {
            cloud_api_key: Some("sk-v30".into()),
            ..AISettings::default()
        }
        .save_secret_to(
            &store,
            SettingsLayer::User,
            None,
            booted.secret_sealer().as_ref(),
        )
        .unwrap();
        booted.persist_secret_settings(&store).await.unwrap();
        assert!(
            !booted.cloud_active(),
            "set 后未 reload——旧 provider 在位（重启生效的旧形态）"
        );
        assert!(
            booted.reload_ai_cloud().await.unwrap(),
            "reload→同会话激活（一元门: key 即开,缺省端点）"
        );
        // 改端点: base/model 写视图 → persist → reload（重建形）
        let store = booted.settings_store().await.unwrap();
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_base_url",
            serde_json::json!("https://api.deepseek.com/v1"),
        );
        store.set(
            SettingsLayer::User,
            None,
            "ai.cloud_model",
            serde_json::json!("deepseek-chat"),
        );
        booted.persist_secret_settings(&store).await.unwrap();
        assert!(
            booted.reload_ai_cloud().await.unwrap(),
            "端点改后重建仍激活"
        );
        // 跨重启: 同数据目录重 boot——启动装配即激活（端点持久读回）
        let reboot = bootstrap(dir.path(), gate()).unwrap();
        assert!(reboot.cloud_active(), "启动装配: 持久 key → provider 建");
        let st = reboot.settings_store().await.unwrap();
        assert_eq!(
            st.get_effective(None, "ai.cloud_base_url"),
            Some(serde_json::json!("https://api.deepseek.com/v1")),
            "端点持久读回"
        );
        assert_eq!(
            st.get_effective(None, "ai.cloud_model"),
            Some(serde_json::json!("deepseek-chat"))
        );
        // 清 key → reload → 撤除
        AISettings::default()
            .save_secret_to(
                &st,
                SettingsLayer::User,
                None,
                reboot.secret_sealer().as_ref(),
            )
            .unwrap();
        reboot.persist_secret_settings(&st).await.unwrap();
        assert!(
            !reboot.reload_ai_cloud().await.unwrap(),
            "清 key→reload 撤除（同会话）"
        );
        let again = bootstrap(dir.path(), gate()).unwrap();
        assert!(!again.cloud_active(), "清后重启不建");
    }
}
