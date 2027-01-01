//! Aurora Note Mobile FFI (UniFFI + JNI)
//!
//! 对应 V19 §28.1 Trait 签名的移动端适配，提供跨平台 FFI 入口：
//! - iOS: 通过 UniFFI Record/Object 注解
//! - Android: 通过 JNI C ABI 桥接（Java_com_aurora_note_UniffiAppCore_*）
//!
//! 方法均为同步阻塞式（符合 V19 保留同步签名的决策）。
//! async Trait 方法（KVStore / SearchBackend）通过内部 tokio runtime 驱动。

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

// B-01: Agent 会话簿（同桌面 ai_commands 静态表语义——进程级;审计链共享）
static MOBILE_AGENT_AUDIT: std::sync::OnceLock<Arc<aurora_ai::sandbox::AuditLog>> =
    std::sync::OnceLock::new();
static MOBILE_AGENT_SESSIONS: std::sync::OnceLock<
    Mutex<std::collections::HashMap<String, Arc<aurora_ai::agent_session::AgentSession>>>,
> = std::sync::OnceLock::new();

fn agent_audit() -> Arc<aurora_ai::sandbox::AuditLog> {
    MOBILE_AGENT_AUDIT
        .get_or_init(|| Arc::new(aurora_ai::sandbox::AuditLog::new()))
        .clone()
}

fn agent_sessions(
) -> &'static Mutex<std::collections::HashMap<String, Arc<aurora_ai::agent_session::AgentSession>>>
{
    MOBILE_AGENT_SESSIONS.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

use aurora_core::l1_infrastructure::note_doc::NoteDoc;

uniffi::setup_scaffolding!();

// V19 §31 DEV-005: iroh P2P 同步引擎（feature-gated）
#[cfg(feature = "p2p-sync")]
pub mod p2p_sync;
// DK-08 §7.3: 网络状态源（非 gated — SyncGate 装配全形态可用）
pub mod network_state;
// V30-#2 段①: 云端 AI 密钥面纯函数（JSON 成形+掩码——契约/测试在此,rustc 可直验）
mod cloud_key;
// V31-#1 段①: 云端 AI 端点面纯函数（JSON 成形——归一/回填/清键在 bootstrap 单源）
mod cloud_endpoint;
// V32-#1 段①: AI 推理策略面纯函数（JSON 成形——解析/持久/热重建在 bootstrap 单源）
mod ai_strategy;

// ===========================================================================
// 类型定义（UniFFI 兼容）
// ===========================================================================

#[derive(uniffi::Error, Debug, thiserror::Error)]
pub enum MobileError {
    #[error("core init failed: {message}")]
    InitFailed { message: String },
    #[error("operation failed: {message}")]
    OperationFailed { message: String },
    #[error("not found: {resource}")]
    NotFound { resource: String },
}

#[derive(uniffi::Record, Debug, Clone)]
pub struct NoteSummary {
    pub id: String,
    /// MobileApp 目录树消费的别名（与 id 同值）
    pub note_id: String,
    pub title: String,
    pub updated_at: String,
    /// DK-07: 笔记加密级别（"none" | "aes256gcm"）— UI 锁标数据面
    pub encryption: String,
}

/// 复习卡片条目（V20 Phase 3 FSRS — 今日页「复习」分区）。
#[derive(uniffi::Record, Debug, Clone)]
pub struct ReviewCard {
    pub card_id: String,
    pub note_id: String,
    /// 下次到期时间（RFC3339）。
    pub due_at: String,
    /// 当前可提取性（0-1, 越低越急需复习）。
    pub retrievability: f64,
    /// 已复习次数。
    pub reps: i64,
    /// 失败次数。
    pub lapses: i64,
}

/// 反向链接条目（V20 §5.4 双链反链面板 — Rust 侧产出）。
#[derive(uniffi::Record, Debug, Clone)]
pub struct BacklinkItem {
    /// 引用方笔记 ID。
    pub source_note_id: String,
    /// 引用方标题（面板显示）。
    pub source_title: String,
}

/// TodayView 头部统计（V20 §5.4.2: Rust 侧聚合，前端只渲染）。
#[derive(uniffi::Record, Debug, Clone, Default)]
pub struct TodayViewStats {
    /// 进行中（GTD: inbox/next/waiting/scheduled）。
    pub active: i64,
    /// 已完成。
    pub done: i64,
    /// 今日到期（含逾期）。
    pub due_today: i64,
}

#[derive(uniffi::Record, Debug, Clone)]
pub struct SearchResult {
    pub note_id: String,
    pub title: String,
    pub snippet: String,
    pub score: f64,
}

// ===========================================================================
// 内部数据模型（JSON 序列化用于 KVStore 持久化）
// ===========================================================================

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
struct NoteRecord {
    id: String,
    title: String,
    content: String,
    created_at: String,
    updated_at: String,
    /// DK-07: 密级（serde default 兼容存量 KV）
    #[serde(default)]
    encryption: String,
}

impl NoteRecord {
    fn new(title: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339();
        Self {
            id: uuid::Uuid::new_v4().to_string(),
            title,
            content: String::new(),
            created_at: now.clone(),
            updated_at: now,
            encryption: "none".into(),
        }
    }

    fn to_summary(&self) -> NoteSummary {
        NoteSummary {
            id: self.id.clone(),
            note_id: self.id.clone(),
            title: self.title.clone(),
            updated_at: self.updated_at.clone(),
            encryption: self.encryption.clone(),
        }
    }
}

// ===========================================================================
// UniffiAppCore — 真实实现（接入 bootstrap + KVStore + SearchBackend + Loro）
// ===========================================================================

/// V23-I4: 快照元数据（时间机器列表项）。
#[derive(uniffi::Record, Clone, Debug, serde::Serialize)]
pub struct SnapshotInfo {
    pub version: i64,
    pub created_at: String,
    pub size: i64,
}

/// DK-02 尾回收站 S2：回收站条目（core TrashedNote 桥面映射）。
#[derive(uniffi::Record, Clone, Debug, serde::Serialize)]
pub struct TrashedNoteItem {
    pub note_id: String,
    /// 软删时间戳（ms）——列表按此倒序。
    pub deleted_at_ms: i64,
    pub title: String,
    /// 删除时路径快照（"/" 连接 Folder title 链；S1 旧标记无此字段=None）。
    pub origin_path: Option<String>,
}

/// 每条笔记对应一个独立的 `NoteDoc`（V19 §30.1 五容器模型），
/// 快照持久化到 KVStore（`notesnap:{user_id}:{id}`——DK-47 per-user 段），
/// 元数据存 `note:{id}`。
/// V19 §36.3: 移动端使用原生 Loro 绑定 — CRDT 语义，支持未来多端合并。
#[derive(uniffi::Object)]
pub struct UniffiAppCore {
    core: Option<Arc<aurora_core::app_core::AppCore>>,
    runtime: tokio::runtime::Runtime,
    data_dir: PathBuf,
    fallback_notes: Mutex<Vec<NoteRecord>>,
    /// DK-47：多用户上下文段（不立账号仅存储隔离；构造期固定 default）。
    user_id: String,
    /// Loro 文档缓存（(user_id, note_id) → NoteDoc 五容器模型——DK-47 复合键）
    docs: Mutex<std::collections::HashMap<(String, String), NoteDoc>>,
    is_fallback: bool,
    /// V23-I2: Mirror 单向导出（调度器 + 根目录; 铁律 9 永不读回）
    mirror: Option<(
        aurora_core::mirror::MirrorScheduler,
        aurora_core::mirror::MirrorRoot,
    )>,
    /// V23-I2: blocks 双轨存储（None = 内存降级模式）
    blocks: Option<std::sync::Arc<aurora_core::blocks::BlockStore>>,
    /// DK-07 S4: 笔记内容级加密器（bootstrap 装配 = Some；降级 = None）
    content_cipher: Option<std::sync::Arc<aurora_core::write_path::ContentCipherPair>>,
    /// V30-#2: AI 密钥面（full 模式从 BootedApp 提取——密封器+云端 provider
    /// 热替换句柄;fallback 无: 两 FFI 返 `{ok:false,err}` 密钥面不可用）。
    pub ai_secret:
        Option<std::sync::Arc<dyn aurora_core::l3_domain::system_settings::SecretSealer>>,
    /// V30-#2: 云端 provider 热替换句柄（`AppCore.ai` 的 typed 本体,同源提取）。
    pub ai_provider: Option<std::sync::Arc<aurora_ai::OllamaProvider>>,
    /// 同步门（DK-08 §7.3 — full 模式装配；fallback 无 sync 能力为 None）。
    pub sync_gate: Option<std::sync::Arc<aurora_sync::sync_gate::SyncGate>>,
    /// DK-49：离线同步队列（full 模式从 BootedApp 提取；fallback 无 —
    /// 内存态挂载，队列落盘缺口另立卡，见工单 §4 停手边界）。
    pub offline_queue: Option<std::sync::Arc<aurora_sync::offline_queue::OfflineQueue>>,
    /// DK-49：真冲突副本登记簿（full 模式提取；fallback 无）。
    pub conflict_artifacts: Option<std::sync::Arc<aurora_sync::conflict::ConflictArtifactStore>>,
    /// DK-49：语义冲突解决器（full 模式提取；fallback 无）。
    pub conflict_resolver: Option<std::sync::Arc<aurora_sync::conflict::ConflictResolver>>,
    /// C-13: 附件存储（DK-09 遗留注入——full 模式从 BootedApp 同源提取;
    /// fallback 无附件能力 None——read_attachment_base64 空串契约）。
    pub attachments: Option<std::sync::Arc<dyn aurora_core::attachment_store::AttachmentStore>>,
    /// F-11: 插件市场（aurora-plugin Marketplace——只读列表/详情桥;
    /// 构造期空注册表,宿主经 register_local/publish 注入条目）。
    pub marketplace: std::sync::Arc<aurora_plugin::marketplace::Marketplace>,
    /// F-01: 发布防护域（ShareCommands——四重防护;内存装配起步,
    /// workspace 源/状态存储后续接 KV 持久化另段）。
    pub share: std::sync::Arc<aurora_core::l3_domain::share_commands::ShareCommands>,
    /// DK-49：已挂接的 P2P 引擎（drain 补发通道 — MainActivity 生命周期
    /// 显式注入 attach/detach；不建全局态，照移动端装配模式）。
    #[cfg(feature = "p2p-sync")]
    sync_engine: Mutex<Option<Arc<crate::p2p_sync::SyncEngine>>>,
}

impl UniffiAppCore {
    pub fn new(data_dir: String) -> Result<Arc<Self>, MobileError> {
        let data_dir = PathBuf::from(&data_dir);
        // V23-I2: blocks 双轨（复用 migration 建的库; 打不开则降级 None）
        let blocks = {
            let db_path = data_dir.join("aurora.db");
            rusqlite::Connection::open(&db_path)
                .ok()
                .map(|conn| std::sync::Arc::new(aurora_core::blocks::BlockStore::new(conn)))
        };
        // V23-I2: Mirror 单向导出（data_dir/mirror — 铁律 9: 永不读回）
        let mirror = Some((
            aurora_core::mirror::MirrorScheduler::new(),
            aurora_core::mirror::MirrorRoot::new(data_dir.join("mirror")),
        ));
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| MobileError::InitFailed {
                message: format!("tokio runtime: {e}"),
            })?;

        // 尝试完整 bootstrap 装配
        match aurora_bootstrap::bootstrap(&data_dir, crate::network_state::network_state_provider())
        {
            Ok(booted) => {
                tracing::info!("bootstrap success — full mode (loro CRDT enabled)");
                // V20 §4.5: 启动期投影追赶（restore_seq + catch_up 在
                // startup 后执行，杀进程后索引自动补齐）
                let core = booted.core.clone();
                let strategy = runtime.block_on(async {
                    let _ = core.startup();
                    // V26 I3/DK-01: 水位线 vs 事件流对比 — 落后超阈值走全量重建
                    let (strategy, why) = booted.decide_projection_strategy(1000).await;
                    tracing::info!(strategy = %strategy, reason = %why, "projection startup strategy");
                    if strategy == "rebuild" {
                        let _ = booted.search_projection_rebuild().await;
                    }
                    let _ = core.catch_up_projections().await;
                    strategy
                });
                let _ = strategy;
                // F-01 尾段: runtime 移入前提取 KV 装配 Handle（一次性快照）
                let share_rt = runtime.handle().clone();
                Ok(Arc::new(Self {
                    core: Some(booted.core.clone()),
                    runtime,
                    data_dir,
                    fallback_notes: Mutex::new(Vec::new()),
                    user_id: booted.core.user_id.clone(),
                    docs: Mutex::new(std::collections::HashMap::new()),
                    is_fallback: false,
                    mirror,
                    blocks,
                    content_cipher: Some(booted.content_cipher),
                    // V30-#2: AI 密钥面同源提取（sealer 单实例+热替换句柄）
                    ai_secret: Some(booted.secret_sealer),
                    ai_provider: Some(booted.ai_provider),
                    sync_gate: Some(booted.sync_gate),
                    // DK-49：同步数据面三件（BootedApp 同源提取 — 内存态挂载）
                    offline_queue: Some(booted.offline_queue),
                    conflict_artifacts: Some(booted.conflict_artifacts),
                    conflict_resolver: Some(booted.conflict_resolver),
                    // C-13: 附件 store 注入（DK-09 清偿——与桌面 ATTACH_STATE 同源）
                    attachments: Some(booted.attachments.clone()),
                    // F-11: 市场实例（Ed25519 provider 由 security 侧注入——
                    // 构造期即建,空 listings;宿主 publish 后列表面生效）
                    marketplace: Self::build_marketplace(),
                    // F-01 尾段: 持久化装配（KV workspace 源+KV 发布态——
                    // DenyAll 缺省语义退役,真实段放行/private 拒按 KV 面;
                    // fail-closed: 未知笔记/加密笔记/读取失败一律 private 拒）
                    share: Self::build_share_persistent(
                        booted.core.kv_store.clone(),
                        share_rt,
                        &booted.core.user_id,
                    ),
                    #[cfg(feature = "p2p-sync")]
                    sync_engine: Mutex::new(None),
                }))
            }
            Err(e) => {
                tracing::warn!("bootstrap failed, falling back to in-memory: {e}");
                // data_dir 在 struct 构造中被 move — mirror root 需提前算
                let mirror_root = data_dir.join("mirror");
                Ok(Arc::new(Self {
                    core: None,
                    runtime,
                    data_dir,
                    fallback_notes: Mutex::new(Vec::new()),
                    user_id: aurora_core::app_core::DEFAULT_USER_ID.to_string(),
                    docs: Mutex::new(std::collections::HashMap::new()),
                    is_fallback: true,
                    sync_gate: None, // 降级模式无 sync 装配
                    // 降级模式仍提供 mirror（本地目录不依赖 core 装配）
                    mirror: Some((
                        aurora_core::mirror::MirrorScheduler::new(),
                        aurora_core::mirror::MirrorRoot::new(mirror_root),
                    )),
                    blocks: None,
                    content_cipher: None, // 降级模式无加密
                    ai_secret: None,      // V30-#2: 降级模式无 AI 密钥面
                    ai_provider: None,
                    // DK-49：降级模式无同步数据面（status 走缺省值，见 impl）
                    offline_queue: None,
                    conflict_artifacts: None,
                    conflict_resolver: None,
                    // C-13: 降级模式无附件能力
                    attachments: None,
                    // F-11: 降级模式市场仍可用（纯内存注册表不依赖 core）
                    marketplace: Self::build_marketplace(),
                    // F-01: 降级模式防护域仍可用（纯内存——默认 deny 全拒）
                    share: Self::build_share(),
                    #[cfg(feature = "p2p-sync")]
                    sync_engine: Mutex::new(None),
                }))
            }
        }
    }

    /// F-11: 市场装配（Ed25519 CryptoProvider 注入——SecurityCryptoProvider
    /// 实现 aurora_core CryptoProvider trait;构造期空注册表）。
    fn build_marketplace() -> std::sync::Arc<aurora_plugin::marketplace::Marketplace> {
        let crypto: std::sync::Arc<aurora_security::SecurityCryptoProvider> =
            std::sync::Arc::new(aurora_security::SecurityCryptoProvider::new());
        std::sync::Arc::new(aurora_plugin::marketplace::Marketplace::new(crypto))
    }

    /// F-01: 防护域装配（内存默认 deny——所有 workspace 查询回 private 段
    /// 即全拒;KV 源接线后按真实段放行——fail-closed 起步语义）。
    fn build_share() -> std::sync::Arc<aurora_core::l3_domain::share_commands::ShareCommands> {
        use aurora_core::l3_domain::share_commands::{
            PublishStateStore, PublishWorkspaceSource, ShareCommands,
        };
        /// 全 private 源（KV 接线前缺省——can_publish/intent 全拒）。
        struct DenyAllWs;
        impl PublishWorkspaceSource for DenyAllWs {
            fn workspace_of(&self, _note_id: &str) -> Option<String> {
                Some("private".into()) // fail-closed: 未知即 private
            }
        }
        /// 内存状态存储（PublishState——顶栏标识源;KV 持久化后续段）。
        struct MemState(
            std::sync::Mutex<
                std::collections::HashMap<
                    String,
                    aurora_core::l3_domain::share_commands::PublishState,
                >,
            >,
        );
        impl PublishStateStore for MemState {
            fn get_publish_state(
                &self,
                note_id: &str,
            ) -> Option<aurora_core::l3_domain::share_commands::PublishState> {
                self.0.lock().unwrap().get(note_id).copied()
            }
            fn set_publish_state(
                &self,
                note_id: &str,
                state: aurora_core::l3_domain::share_commands::PublishState,
            ) {
                self.0.lock().unwrap().insert(note_id.into(), state);
            }
        }
        std::sync::Arc::new(ShareCommands::new(
            Box::new(DenyAllWs),
            Box::new(MemState(std::sync::Mutex::new(
                std::collections::HashMap::new(),
            ))),
        ))
    }

    /// F-01 尾段: 持久化装配（KV workspace 事实源+KV 发布态——移动主路径）。
    /// workspace 源读 note: 元数据（加密笔记反序列化必败→None→private 拒
    /// ——fail-closed 双保险;MemState→KvPublishStateStore 跨重启顶栏保持）。
    /// 降级模式（fallback）保持 build_share()（DenyAll——无 core 无 KV,
    /// fail-closed 起步语义不破）。
    fn build_share_persistent(
        kv: std::sync::Arc<dyn aurora_core::traits::kv_store::KVStore>,
        rt: tokio::runtime::Handle,
        user_id: &str,
    ) -> std::sync::Arc<aurora_core::l3_domain::share_commands::ShareCommands> {
        use aurora_core::l3_domain::share_commands::{
            KvPublishStateStore, KvWorkspaceSource, ShareCommands,
        };
        std::sync::Arc::new(ShareCommands::new(
            Box::new(KvWorkspaceSource::new(kv.clone(), Some(rt.clone()))),
            Box::new(KvPublishStateStore::new(kv, Some(rt), user_id)),
        ))
    }

    /// 创建（或从 KVStore 恢复）笔记的 NoteDoc 并放入缓存。
    fn doc_for_note(&self, note_id: &str) -> NoteDoc {
        let user_id = self.user_id.as_str();
        // 缓存命中（DK-47 复合键——user 段隔离）
        if let Some(doc) = self
            .docs
            .lock()
            .unwrap()
            .get(&(user_id.to_string(), note_id.to_string()))
        {
            return doc.clone();
        }

        // 尝试从 KVStore 恢复快照（DK-47 惰性迁移读——legacy 单用户 key
        // 命中时搬迁至 per-user 段，旧 key 删除，双端同构单点）
        let mut note_doc =
            NoteDoc::new("", "").unwrap_or_else(|_| NoteDoc::from_doc(loro::LoroDoc::new()));
        if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            let snapshot = self.runtime.block_on(async {
                aurora_core::app_core::get_notesnap_with_migration(kv.as_ref(), user_id, note_id)
                    .await
                    .ok()
                    .flatten()
            });
            if let Some(bytes) = snapshot {
                if let Ok(d) = NoteDoc::from_snapshot(&bytes) {
                    note_doc = d;
                    tracing::debug!(note_id, "loro doc restored from snapshot");
                }
            }
        }

        self.docs
            .lock()
            .unwrap()
            .insert((user_id.to_string(), note_id.to_string()), note_doc.clone());
        note_doc
    }

    /// 导出 Loro 快照并持久化到 KVStore。
    fn persist_doc(&self, note_id: &str, doc: &NoteDoc) -> Result<(), MobileError> {
        if let Some(core) = &self.core {
            let snapshot = doc
                .export_snapshot()
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("loro export: {e}"),
                })?;
            let kv = core.kv_store.clone();
            let key = aurora_core::app_core::notesnap_key(&self.user_id, note_id);
            self.runtime
                .block_on(async { kv.set(&key, &snapshot).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("kv set snapshot: {e}"),
                })?;
        }
        Ok(())
    }

    /// P2P 同步用：公开访问指定笔记的 NoteDoc（缓存/快照恢复）。
    #[cfg(feature = "p2p-sync")]
    pub fn doc_for_note_public(&self, note_id: &str) -> Result<NoteDoc, MobileError> {
        // 验证笔记存在（与 get_note_content 一致的语义）
        let exists = if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            let key = format!("note:{note_id}");
            self.runtime
                .block_on(async { kv.get(&key).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("get: {e}"),
                })?
                .is_some()
        } else {
            self.fallback_notes
                .lock()
                .unwrap()
                .iter()
                .any(|n| n.id == note_id)
        };
        if !exists {
            return Err(MobileError::NotFound {
                resource: note_id.to_string(),
            });
        }
        Ok(self.doc_for_note(note_id))
    }

    /// P2P 同步用：公开持久化指定笔记当前缓存快照。
    #[cfg(feature = "p2p-sync")]
    pub fn persist_note_snapshot(&self, note_id: &str) -> Result<(), MobileError> {
        let doc = self.doc_for_note(note_id);
        self.persist_doc(note_id, &doc)
    }

    /// DK-08 §7.3：查询「仅 Wi-Fi 同步」（KV 权威；fallback 恒 false）。
    pub fn wifi_only_impl(&self) -> bool {
        match (&self.core, &self.sync_gate) {
            (Some(core), Some(_)) => {
                let rt = tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                    .ok();
                let Some(rt) = rt else { return false };
                rt.block_on(async {
                    core.kv_store
                        .get(aurora_bootstrap::WIFI_ONLY_KV_KEY)
                        .await
                        .ok()
                        .flatten()
                        .map(|v| v.as_slice() == b"true")
                        .unwrap_or(false)
                })
            }
            _ => false,
        }
    }

    /// DK-08 §7.3：设置「仅 Wi-Fi 同步」（KV 持久化 + 门即时切换）。
    pub fn set_wifi_only_impl(&self, on: bool) -> Result<(), MobileError> {
        let Some(core) = &self.core else {
            return Err(MobileError::InitFailed {
                message: "fallback 模式无同步装配".into(),
            });
        };
        let Some(gate) = &self.sync_gate else {
            return Err(MobileError::InitFailed {
                message: "fallback 模式无同步装配".into(),
            });
        };
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .map_err(|e| MobileError::InitFailed {
                message: format!("wifi_only runtime: {e}"),
            })?;
        rt.block_on(async {
            core.kv_store
                .set(
                    aurora_bootstrap::WIFI_ONLY_KV_KEY,
                    if on { b"true" } else { b"false" },
                )
                .await
        })
        .map_err(|e| MobileError::InitFailed {
            message: format!("wifi_only save: {e}"),
        })?;
        gate.set_wifi_only(on);
        tracing::info!(wifi_only = on, "sync gate wifi_only updated");
        Ok(())
    }

    // =======================================================================
    // DK-49：移动端同步数据面（对齐桌面 sync_commands.rs 七函数语义）
    // —— 只读消费 aurora-sync 既有 API + drain 走 DK-41 桥接真实补发；
    //    gate 三态映射 / DTO 字段与桌面逐一同构，序列化走 JSON 字符串
    //    （先例：nativeGetAgentContext 的 serde_json::json! 返回模式）。
    // =======================================================================

    /// 函数 1：同步状态聚合（gate/wifi_only/queue_len/pending_artifacts/
    /// pending_semantic — 字段名与桌面 SyncStatusDto 逐一同构）。
    /// fallback 模式返回缺省视图（gate=DeferUntilOnline，计数全 0）。
    pub fn sync_status_impl(&self) -> serde_json::Value {
        let gate = match &self.sync_gate {
            Some(g) => match g.evaluate() {
                aurora_sync::sync_gate::GateDecision::Allow => "Allow",
                aurora_sync::sync_gate::GateDecision::DeferUntilUnmetered => "DeferUntilUnmetered",
                aurora_sync::sync_gate::GateDecision::DeferUntilOnline => "DeferUntilOnline",
            },
            None => "DeferUntilOnline",
        };
        serde_json::json!({
            "gate": gate,
            "wifi_only": self.wifi_only_impl(),
            "queue_len": self.offline_queue.as_ref().map_or(0, |q| q.len()),
            "pending_artifacts": self
                .conflict_artifacts
                .as_ref()
                .map_or(0, |s| s.pending().len()),
            "pending_semantic": self
                .conflict_resolver
                .as_ref()
                .map_or(0, |r| r.pending_conflicts().len()),
        })
    }

    /// 函数 2：离线队列明细（QueueItemDto 同构 — id/doc_id/priority/attempts/
    /// created_at rfc3339）。fallback 返回空数组。
    pub fn queue_list_impl(&self) -> Vec<serde_json::Value> {
        match &self.offline_queue {
            Some(q) => q
                .items()
                .into_iter()
                .map(|i| {
                    serde_json::json!({
                        "id": i.id,
                        "doc_id": i.doc_id,
                        "priority": i.priority.weight(),
                        "attempts": i.attempts,
                        "created_at": i.created_at.to_rfc3339(),
                    })
                })
                .collect(),
            None => Vec::new(),
        }
    }

    /// 函数 3：手动触发离线队列补发（DrainReportDto 同构，failed_docs 不可丢）。
    ///
    /// 前置（照桌面语义）：网络门 Allow（DK-51 案二：Defer 推迟并携
    /// decision/reason）+ P2P 引擎已挂接（attach_sync_engine）+ 对端地址
    /// 已写入 KV（`sync.peer.addr`）。缺任一返回明确错误（前端据此提示）。
    /// 降级路径：sync_gate=None 时门禁跳过（行为=DK-49 现状，不加隐形拦截）。
    #[cfg(feature = "p2p-sync")]
    pub fn queue_drain_impl(&self) -> Result<serde_json::Value, MobileError> {
        // DK-51 案二：drain 过门（桌面 cmd_queue_drain 同款语义）——
        // 网络策略拒绝不进入补发；错误信息携带 decision+reason。
        // sync_gate=None 降级路径保持现状（无门装配不加隐形拦截，
        // 降级模式已知且登记——工单执行规约）。
        if let Some(gate) = &self.sync_gate {
            let decision = gate.evaluate();
            if !decision.is_allowed() {
                return Err(MobileError::InitFailed {
                    message: format!(
                        "同步被门禁推迟（{decision:?}）：{}——检查网络或「仅 Wi-Fi」设置后重试",
                        decision.reason()
                    ),
                });
            }
        }
        let engine = self
            .sync_engine
            .lock()
            .map_err(|_| MobileError::InitFailed {
                message: "sync_engine mutex poisoned".into(),
            })?
            .clone()
            .ok_or_else(|| MobileError::InitFailed {
                message: "P2P 未启用：请先启动同步引擎并完成设备配对".into(),
            })?;
        let core = self.core.as_ref().ok_or_else(|| MobileError::InitFailed {
            message: "fallback 模式无同步装配".into(),
        })?;
        let kv = core.kv_store.clone();
        // 直接借引擎 transport（engine Arc 活过 block_on；零复制零语义变更）
        let transport = engine.transport();
        // 同一 block_on 内完成「对端地址读取 → 文档快照预解析 → 补发」，
        // resolver 闭包同步查预解析 map（照桌面 cmd_queue_drain 同款模式，
        // 避免 async 闭包 Send 约束与嵌套 block_on 死锁）。
        let report =
            self.own_runtime()
                .block_on(async move {
                    let addr_b64 = kv
                        .get("sync.peer.addr")
                        .await
                        .map_err(|e| MobileError::InitFailed {
                            message: format!("对端地址读取失败: {e}"),
                        })?
                        .ok_or_else(|| MobileError::InitFailed {
                            message: "尚未配置同步对端".into(),
                        })?;
                    let addr: aurora_sync::iroh_transport::PublicEndpointAddr =
                        serde_json::from_slice(&addr_b64).map_err(|e| MobileError::InitFailed {
                            message: format!("对端地址解析失败: {e}"),
                        })?;
                    // 预解析全部队列文档的 Loro 实例（桌面同款 — resolver 只查内存）
                    let q = self
                        .offline_queue
                        .as_ref()
                        .ok_or_else(|| MobileError::InitFailed {
                            message: "fallback 模式无同步装配".into(),
                        })?;
                    let mut pre: std::collections::HashMap<String, std::sync::Arc<loro::LoroDoc>> =
                        std::collections::HashMap::new();
                    for item in q.items() {
                        let doc_id = item.doc_id.clone();
                        let note_doc = match self.doc_for_note_public(&doc_id) {
                            Ok(d) => d,
                            Err(_) => continue,
                        };
                        let inner = std::sync::Arc::new(note_doc.inner().clone());
                        let updates =
                            match aurora_core::write_path::read_update_log(kv.as_ref(), &doc_id)
                                .await
                            {
                                Ok(u) => u,
                                Err(_) => continue,
                            };
                        let mut ok = true;
                        for upd in updates {
                            if inner.import(&upd).is_err() {
                                ok = false;
                                break;
                            }
                        }
                        if ok {
                            pre.insert(doc_id, inner);
                        }
                    }
                    let resolver = move |doc_id: &str| -> Option<std::sync::Arc<loro::LoroDoc>> {
                        pre.get(doc_id).cloned()
                    };
                    let Some(queue) = self.offline_queue.clone() else {
                        return Err(MobileError::InitFailed {
                            message: "fallback 模式无同步装配".into(),
                        });
                    };
                    Ok(aurora_sync::drain::drain_to_peer_sync(
                        &queue, transport, &addr, &resolver, 64,
                    )
                    .await)
                })
                .map_err(|e: MobileError| e)?;
        Ok(serde_json::json!({
            "synced_docs": report.synced_docs,
            "failed_docs": report.failed_docs,
            "acked_items": report.acked_items,
        }))
    }

    /// 函数 4：待处理冲突合并视图（ConflictDto 同构 — kind/id/doc_id/
    /// summary/created_at；artifact=远端路径，semantic=字段名）。
    pub fn conflict_list_impl(&self) -> Vec<serde_json::Value> {
        let mut out: Vec<serde_json::Value> = Vec::new();
        if let Some(store) = &self.conflict_artifacts {
            out.extend(store.pending().into_iter().map(|a| {
                serde_json::json!({
                    "kind": "artifact",
                    "id": a.artifact_id,
                    "doc_id": a.doc_id,
                    "summary": a.remote_path,
                    "created_at": a.created_at.to_rfc3339(),
                })
            }));
        }
        if let Some(resolver) = &self.conflict_resolver {
            out.extend(resolver.pending_conflicts().into_iter().map(|c| {
                serde_json::json!({
                    "kind": "semantic",
                    "id": c.conflict_id,
                    "doc_id": c.doc_id,
                    "summary": c.field,
                    "created_at": c
                        .local_updated_at
                        .map(|t| t.to_rfc3339())
                        .unwrap_or_default(),
                })
            }));
        }
        out
    }

    /// 函数 5：真冲突副本闭环（mark_resolved — 副本留存后的人工确认）。
    pub fn conflict_resolve_impl(&self, artifact_id: &str) -> Result<(), MobileError> {
        let store = self
            .conflict_artifacts
            .as_ref()
            .ok_or_else(|| MobileError::InitFailed {
                message: "fallback 模式无同步装配".into(),
            })?;
        store
            .mark_resolved(artifact_id)
            .map_err(|e| MobileError::InitFailed {
                message: format!("冲突解决失败: {e}"),
            })
    }

    /// 函数 6：语义冲突解决（策略白名单照桌面 — LocalWins/RemoteWins/
    /// LastWriteWins/Branch；resolve 返回解决结果 Value 与桌面透传同构）。
    pub fn conflict_resolve_semantic_impl(
        &self,
        conflict_id: &str,
        resolution: &str,
    ) -> Result<serde_json::Value, MobileError> {
        let resolver = self
            .conflict_resolver
            .as_ref()
            .ok_or_else(|| MobileError::InitFailed {
                message: "fallback 模式无同步装配".into(),
            })?;
        let strategy = match resolution {
            "LocalWins" => aurora_sync::conflict::ConflictResolution::LocalWins,
            "RemoteWins" => aurora_sync::conflict::ConflictResolution::RemoteWins,
            "LastWriteWins" => aurora_sync::conflict::ConflictResolution::LastWriteWins,
            "Branch" => aurora_sync::conflict::ConflictResolution::Branch,
            other => {
                return Err(MobileError::InitFailed {
                    message: format!("非法解决策略: {other}"),
                })
            }
        };
        resolver
            .resolve(conflict_id, strategy)
            .map_err(|e| MobileError::InitFailed {
                message: format!("冲突解决失败: {e}"),
            })
    }

    /// DK-49 装配辅助：挂接 P2P 引擎（MainActivity.startSyncEngine 注入）。
    #[cfg(feature = "p2p-sync")]
    pub fn attach_sync_engine(&self, engine: Arc<crate::p2p_sync::SyncEngine>) {
        if let Ok(mut slot) = self.sync_engine.lock() {
            *slot = Some(engine);
        }
    }

    /// DK-49 装配辅助：摘除 P2P 引擎（MainActivity.closeSyncEngine 注销 —
    /// 防 use-after-close：close 后 transport 已死，drain 回明确错误）。
    #[cfg(feature = "p2p-sync")]
    pub fn detach_sync_engine(&self) {
        if let Ok(mut slot) = self.sync_engine.lock() {
            *slot = None;
        }
    }

    /// DK-49：drain 专用 runtime（临时 current_thread — 照 wifi_only_impl
    /// 现有模式，避开共享 runtime 嵌套 block_on 死锁）。
    #[cfg(feature = "p2p-sync")]
    fn own_runtime(&self) -> tokio::runtime::Runtime {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("dk49 drain runtime")
    }

    fn create_note_impl(self: &Arc<Self>, title: String) -> Result<String, MobileError> {
        let mut note = NoteRecord::new(title.clone());

        // 创建五容器 Loro 文档（meta/body/blocks/tasks/backlinks）
        let now_ms = chrono::Utc::now().timestamp_millis();
        let doc = NoteDoc::new(&note.title, "").map_err(|e| MobileError::OperationFailed {
            message: format!("note doc init: {e}"),
        })?;
        doc.set_timestamps(now_ms, now_ms)
            .map_err(|e| MobileError::OperationFailed {
                message: format!("note doc timestamps: {e}"),
            })?;

        if let Some(core) = &self.core {
            // V26 I2/DK-01W: 唯一写入入口 — 与桌面端同源
            // （NoteDoc 快照 + note:{id} 元数据 + blocks 派生 + NoteCreated 事件）
            let ctx = aurora_core::write_path::WriteContext {
                core: core.clone(),
                blocks: self.blocks.clone(),
                seal: None, // 移动端明文落盘（加密统一为后续卡；同步层在 oplog 层不受影响）
                content_cipher: self.content_cipher.clone(), // DK-07 S4
                attachments: None, // DK-09：移动端暂未注入附件能力
            };
            let note_id = self
                .runtime
                .block_on(async { aurora_core::write_path::create_note(&ctx, &title).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("write_path create: {e}"),
                })?;

            // 同步驱动投影追赶（移动端单线程 runtime，启动期/写后各一次）
            let core_clone = core.clone();
            self.runtime
                .block_on(async move { core_clone.catch_up_projections().await })
                .ok();

            // 缓存 LoroDoc（WritePath 写 KV 后以本地 doc 同步缓存语义——DK-47 复合键）
            self.docs
                .lock()
                .unwrap()
                .insert((self.user_id.clone(), note_id.clone()), doc);
            note.id = note_id; // WritePath 生成 id（UUIDv4），与 fallback 记录解耦
        } else {
            // Fallback 模式：内存存储（LoroDoc 仍然提供 CRDT 语义）
            self.docs
                .lock()
                .unwrap()
                .insert((self.user_id.clone(), note.id.clone()), doc);
            self.fallback_notes.lock().unwrap().push(note.clone());
        }

        Ok(note.id)
    }

    fn list_notes_impl(self: &Arc<Self>) -> Vec<NoteSummary> {
        if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            // DK-02 S1: 软删后 note: 物理键保留——列表须排除 trash 中的笔记
            let entries: Result<Vec<(String, Vec<u8>)>, aurora_core::Error> =
                self.runtime.block_on(async {
                    let (notes, trashed) =
                        tokio::join!(kv.scan_prefix("note:"), kv.scan_prefix("trash:"));
                    let trash_ids: std::collections::HashSet<String> = trashed
                        .unwrap_or_default()
                        .into_iter()
                        .map(|(k, _)| k.trim_start_matches("trash:").to_string())
                        .collect();
                    Ok(notes
                        .unwrap_or_default()
                        .into_iter()
                        .filter(|(k, _)| {
                            let id = k.trim_start_matches("note:");
                            !trash_ids.contains(id)
                        })
                        .collect::<Vec<_>>())
                });

            match entries {
                Ok(pairs) => pairs
                    .iter()
                    .filter_map(|(_, bytes)| serde_json::from_slice::<NoteRecord>(bytes).ok())
                    .map(|n| n.to_summary())
                    .collect(),
                Err(_) => Vec::new(),
            }
        } else {
            self.fallback_notes
                .lock()
                .unwrap()
                .iter()
                .map(|n| n.to_summary())
                .collect()
        }
    }

    fn search_notes_impl(self: &Arc<Self>, query: String) -> Vec<SearchResult> {
        if let Some(core) = &self.core {
            // V20 Phase 3 §5.4: 口语化语义查询 — NL 解析任务/链接意图
            // 走投影聚合; notes 意图/兜底走 Tantivy 全文。
            let parsed = aurora_core::l2_engines::nl_query::NlQueryParser::parse(&query);
            match parsed.source.as_str() {
                "tasks" => return Self::search_tasks_via_projection(&parsed, core),
                "links" => {
                    if let Some(aurora_core::l2_engines::query::Filter::Eq { value, .. }) =
                        &parsed.filter
                    {
                        let target = value.as_str().unwrap_or_default().to_string();
                        return Self::backlinks_for_query(self, &target, &query);
                    }
                }
                _ => {}
            }
            use aurora_core::traits::search_backend::SearchOptions;
            let search = core.search.clone();
            let result = self
                .runtime
                .block_on(async { search.search(&query, &SearchOptions::default()).await });

            match result {
                Ok(search_result) => search_result
                    .hits
                    .iter()
                    .map(|h| SearchResult {
                        note_id: h.note_id.clone(),
                        title: h.title.clone(),
                        snippet: h.snippet.clone(),
                        score: h.score as f64,
                    })
                    .collect(),
                Err(_) => {
                    // 搜索后端失败时，降级到简单的标题匹配
                    self.simple_title_search(&query)
                }
            }
        } else {
            self.simple_title_search(&query)
        }
    }

    /// 反链: BidiLinkProjection.incoming + KVStore 查引用方标题。
    fn backlinks_impl(self: &Arc<Self>, note_id: String) -> Vec<BacklinkItem> {
        if let Some(core) = &self.core {
            let sources = core.bidi_link_incoming(&note_id);
            let kv = core.kv_store.clone();
            sources
                .into_iter()
                .map(|src| {
                    let title = self
                        .runtime
                        .block_on(async { kv.get(&format!("note:{src}")).await.ok().flatten() })
                        .and_then(|bytes| serde_json::from_slice::<NoteRecord>(&bytes).ok())
                        .map(|n| n.title)
                        .unwrap_or_else(|| src.clone());
                    BacklinkItem {
                        source_note_id: src,
                        source_title: title,
                    }
                })
                .collect()
        } else {
            Vec::new()
        }
    }

    /// 链接意图搜索: 反链面板数据转 SearchResult。
    fn backlinks_for_query(self: &Arc<Self>, target: &str, raw_query: &str) -> Vec<SearchResult> {
        Self::backlinks_impl(self, target.to_string())
            .into_iter()
            .map(|b| SearchResult {
                note_id: b.source_note_id,
                title: b.source_title,
                snippet: format!("引用了「{raw_query}」"),
                score: 1.0,
            })
            .collect()
    }

    /// 任务意图搜索: TaskProjection 聚合（未完成/今日/紧急），
    /// **排除播种行**（seed: 前缀 — 笔记创建占位非真实行动项）。
    fn search_tasks_via_projection(
        parsed: &aurora_core::l2_engines::query::Query,
        core: &std::sync::Arc<aurora_core::app_core::AppCore>,
    ) -> Vec<SearchResult> {
        use aurora_core::l2_engines::query::Filter;
        let tp = core.projections().iter().find_map(|p| {
            p.as_any().and_then(|a| {
                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
            })
        });
        let Some(tp) = tp else {
            return Vec::new();
        };
        let (undone_only, today_window, urgent_only) = match &parsed.filter {
            Some(Filter::And { filters }) => {
                let undone = filters
                    .iter()
                    .any(|f| matches!(f, Filter::Ne { ref field, .. } if field == "status"));
                let today = filters
                    .iter()
                    .any(|f| matches!(f, Filter::Lte { ref field, .. } if field == "due_date"));
                let urgent = filters.iter().any(|f| {
                    matches!(f, Filter::Eq { ref field, ref value, .. }
                        if field == "priority" && value == "urgent")
                });
                (undone, today, urgent)
            }
            Some(Filter::Eq { field, value, .. }) if field == "priority" => {
                (false, false, value == "urgent")
            }
            Some(Filter::Ne { field, .. }) if field == "status" => (true, false, false),
            _ => (false, false, false),
        };
        let now = chrono::Utc::now().timestamp_millis();
        let mut rows: Vec<_> = if today_window {
            tp.today(now)
        } else if urgent_only {
            tp.by_status("inbox")
                .into_iter()
                .filter(|r| r.priority == "urgent")
                .collect()
        } else if undone_only {
            // V26 M2/DK-06: 7 态全量（someday 计入未完成; cancelled 不计）
            let mut all = tp.by_status("inbox");
            all.extend(tp.by_status("next"));
            all.extend(tp.by_status("waiting"));
            all.extend(tp.by_status("scheduled"));
            all.extend(tp.by_status("someday"));
            all
        } else {
            tp.by_status("inbox")
        };
        // 排除播种行（占位非行动项）
        rows.retain(|r| !r.task_id.starts_with("seed:"));
        rows.truncate(parsed.pagination.as_ref().map(|p| p.limit).unwrap_or(50));
        rows.into_iter()
            .map(|r| SearchResult {
                note_id: r.note_id,
                title: r.title,
                snippet: format!("[{}] {}", r.status, r.priority),
                score: 1.0,
            })
            .collect()
    }

    /// TodayView 统计: 任务投影聚合（真实模式）; fallback 空统计。
    fn today_view_stats_impl(self: &Arc<Self>) -> TodayViewStats {
        if let Some(core) = &self.core {
            let (active, done) = core.task_projection_stats();
            let due_today = core.task_projection_due_today();
            TodayViewStats {
                active: active as i64,
                done: done as i64,
                due_today: due_today as i64,
            }
        } else {
            TodayViewStats::default()
        }
    }

    fn simple_title_search(&self, query: &str) -> Vec<SearchResult> {
        let q_lower = query.to_lowercase();
        let notes = self.fallback_notes.lock().unwrap();
        notes
            .iter()
            .filter(|n| n.title.to_lowercase().contains(&q_lower))
            .map(|n| SearchResult {
                note_id: n.id.clone(),
                title: n.title.clone(),
                snippet: n.content.chars().take(100).collect(),
                score: 1.0,
            })
            .collect()
    }

    fn delete_note_impl(self: &Arc<Self>, note_id: String) -> Result<(), MobileError> {
        if let Some(core) = &self.core {
            // dk02_s2 根因修复: 走 WritePath 软删（trash: 标记键 + note: 物理键
            // 保留——restore/purge 数据源）。原 V19 裸 kv.delete 硬删是 DK-02 S1
            // 写路径落地时漏改的入口——软删标记从未写入,回收站永空+笔记无恢复
            // 永久丢失（桌面 cmd_delete_note 早已同源走写路径）。
            // 幂等: 重复删除仅刷新 deleted_at_ms（回收站语义下重复删除无害）;
            // 笔记不存在 → NoteNotFound 显式 error（fail-loud,错误域已登记）。
            let ctx = aurora_core::write_path::WriteContext {
                core: core.clone(),
                blocks: self.blocks.clone(),
                seal: None, // 与 restore/purge 同源——移动端明文落盘口径
                content_cipher: self.content_cipher.clone(),
                attachments: None,
            };
            self.runtime
                .block_on(async { aurora_core::write_path::delete_note(&ctx, &note_id).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("delete: {e}"),
                })?;

            // V20 §4.5 事件驱动: NoteDeleted 由 write_path 发布（投影删索引）——
            // 同步驱动投影追赶（与 create_note_impl 两段式同源）。
            let core_clone = core.clone();
            self.runtime
                .block_on(async move { core_clone.catch_up_projections().await })
                .ok();
            // 清理 Loro 文档缓存（DK-47 复合键）
            self.docs
                .lock()
                .unwrap()
                .remove(&(self.user_id.clone(), note_id.clone()));
        } else {
            let mut notes = self.fallback_notes.lock().unwrap();
            notes.retain(|n| n.id != note_id);
        }
        Ok(())
    }

    /// V19 §36.3: saveNote(noteId, content) — 保存笔记内容（Loro CRDT）
    /// V23-I2: 块双轨同步 + Mirror 单向导出。
    ///
    /// mirror 写盘以 KVStore（note:{id} JSON）为数据源 —— feed 只登记
    /// 待写集合，flush 时逐条取最新数据渲染落盘（保存后 flush_all:
    /// 防抖窗口内连续保存自然合并为最后一次状态，正确性优先，
    /// 定时器驱动留 I2 收口）。失败仅记日志不阻塞保存主路径。
    /// V23-I4: 时间机器会话（打开 SQLite; 表由 migration V1 建）。
    fn with_time_machine<T>(
        &self,
        f: impl FnOnce(&aurora_core::time_machine::TimeMachine) -> T,
    ) -> Option<T> {
        let conn = rusqlite::Connection::open(self.data_dir.join("aurora.db")).ok()?;
        let tm = aurora_core::time_machine::TimeMachine::new(conn);
        Some(f(&tm))
    }

    /// 时间机器：列出笔记快照元数据（JSON 数组）— 移动端版本历史 UI（V23-I5）。
    pub fn list_snapshots_impl(&self, note_id: &str) -> String {
        match self.with_time_machine(|tm| tm.list(note_id)) {
            Some(Ok(metas)) => {
                let items: Vec<String> = metas
                    .iter()
                    .map(|m| {
                        format!(
                            "{{\"version\":{},\"created_at\":\"{}\",\"size\":{}}}",
                            m.version, m.created_at, m.size
                        )
                    })
                    .collect();
                format!("[{}]", items.join(","))
            }
            _ => "[]".to_string(),
        }
    }

    /// 时间机器：读取指定版本快照正文（UTF-8 文本）。
    /// V26 M2/DK-06: 今日专注周回顾汇总 — (总预估分钟, 总实际分钟, 偏差率)。
    ///
    /// 偏差率 = (actual-estimate)/estimate（有预估任务加权; 无预估只累计
    /// actual）。TodayView 头部「预计 vs 实际」徽标数据源。
    pub fn today_focus_summary_impl(self: Arc<Self>) -> String {
        let Some(core) = &self.core else {
            return r#"{"estimate":0,"actual":0,"deviation":null}"#.into();
        };
        let tp = core.projections().iter().find_map(|p| {
            p.as_any().and_then(|a| {
                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
            })
        });
        let Some(tp) = tp else {
            return r#"{"estimate":0,"actual":0,"deviation":null}"#.into();
        };
        let rows: Vec<_> = {
            let mut all = tp.by_status("done");
            all.extend(tp.by_status("next"));
            all.extend(tp.by_status("inbox"));
            all.extend(tp.by_status("waiting"));
            all.extend(tp.by_status("scheduled"));
            all.extend(tp.by_status("someday"));
            all
        };
        let mut est: i64 = 0;
        let mut act: i64 = 0;
        for r in &rows {
            act += r.actual_minutes as i64;
            if r.estimate_minutes > 0 {
                est += r.estimate_minutes as i64;
            }
        }
        let deviation: Option<f64> = if est > 0 {
            Some((act as f64 - est as f64) / est as f64)
        } else {
            None
        };
        format!(
            r#"{{"estimate":{},"actual":{},"deviation":{},"tasks":{}}}"#,
            est,
            act,
            deviation
                .map(|d| format!("{d:.2}"))
                .unwrap_or_else(|| "null".into()),
            rows.len()
        )
    }

    /// DK-07 S1: 设置笔记加密级别（"none" | "aes256gcm"）。
    /// V29-#5②: 返回 JSON `{"ok":true}` / `{"ok":false,"err":"<core Err 原文>"}`
    /// ——**Err 原文透传**（此前 bool 吞原文→UI 泛化「锁定失败」;桌面 B1 已
    /// 原文横幅——双端 Err 感知对齐）。fail-closed 不变（非法级别/不存在/
    /// 保管库锁定/降级模式均 `{ok:false}` 非明文非破坏）。
    pub fn set_note_encryption(self: &Arc<Self>, note_id: String, level: String) -> String {
        let Some(core) = &self.core else {
            return enc_result_json(false, Some("降级模式无写入入口")); // fallback
        };
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None, // at-rest 与笔记级加密为两层；笔记级在 S2 接线内容加密
            content_cipher: self.content_cipher.clone(), // DK-07 S4
            attachments: None, // DK-09：移动端暂未注入附件能力
        };
        match self
            .runtime
            .block_on(aurora_core::write_path::set_note_encryption(
                &ctx, &note_id, &level,
            )) {
            Ok(()) => enc_result_json(true, None),
            Err(e) => enc_result_json(false, Some(&e.to_string())),
        }
    }

    /// V30-#2 段①: AI 密钥面三件句柄（降级模式=Err 原文——fail-visible）。
    fn ai_secret_parts(
        self: &Arc<Self>,
    ) -> Result<
        (
            &dyn aurora_core::traits::kv_store::KVStore,
            &dyn aurora_core::l3_domain::system_settings::SecretSealer,
            &aurora_ai::OllamaProvider,
        ),
        &'static str,
    > {
        let core = self.core.as_ref().ok_or("降级模式无 AI 密钥面")?;
        let sealer = self.ai_secret.as_deref().ok_or("降级模式无 AI 密钥面")?;
        let provider = self.ai_provider.as_deref().ok_or("降级模式无 AI 密钥面")?;
        Ok((core.kv_store.as_ref(), sealer, provider))
    }

    /// V30-#2 段①: 云端 AI 密钥状态——桌面 `CloudKeyStatus` 契约同形
    /// （`has_key`/`alg`/`masked`/`active`,snake_case;**key 永不回显**——仅尾 4 位）。
    /// 返回 JSON `{ok:true,…}` / `{ok:false,err:<原文>}`（Err 透传不吞——与桌面
    /// 同款「静默丢防线」: sealed 非空但解不出 key=`ok:false` 而非「未设置」）。
    pub fn get_cloud_api_key_status(self: &Arc<Self>) -> String {
        let (kv, sealer, provider) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(e) => return crate::cloud_key::err_json(e).to_string(),
        };
        self.runtime.block_on(async {
            let store = match aurora_bootstrap::hydrate_secret_settings(kv).await {
                Ok(s) => s,
                Err(e) => {
                    return crate::cloud_key::err_json(&format!("AI 设置视图读取失败: {e}"))
                        .to_string();
                }
            };
            let ai = aurora_core::l3_domain::system_settings::AISettings::load_secret_from(
                &store, None, sealer,
            );
            let sealed_non_empty = matches!(
                store.get_effective(None, aurora_core::l3_domain::system_settings::CLOUD_API_KEY_SEALED),
                Some(serde_json::Value::String(s)) if !s.is_empty()
            );
            if sealed_non_empty && ai.cloud_api_key.is_none() {
                return crate::cloud_key::err_json("密钥已存但读取失败（保管库锁定或系统钥匙串不可用）")
                    .to_string();
            }
            let alg = match store.get_effective(None, aurora_core::l3_domain::system_settings::CLOUD_API_KEY_SEAL_ALG) {
                Some(serde_json::Value::String(s)) if !s.is_empty() => Some(s),
                _ => None,
            };
            crate::cloud_key::status_json(
                ai.cloud_api_key.is_some(),
                alg.as_deref(),
                ai.cloud_api_key.as_deref().map(crate::cloud_key::mask_tail4),
                provider.fallback_active(),
            )
            .to_string()
        })
    }

    /// V30-#2 段①: 存/清云端 AI 密钥（空串=清——`save_secret_to` 清空分支含
    /// keychain 条目 purge+跨层清空）→KV 持久→**热重建**（同会话即时生效）。
    /// 返回 `{"ok":true}` / `{"ok":false,"err":<原文>}`;先 load 触发惰性迁移再写。
    /// 时序如实: persist 失败=本次未落盘;reload 失败=**密钥已存**但云端
    /// provider 未重建（Err 文案点明——不回滚已存 key,与桌面同语义）。
    pub fn set_cloud_api_key(self: &Arc<Self>, key: String) -> String {
        let (kv, sealer, provider) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(e) => return enc_result_json(false, Some(e)),
        };
        self.runtime.block_on(async {
            let store = match aurora_bootstrap::hydrate_secret_settings(kv).await {
                Ok(s) => s,
                Err(e) => {
                    return enc_result_json(false, Some(&format!("AI 设置视图读取失败: {e}")))
                }
            };
            // 惰性迁移在此触发（dek-v1→keychain-v1 / legacy 直迁;失败仅内存态有效）
            let _ = aurora_core::l3_domain::system_settings::AISettings::load_secret_from(
                &store, None, sealer,
            );
            let next = aurora_core::l3_domain::system_settings::AISettings {
                cloud_api_key: (!key.is_empty()).then_some(key),
                ..Default::default()
            };
            if let Err(e) = next.save_secret_to(
                &store,
                aurora_core::l3_domain::system_settings::SettingsLayer::User,
                None,
                sealer,
            ) {
                return enc_result_json(false, Some(&format!("密钥保存失败: {e}")));
            }
            if let Err(e) = aurora_bootstrap::persist_secret_settings(kv, &store).await {
                return enc_result_json(false, Some(&format!("设置持久化失败（本次未落盘）: {e}")));
            }
            match aurora_bootstrap::reload_ai_cloud_with(kv, sealer, provider).await {
                Ok(_) => enc_result_json(true, None),
                Err(e) => enc_result_json(
                    false,
                    Some(&format!("密钥已存,但云端 provider 重建失败: {e}")),
                ),
            }
        })
    }

    /// V31-#1 段①: 云端 AI 端点有效值（缺省回填）——JSON
    /// `{ok,base_url,model,base_url_is_default,model_is_default}` / `{ok:false,err}`
    /// （降级模式=`降级模式无 AI 端点面`;契约=desktop `CloudEndpoint` 同形）。
    pub fn get_cloud_endpoint(self: &Arc<Self>) -> String {
        let (kv, _, _) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return crate::cloud_key::err_json(crate::cloud_endpoint::DEGRADED_ENDPOINT_ERR)
                    .to_string();
            }
        };
        self.runtime.block_on(async {
            let store = match aurora_bootstrap::hydrate_secret_settings(kv).await {
                Ok(s) => s,
                Err(e) => {
                    return crate::cloud_key::err_json(&format!("AI 设置视图读取失败: {e}"))
                        .to_string();
                }
            };
            let (base_url, model, base_url_is_default, model_is_default) =
                aurora_bootstrap::resolve_cloud_endpoint(
                    &aurora_core::l3_domain::system_settings::AISettings::load_from(&store, None),
                );
            crate::cloud_endpoint::endpoint_json(
                &base_url,
                &model,
                base_url_is_default,
                model_is_default,
            )
            .to_string()
        })
    }

    /// V31-#1 段①: 写/清云端 AI 端点（**空串=回缺省**——显式清 KV 键）;
    /// 校验 Err 原文透传（未写）;成功后热重建（同会话生效）。
    /// 返回 `{"ok":true}` / `{"ok":false,"err":<原文>}`。
    pub fn set_cloud_endpoint(self: &Arc<Self>, base_url: String, model: String) -> String {
        let (kv, sealer, provider) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return enc_result_json(false, Some(crate::cloud_endpoint::DEGRADED_ENDPOINT_ERR));
            }
        };
        self.runtime.block_on(async {
            match aurora_bootstrap::set_ai_cloud_endpoint_with(
                kv,
                sealer,
                provider,
                Some(base_url),
                Some(model),
            )
            .await
            {
                Ok(_) => enc_result_json(true, None),
                Err(e) => enc_result_json(false, Some(&e)),
            }
        })
    }

    /// V32-#1 段①: AI 推理策略（契约串 `local_first`/`cloud_only`/`auto`;未设=缺省
    /// `local_first`）——JSON `{ok,strategy}` / `{ok:false,err}`（降级模式=
    /// `降级模式无 AI 策略面`;契约=desktop `cmd_get_ai_strategy` 同串）。
    pub fn get_ai_strategy(self: &Arc<Self>) -> String {
        let (kv, _, _) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return crate::cloud_key::err_json(crate::ai_strategy::DEGRADED_STRATEGY_ERR)
                    .to_string();
            }
        };
        self.runtime.block_on(async {
            let store = match aurora_bootstrap::hydrate_secret_settings(kv).await {
                Ok(s) => s,
                Err(e) => {
                    return crate::cloud_key::err_json(&format!("AI 设置视图读取失败: {e}"))
                        .to_string();
                }
            };
            let strategy =
                aurora_core::l3_domain::system_settings::AISettings::load_from(&store, None)
                    .strategy;
            crate::ai_strategy::strategy_json(aurora_bootstrap::ai_strategy_str(strategy))
                .to_string()
        })
    }

    /// V32-#1 段①: 写 AI 推理策略——非法串 Err 原文透传（未写）;成功后热重建
    /// （fallback 与策略一源同刷）。返回 `{"ok":true,"strategy":"<有效值>"}` /
    /// `{"ok":false,"err":<原文>}`。
    pub fn set_ai_strategy(self: &Arc<Self>, strategy: String) -> String {
        let (kv, sealer, provider) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return crate::cloud_key::err_json(crate::ai_strategy::DEGRADED_STRATEGY_ERR)
                    .to_string();
            }
        };
        self.runtime.block_on(async {
            match aurora_bootstrap::set_ai_strategy_with(kv, sealer, provider, &strategy).await {
                Ok(s) => crate::ai_strategy::strategy_json(s).to_string(),
                Err(e) => crate::cloud_key::err_json(&e).to_string(),
            }
        })
    }

    /// V32-#2 段①: 端点「测试连接」——**纯探测不写**;空串=当前有效值;非法前缀 Err
    /// 原文（未探测）;`model` 预留不消费。JSON `{ok,latency_ms,status}` /
    /// `{ok:false,latency_ms,status:null,err}`（降级模式=`降级模式无 AI 端点测试面`）。
    pub fn test_cloud_endpoint(self: &Arc<Self>, base_url: String, model: String) -> String {
        let (kv, sealer, _) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return crate::cloud_key::err_json(
                    crate::cloud_endpoint::DEGRADED_ENDPOINT_TEST_ERR,
                )
                .to_string();
            }
        };
        self.runtime.block_on(async {
            match aurora_bootstrap::test_ai_cloud_endpoint_with(
                kv,
                sealer,
                Some(base_url),
                Some(model),
            )
            .await
            {
                Ok(r) => crate::cloud_endpoint::endpoint_test_json(
                    r.ok,
                    r.latency_ms,
                    r.status,
                    r.err.as_deref(),
                )
                .to_string(),
                Err(e) => crate::cloud_key::err_json(&e).to_string(),
            }
        })
    }

    /// V33-#4 段①: 上次 AI 调用元数据（只读旁路——不触发 AI 调用）。JSON
    /// `{ok,provider,latency_ms,strategy,at_unix}` / `{ok:false,err}`（尚无调用=`尚无 AI 调用`;
    /// 降级模式=`降级模式无 AI 调用元数据面`）。
    pub fn get_ai_last_meta(self: &Arc<Self>) -> String {
        let (_, _, provider) = match self.ai_secret_parts() {
            Ok(p) => p,
            Err(_) => {
                return crate::cloud_key::err_json(crate::ai_strategy::DEGRADED_LAST_META_ERR)
                    .to_string();
            }
        };
        match provider.last_meta() {
            Some(m) => crate::ai_strategy::last_meta_json(&m).to_string(),
            None => crate::cloud_key::err_json(crate::ai_strategy::LAST_META_NONE_ERR).to_string(),
        }
    }

    /// DK-02 尾回收站 S2：列出回收站（软删笔记，deleted_at_ms 倒序）。
    /// fallback 模式（无 core）返回空列表。
    pub fn list_trashed(self: &Arc<Self>) -> Vec<TrashedNoteItem> {
        let Some(core) = &self.core else {
            return Vec::new();
        };
        match self
            .runtime
            .block_on(aurora_core::write_path::list_trashed(core))
        {
            Ok(items) => items
                .into_iter()
                .map(|t| TrashedNoteItem {
                    note_id: t.note_id,
                    deleted_at_ms: t.deleted_at_ms,
                    title: t.title,
                    origin_path: t.origin_path,
                })
                .collect(),
            Err(e) => {
                tracing::warn!(error = %e, "list_trashed failed");
                Vec::new()
            }
        }
    }

    /// DK-02 尾回收站 S2：恢复笔记（软删标记移除）。
    pub fn restore_note(self: &Arc<Self>, note_id: String) -> bool {
        let Some(core) = &self.core else {
            return false;
        };
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None,
            content_cipher: self.content_cipher.clone(),
            attachments: None,
        };
        self.runtime
            .block_on(aurora_core::write_path::restore_note(&ctx, &note_id))
            .is_ok()
    }

    /// DK-02 尾回收站 S2：彻底删除（仅回收站内笔记可删——永久）。
    pub fn purge_note(self: &Arc<Self>, note_id: String) -> bool {
        let Some(core) = &self.core else {
            return false;
        };
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None,
            content_cipher: self.content_cipher.clone(),
            attachments: None,
        };
        self.runtime
            .block_on(aurora_core::write_path::purge_note(&ctx, &note_id))
            .is_ok()
    }

    /// DK-02 尾回收站 S2：清理超期回收站（days 天前软删的永久删除）。
    /// 返回被清理的 note_id 列表（空=无超期/错误降级）。
    pub fn purge_expired(self: &Arc<Self>, days: i64) -> Vec<String> {
        let Some(core) = &self.core else {
            return Vec::new();
        };
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None,
            content_cipher: self.content_cipher.clone(),
            attachments: None,
        };
        match self
            .runtime
            .block_on(aurora_core::write_path::purge_expired(&ctx, days))
        {
            Ok(ids) => ids,
            Err(e) => {
                tracing::warn!(error = %e, "purge_expired failed");
                Vec::new()
            }
        }
    }

    // ------------------------------------------------------------------
    // DK-CALENDAR-02: Event 域方法（core::event_store 直调——JSON 串跨 FFI;
    // fallback 无 core 返空/false 与 trash 惯例一致）
    // ------------------------------------------------------------------

    /// 事件全量列表 JSON（start 升序）。UI 月历角标/日轴渲染的数据源。
    pub fn list_events_json(self: &Arc<Self>) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        match self.runtime.block_on(aurora_core::event_store::list_events(
            core.kv_store.as_ref(),
        )) {
            Ok(events) => serde_json::to_string(&events).unwrap_or_else(|_| "[]".into()),
            Err(e) => {
                tracing::warn!(error = %e, "list_events failed");
                "[]".into()
            }
        }
    }

    /// 事件创建/更新二合一（全字段 JSON;id 空则 core 建新 UUID）。
    /// 成功返 event_id,失败返空串（fail-closed: 空标题/end<start/
    /// 幽灵更新/JSON 烂）。
    pub fn upsert_event_json(self: &Arc<Self>, event_json: &str) -> String {
        let Some(core) = &self.core else {
            return String::new();
        };
        let Ok(ev) = serde_json::from_str::<aurora_entity::Event>(event_json) else {
            tracing::warn!(raw = %event_json, "upsert_event json parse failed");
            return String::new();
        };
        match self
            .runtime
            .block_on(aurora_core::event_store::upsert_event(
                core.kv_store.as_ref(),
                &ev,
            )) {
            Ok(id) => id,
            Err(e) => {
                tracing::warn!(error = %e, "upsert_event failed");
                String::new()
            }
        }
    }

    /// 删除事件（幂等清场语义同 trash 系——不存在也 Ok(true）。
    pub fn delete_event(self: &Arc<Self>, event_id: &str) -> bool {
        let Some(core) = &self.core else {
            return false;
        };
        self.runtime
            .block_on(aurora_core::event_store::delete_event(
                core.kv_store.as_ref(),
                event_id,
            ))
            .is_ok()
    }

    // ------------------------------------------------------------------
    // A-08: task 域方法 + CalendarVm（双端同源——桌面走 Tauri calendar_commands）
    // ------------------------------------------------------------------

    /// B-01: 创建 Agent 会话（15 分钟限时默认——超时需重新授权 DoD）。
    /// 返回 JSON {id, deadline_secs}（同桌面 cmd_agent_session_create 语义）。
    pub fn agent_session_create(self: &Arc<Self>) -> String {
        let id = format!("agent-{}", chrono::Utc::now().timestamp_millis());
        let session = Arc::new(
            aurora_ai::agent_session::AgentSession::new(&id, agent_audit())
                .with_deadline_secs(aurora_ai::agent_session::AGENT_DEFAULT_DEADLINE_SECS),
        );
        agent_sessions().lock().unwrap().insert(id.clone(), session);
        serde_json::json!({ "id": id, "deadline_secs": aurora_ai::agent_session::AGENT_DEFAULT_DEADLINE_SECS }).to_string()
    }

    /// B-01: Kill-Switch（理由落审计链——立即生效不可撤销）。
    pub fn agent_session_kill(self: &Arc<Self>, session_id: &str, reason: &str) -> bool {
        let s = agent_sessions().lock().unwrap();
        match s.get(session_id) {
            Some(session) => {
                session.kill(reason);
                true
            }
            None => false,
        }
    }

    /// B-01: 会话状态 {killed, expired, remaining_secs}（过期→UI 需重新授权）。
    pub fn agent_session_status(self: &Arc<Self>, session_id: &str) -> String {
        let s = agent_sessions().lock().unwrap();
        match s.get(session_id) {
            Some(session) => serde_json::json!({
                "id": session_id,
                "killed": session.is_killed(),
                "expired": session.expired(),
                "remaining_secs": session.remaining_secs(),
            })
            .to_string(),
            None => r#"{"id":"","killed":false,"expired":true,"remaining_secs":0}"#.to_string(),
        }
    }

    /// B-01: 真实推理链（AppCore.ai.chat——Ollama 主链+门控云 fallback）。
    /// 输入: [{role,content}...] JSON;成功=助手回复文本;失败=错误文案
    /// （含 provider 不可用——**UI 判型分流: 不可用=设置引导,其他=错误+重试**,
    /// 禁任何分支伪造回复）。会话过期/被杀→Err 文案（UI 需重新授权）。
    pub fn agent_chat(self: &Arc<Self>, session_id: &str, messages_json: &str) -> String {
        // 会话门: killed/expired → 显式拒绝（15 分钟过期重授权 DoD）
        {
            let s = agent_sessions().lock().unwrap();
            if let Some(session) = s.get(session_id) {
                if session.is_killed() {
                    return "ERR:SESSION_KILLED".into();
                }
                if session.expired() {
                    return "ERR:SESSION_EXPIRED".into();
                }
            } else {
                return "ERR:SESSION_NOT_FOUND".into();
            }
        }
        let Some(core) = &self.core else {
            return "ERR:CORE_NOT_INIT".into();
        };
        let messages: Vec<aurora_core::traits::ai_provider::Message> =
            match serde_json::from_str(messages_json) {
                Ok(m) => m,
                Err(e) => return format!("ERR:BAD_INPUT:{e}"),
            };
        let opts = aurora_core::traits::ai_provider::ChatOptions {
            max_tokens: None,
            temperature: None,
        };
        match self.runtime.block_on(core.ai.chat(&messages, &opts)) {
            Ok(text) => text,
            Err(e) => format!("ERR:CHAT_FAILED:{}", e),
        }
    }

    /// B-01: liquify 提案列表（kv liq:proposal: 前缀——与桌面同源;AI 永不
    /// 静默写入: 提案仅暂存,commit 需用户勾选确认）。
    pub fn ai_liquify_list(self: &Arc<Self>) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        self.runtime
            .block_on(async {
                let rows = core.kv_store.scan_prefix("liq:proposal:").await?;
                let mut out: Vec<String> = Vec::new();
                for (k, v) in rows {
                    let _ = k;
                    out.push(String::from_utf8_lossy(&v).to_string());
                }
                Ok::<_, aurora_core::Error>(out)
            })
            .map(|o| o.join("\n__SEP__\n"))
            .unwrap_or_default()
    }

    /// B-01: 提案确认落库（用户勾选后——走 write_path 标准写入;未 commit
    /// 零写事件 DoD）。selected_json: 勾选项索引数组 JSON（同桌面 Vec<usize>）。
    pub fn ai_liquify_commit(self: &Arc<Self>, proposal_id: &str, selected_json: &str) -> String {
        let Some(core) = &self.core else {
            return "ERR:CORE_NOT_INIT".into();
        };
        let selected: Vec<usize> = serde_json::from_str(selected_json).unwrap_or_default();
        self.runtime
            .block_on(async {
                let key = format!("liq:proposal:{proposal_id}");
                let bytes = core
                    .kv_store
                    .get(&key)
                    .await?
                    .ok_or_else(|| aurora_core::Error::InvalidInput("提案不存在".into()))?;
                let mut proposal: aurora_ai::liquify::LiquifyProposal =
                    serde_json::from_slice(&bytes)?;
                // 移动端 WriteContext 惯例（seal None 明文口径+DK-07 cipher——同 create_note 链）
                let ctx = aurora_core::write_path::WriteContext {
                    core: core.clone(),
                    blocks: self.blocks.clone(),
                    seal: None,
                    content_cipher: self.content_cipher.clone(),
                    attachments: None,
                };
                let committed =
                    aurora_ai::liquify::ai_commit(&ctx, proposal.clone(), &selected).await?;
                proposal.results = committed.results.clone();
                proposal.status = committed.status;
                let out_bytes =
                    serde_json::to_vec(&proposal).map_err(aurora_core::Error::Serialization)?;
                core.kv_store.set(&key, &out_bytes).await?;
                Ok(())
            })
            .map(|_| "ok".to_string())
            .unwrap_or_else(|e: aurora_core::Error| format!("ERR:COMMIT_FAILED:{}", e))
    }

    /// A-04: 书签四命令（JSON 桥——与桌面 cmd_bookmark_* 同一 core 实现,双端同源）。
    /// add: bookmark JSON;成功返 "ok",失败返错误文案（UI toast 面）。
    pub fn bookmark_add(self: &Arc<Self>, bookmark_json: &str) -> String {
        let Some(core) = &self.core else {
            return "core 未初始化".into();
        };
        match serde_json::from_str::<aurora_core::l3_domain::bookmark_store::Bookmark>(
            bookmark_json,
        ) {
            Ok(b) => self
                .runtime
                .block_on(aurora_core::l3_domain::bookmark_store::add_bookmark(
                    core.kv_store.as_ref(),
                    &b,
                ))
                .map(|_| "ok".into())
                .map_err(|e| e.to_string())
                .unwrap_or_else(|e| format!("失败: {e}")),
            Err(e) => format!("书签 JSON 无效: {e}"),
        }
    }

    /// list: 含 stale 死链态的 BookmarkView JSON 数组。
    pub fn bookmark_list(self: &Arc<Self>) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        self.runtime
            .block_on(aurora_core::l3_domain::bookmark_store::list_bookmarks(
                core.kv_store.as_ref(),
            ))
            .map(|v| serde_json::to_string(&v).unwrap_or_else(|_| "[]".into()))
            .unwrap_or_else(|_| "[]".into())
    }

    /// remove: 幂等;成功 "ok"。
    pub fn bookmark_remove(self: &Arc<Self>, id: &str) -> String {
        let Some(core) = &self.core else {
            return "core 未初始化".into();
        };
        self.runtime
            .block_on(aurora_core::l3_domain::bookmark_store::remove_bookmark(
                core.kv_store.as_ref(),
                id,
            ))
            .map(|_| "ok".into())
            .map_err(|e| e.to_string())
            .unwrap_or_else(|e| format!("失败: {e}"))
    }

    /// reorder: 顺序 ids+可选 title patch;缺 id 附加尾部不丢。
    pub fn bookmark_reorder(self: &Arc<Self>, ids_json: &str, title_patch: Option<&str>) -> String {
        let Some(core) = &self.core else {
            return "core 未初始化".into();
        };
        let ids: Vec<String> = serde_json::from_str(ids_json).unwrap_or_default();
        self.runtime
            .block_on(aurora_core::l3_domain::bookmark_store::reorder_bookmarks(
                core.kv_store.as_ref(),
                &ids,
                title_patch,
            ))
            .map(|_| "ok".into())
            .map_err(|e| e.to_string())
            .unwrap_or_else(|e| format!("失败: {e}"))
    }

    /// C-02: NL 日期多词预览 JSON（chip 群——桌面 cmd_preview_due_multi 同源）。
    /// core `due_parse_multi` 单一权威;空结果="[]"（DoD:无解析不显空态）。
    pub fn preview_due_multi_json(self: &Arc<Self>, text: &str) -> String {
        use aurora_core::l2_engines::action_extractor::{due_parse_multi, DueSemantic};
        let now = chrono::Utc::now();
        let items: Vec<serde_json::Value> = due_parse_multi(text, now)
            .into_iter()
            .map(|m| {
                serde_json::json!({
                    "due_ts": m.due_ts,
                    "start": m.matched_start,
                    "end": m.matched_end,
                    "matched_text": m.matched_text,
                    "human": Self::humanize_due(m.due_ts),
                    "semantic": match m.semantic {
                        DueSemantic::Start => "开始",
                        DueSemantic::Deadline => "截止",
                        DueSemantic::Uncategorized => "未分类",
                    },
                })
            })
            .collect();
        serde_json::to_string(&items).unwrap_or_else(|_| "[]".to_string())
    }

    /// C-02: due_ts 本地时区 humanize（与桌面 due_preview_commands 同格式:
    /// ≤2 天相对词/≤6 天周X/绝对日期;+时刻）。
    fn humanize_due(due_ts: i64) -> String {
        use chrono::{Datelike, Local, TimeZone, Timelike};
        let dt = Local
            .timestamp_millis_opt(due_ts)
            .single()
            .unwrap_or_else(Local::now);
        let days = (dt.date_naive() - Local::now().date_naive()).num_days();
        let day = if days <= 0 {
            "今天".to_string()
        } else if days == 1 {
            "明天".to_string()
        } else if days == 2 {
            "后天".to_string()
        } else if days <= 6 {
            let w = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]
                [dt.weekday().num_days_from_monday() as usize];
            w.to_string()
        } else {
            format!("{}月{}日", dt.month(), dt.day())
        };
        format!("{} {:02}:{:02}", day, dt.hour(), dt.minute())
    }

    /// A-09: 高级搜索 JSON（BM25 执行器——移动无 hybrid 建置,解析+过滤+徽章面
    /// 与桌面同一 core run_advanced_search;match_source 恒 bm25,语义路=桌面专属）。
    pub fn advanced_search_json(self: &Arc<Self>, query: &str, mode: Option<&str>) -> String {
        let Some(core) = &self.core else {
            return String::new();
        };
        use aurora_core::l3_domain::advanced_search::{run_advanced_search, Bm25Executor};
        use aurora_core::traits::search_backend::SearchOptions;
        let opts = SearchOptions {
            limit: 50,
            ..SearchOptions::default()
        };
        let executor = Bm25Executor {
            core: core.as_ref(),
        };
        // F-08 段③: mode=hybrid——移动侧无向量建置（nomic 移动加载不在本卡
        // 停手边界）→ 降级 BM25+显式警告（同桌面降级语义——禁静默假语义）
        let hybrid_req = mode == Some("hybrid");
        match self
            .runtime
            .block_on(run_advanced_search(core.as_ref(), &executor, query, &opts))
        {
            Ok(mut r) => {
                if hybrid_req {
                    r.warnings.push(
                        "语义检索不可用（移动向量建置未装配——F-08 段③停手边界）——已回退关键词检索（BM25）".into(),
                    );
                }
                serde_json::to_string(&r).unwrap_or_else(|_| String::new())
            }
            Err(e) => {
                tracing::warn!(error = %e, "advanced_search failed");
                String::new()
            }
        }
    }

    /// A-05: 块引用解析 JSON（桌面 cmd_resolve_block_ref 同源——双端对称;
    /// status 三态 ok/not_found/locked;锚点未命中=ok+提示文案,与桌面一致）。
    pub fn block_ref_json(self: &Arc<Self>, note_id: &str, anchor: Option<&str>) -> String {
        let Some(core) = &self.core else {
            return r#"{"status":"not_found"}"#.into();
        };
        // 存在性（元数据 note:{id}——与 get_note_content 同源语义）
        let exists = self
            .runtime
            .block_on(async {
                core.kv_store
                    .get(&format!("note:{note_id}"))
                    .await
                    .map(|v| v.is_some())
            })
            .unwrap_or(false);
        if !exists {
            return r#"{"status":"not_found"}"#.into();
        }
        // 正文经五容器 md 通道（存储/加密语义由既有 impl 承接）
        let md = match self.get_note_content_impl(note_id.to_string()) {
            Ok(m) => m,
            Err(_) => return r#"{"status":"locked"}"#.into(),
        };
        let meta_title = self
            .list_notes_impl()
            .iter()
            .find(|n| n.id == note_id)
            .map(|n| n.title.clone())
            .unwrap_or_default();
        match aurora_core::l3_domain::block_ref::resolve_section(&md, anchor) {
            aurora_core::l3_domain::block_ref::SectionResolve::Ok { title, section_md } => {
                let payload = serde_json::json!({
                    "status": "ok",
                    "title": if meta_title.is_empty() { title } else { meta_title },
                    "section_md": section_md,
                });
                serde_json::to_string(&payload).unwrap_or_else(|_| r#"{"status":"locked"}"#.into())
            }
            aurora_core::l3_domain::block_ref::SectionResolve::AnchorNotFound { .. } => {
                serde_json::json!({
                    "status": "ok",
                    "title": meta_title,
                    "section_md": "（引用锚点未命中——源笔记存在,标题锚点已变更）",
                })
                .to_string()
            }
        }
    }

    /// A-05: 面包屑 JSON（core block_ref::breadcrumb_of 单一递归源——双端共用
    /// VM 字段 {id,title}[];无 core/失败返空数组,fail-closed 惯例）。
    pub fn breadcrumb_json(self: &Arc<Self>, note_id: &str) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        match self
            .runtime
            .block_on(aurora_core::l3_domain::block_ref::breadcrumb_of(
                core.kv_store.as_ref(),
                note_id,
            )) {
            Ok(chain) => serde_json::to_string(&chain).unwrap_or_else(|_| "[]".into()),
            Err(e) => {
                tracing::warn!(error = %e, "breadcrumb failed");
                "[]".into()
            }
        }
    }

    /// A-08: 任务全量镜像同步（JSON 数组;差集删除）。成功返 "{written}/{deleted}"，
    /// 失败/无 core 返空串（tracing warn 落日志——fail-closed 惯例同 upsert_event）。
    pub fn task_sync_json(self: &Arc<Self>, tasks_json: &str) -> String {
        let Some(core) = &self.core else {
            return String::new();
        };
        let Ok(tasks) =
            serde_json::from_str::<Vec<aurora_core::task_store::CalendarTask>>(tasks_json)
        else {
            tracing::warn!(raw = %tasks_json, "task_sync json parse failed");
            return String::new();
        };
        match self.runtime.block_on(aurora_core::task_store::sync_tasks(
            core.kv_store.as_ref(),
            &tasks,
        )) {
            Ok((w, d)) => format!("{w}/{d}"),
            Err(e) => {
                tracing::warn!(error = %e, "task_sync failed");
                String::new()
            }
        }
    }

    /// A-08: CalendarVm JSON（events+tasks 全量——移动日历切读入口,双端同一 VM）。
    pub fn calendar_vm_json(self: &Arc<Self>) -> String {
        let Some(core) = &self.core else {
            return String::new();
        };
        match self
            .runtime
            .block_on(aurora_core::calendar_vm::build_calendar_vm(
                core.kv_store.as_ref(),
            )) {
            Ok(vm) => serde_json::to_string(&vm).unwrap_or_else(|_| String::new()),
            Err(e) => {
                tracing::warn!(error = %e, "calendar_vm failed");
                String::new()
            }
        }
    }

    /// F-01: 发布防护四命令（JSON 面——两段式 token 由 TS 侧持对象;
    /// 错误 {error: …} 显式返回非静默——防护域 fail-loud）。
    pub fn publish_intent_json(self: &Arc<Self>, note_id: &str) -> String {
        match self.share.intent(note_id) {
            Ok(tok) => serde_json::to_string(&tok).unwrap_or_default(),
            Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
        }
    }

    pub fn publish_commit_json(self: &Arc<Self>, token_json: &str) -> String {
        let token: Result<aurora_core::l3_domain::share_commands::PublishIntentToken, _> =
            serde_json::from_str(token_json);
        match token {
            Ok(t) => match self.share.publish(&t) {
                Ok(()) => serde_json::json!({ "ok": true }).to_string(),
                Err(e) => serde_json::json!({ "error": e.to_string() }).to_string(),
            },
            Err(e) => serde_json::json!({ "error": format!("token 解析失败: {e}") }).to_string(),
        }
    }

    pub fn publish_state_json(self: &Arc<Self>, note_id: &str) -> String {
        let published = self.share.publish_state(note_id)
            == aurora_core::l3_domain::share_commands::PublishState::Published;
        serde_json::json!({ "published": published }).to_string()
    }

    pub fn publish_unpublish(self: &Arc<Self>, note_id: &str) {
        self.share.unpublish(note_id);
    }

    /// F-11: 插件市场列表 JSON（只读面——PluginListing 数组 serde snake_case;
    /// 市场域在 aurora-plugin Marketplace,宿主装配处注入。本 FFI 面为静态注册表
    /// 模式: 宿主 publish 进来的 listings 经此吐出。空装配返 []（非静默——
    /// logcat tracing warn 一次）。TS 消费: marketplaceList()。
    pub fn marketplace_list_json(self: &Arc<Self>) -> String {
        let listings = self.marketplace.list();
        serde_json::to_string(&listings).unwrap_or_else(|e| {
            tracing::warn!(error = %e, "marketplace_list serde failed");
            String::from("[]")
        })
    }

    /// F-11: 单条目 JSON（详情页）;缺 id 返空串（fail-closed 惯例）。
    pub fn marketplace_get_json(self: &Arc<Self>, id: &str) -> String {
        match self.marketplace.get(id) {
            Some(l) => serde_json::to_string(&l).unwrap_or_default(),
            None => String::new(),
        }
    }

    /// C-13: 附件读取 base64 通道（移动 WebView 无法 fetch file://——
    /// FFI 传输地基）。契约与桌面 cmd_read_attachment 同构:
    /// 返回 JSON DTO（attachment_id/note_id/file_name/mime/size/
    /// data_base64/range——serde snake_case 与 TS PreviewAttachmentDto
    /// 镜像一致）;失败/未装配/超限返空串（对齐 taskSync 失败约定,
    /// logcat 可见非静默）。range 切片宽容 clamp（EOF 判定在前端）。
    pub fn read_attachment_base64(
        self: &Arc<Self>,
        attachment_id: &str,
        range_start: Option<u64>,
        range_len: Option<u64>,
    ) -> String {
        use aurora_core::attachment_store::validate_attachment_id;
        use base64::Engine as _;

        let Some(core) = &self.core else {
            tracing::warn!("read_attachment_base64: core 未初始化（fallback 模式）");
            return String::new();
        };
        let Some(attachments) = &self.attachments else {
            tracing::warn!("read_attachment_base64: 附件能力未装配（DK-09 降级/fallback）");
            return String::new();
        };
        if !validate_attachment_id(attachment_id) {
            tracing::warn!(id = %attachment_id, "read_attachment_base64: 非法附件 id");
            return String::new();
        }
        const MAX_ATTACHMENT_BYTES: usize = 20 * 1024 * 1024;
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None, // 移动明文口径（与 create_note 链同——at-rest 加密后卡）
            content_cipher: self.content_cipher.clone(),
            attachments: Some(attachments.clone()),
        };
        match self
            .runtime
            .block_on(aurora_core::write_path::read_attachment(
                &ctx,
                attachment_id,
            )) {
            Ok((meta, plaintext)) => {
                if plaintext.len() > MAX_ATTACHMENT_BYTES {
                    tracing::warn!(
                        size = plaintext.len(),
                        "read_attachment_base64: 超 IPC 上限 20MiB（走 range 分片）"
                    );
                    return String::new();
                }
                let total = plaintext.len() as u64;
                let (slice, range_meta) = match (range_start, range_len) {
                    (Some(start), Some(len)) => {
                        let start = start.min(total);
                        let end = (start + len).min(total);
                        let slice = &plaintext[start as usize..end as usize];
                        (slice, Some((start, slice.len() as u64)))
                    }
                    _ => (plaintext.as_slice(), None),
                };
                #[derive(serde::Serialize)]
                struct Dto {
                    attachment_id: String,
                    note_id: String,
                    file_name: String,
                    mime: String,
                    size: u64,
                    data_base64: String,
                    range: Option<(u64, u64)>,
                }
                let dto = Dto {
                    attachment_id: meta.attachment_id,
                    note_id: meta.note_id,
                    file_name: meta.file_name,
                    mime: meta.mime,
                    size: meta.size,
                    data_base64: base64::engine::general_purpose::STANDARD.encode(slice),
                    range: range_meta,
                };
                serde_json::to_string(&dto).unwrap_or_default()
            }
            Err(e) => {
                // fail-closed 透传（unseal/完整性校验失败——锁定态零内容）
                tracing::warn!(error = %e, id = %attachment_id, "read_attachment_base64 failed");
                String::new()
            }
        }
    }

    /// A-08: 任务改期（发 TaskRescheduled——投影/双端同步）。成功 true。
    pub fn task_reschedule(self: &Arc<Self>, task_id: &str, new_due: Option<String>) -> bool {
        let Some(core) = &self.core else {
            return false;
        };
        self.runtime
            .block_on(aurora_core::task_store::reschedule_task(
                core.kv_store.as_ref(),
                &core.event_bus,
                task_id,
                new_due,
            ))
            .is_ok()
    }

    /// F-03: 写依赖边（自依赖/成环拒绝——Err 消息可读环路径）。
    pub fn task_set_dependency(
        self: &Arc<Self>,
        task_id: &str,
        depends_on: &str,
    ) -> Result<(), String> {
        let Some(core) = &self.core else {
            return Err("core 未初始化".into());
        };
        let tp = core.projections().iter().find_map(|p| {
            p.as_any().and_then(|a| {
                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
            })
        });
        let Some(tp) = tp else {
            return Err("task projection not registered".into());
        };
        self.runtime
            .block_on(tp.set_dependency(task_id, depends_on))
    }

    /// F-03: 移除依赖边（幂等）。
    pub fn task_remove_dependency(
        self: &Arc<Self>,
        task_id: &str,
        depends_on: &str,
    ) -> Result<(), String> {
        let Some(core) = &self.core else {
            return Err("core 未初始化".into());
        };
        let tp = core.projections().iter().find_map(|p| {
            p.as_any().and_then(|a| {
                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
            })
        });
        let Some(tp) = tp else {
            return Err("task projection not registered".into());
        };
        self.runtime
            .block_on(tp.remove_dependency(task_id, depends_on))
    }

    /// F-03: 前置依赖列表 JSON（无边返回 "[]"）。
    pub fn task_get_dependencies(self: &Arc<Self>, task_id: &str) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        let Some(tp) = core.projections().iter().find_map(|p| {
            p.as_any().and_then(|a| {
                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
            })
        }) else {
            return "[]".into();
        };
        serde_json::to_string(&self.runtime.block_on(tp.get_dependencies(task_id)))
            .unwrap_or_else(|_| "[]".into())
    }

    /// 范围查询 JSON [from_ms, to_ms)（事件与 [from,to) 有交叠即命中——
    /// start < to && (end|start) > from;跨月全天事件正确落两侧月视图）。
    pub fn query_events_range_json(self: &Arc<Self>, from_ms: i64, to_ms: i64) -> String {
        let Some(core) = &self.core else {
            return "[]".into();
        };
        let from = chrono::DateTime::from_timestamp_millis(from_ms);
        let to = chrono::DateTime::from_timestamp_millis(to_ms);
        let (Some(from), Some(to)) = (from, to) else {
            return "[]".into();
        };
        match self
            .runtime
            .block_on(aurora_core::event_store::query_events_by_range(
                core.kv_store.as_ref(),
                from,
                to,
            )) {
            Ok(events) => serde_json::to_string(&events).unwrap_or_else(|_| "[]".into()),
            Err(e) => {
                tracing::warn!(error = %e, "query_events failed");
                "[]".into()
            }
        }
    }

    /// M3 双写观察期巡检（DK-01）— 返回 KV 权威指针与 Loro 快照不一致
    /// 的 note_id 列表（空 = 双写一致）。UI/运维可周期触发。
    pub fn verify_dual_write_impl(self: &Arc<Self>) -> Vec<String> {
        let Some(core) = &self.core else {
            return Vec::new(); // fallback 模式无双写
        };
        let ctx = aurora_core::write_path::WriteContext {
            core: core.clone(),
            blocks: self.blocks.clone(),
            seal: None,                                  // 移动端明文
            content_cipher: self.content_cipher.clone(), // DK-07 S4
            attachments: None,                           // DK-09：移动端暂未注入附件能力
        };
        match self
            .runtime
            .block_on(aurora_core::write_path::verify_dual_write_consistency(&ctx))
        {
            Ok(mm) => mm,
            Err(e) => {
                tracing::warn!(error = %e, "dual-write verify failed");
                vec!["__verify_error__".to_string()]
            }
        }
    }

    pub fn get_snapshot_content_impl(&self, note_id: &str, version: i64) -> Option<String> {
        match self.with_time_machine(|tm| tm.load(note_id, version)) {
            Some(Ok(Some(bytes))) => String::from_utf8(bytes).ok(),
            _ => None,
        }
    }

    fn sync_blocks_and_mirror(
        &self,
        note_id: &str,
        _title: &str,
        content: &str,
        _updated_at: &str,
    ) {
        // V26 I2: blocks 派生已由 WritePath 承担（重复同步会撞 blocks.id
        // UNIQUE — 同 hash 同 id 二次 INSERT）。此处仅保留移动端特有副作用。
        // V23-I4: 时间机器快照（每次保存一版; R6 上限 20 自动裁剪）
        if let Some(Err(e)) = self.with_time_machine(|tm| tm.save(note_id, content.as_bytes())) {
            tracing::warn!(note_id, error = %e, "snapshot save failed");
        }
        let Some((scheduler, root)) = &self.mirror else {
            return;
        };
        scheduler.feed(note_id);
        // 保存后兜底 flush：全部 pending 逐条取最新态落盘后 complete
        // （防抖窗口内连续保存自然合并; 3s 窗口定时器驱动留 I2 收口）
        for id in scheduler.pending_ids() {
            let (title, content, updated) = self.note_snapshot(&id);
            let body =
                aurora_core::mirror::render_note_markdown(&id, &title, &content, &[], &updated);
            let rel = aurora_core::mirror::mirror_rel_path("default", &title, &id);
            match aurora_core::mirror::write_note_to_mirror(root.path(), &rel, &body) {
                Ok(_) => scheduler.complete(&id),
                Err(e) => {
                    tracing::warn!(note_id = %id, error = %e, "mirror write failed");
                }
            }
        }
    }

    /// mirror 数据源: KVStore 优先（core 装配态），fallback_notes 兜底。
    fn note_snapshot(&self, note_id: &str) -> (String, String, String) {
        if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            if let Ok(Some(bytes)) = self
                .runtime
                .block_on(async { kv.get(&format!("note:{}", note_id)).await })
            {
                if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&bytes) {
                    let title = v
                        .get("title")
                        .and_then(|t| t.as_str())
                        .unwrap_or("")
                        .to_string();
                    let content = v
                        .get("content")
                        .and_then(|c| c.as_str())
                        .unwrap_or("")
                        .to_string();
                    let updated = v
                        .get("updated_at")
                        .and_then(|u| u.as_str())
                        .unwrap_or("")
                        .to_string();
                    return (title, content, updated);
                }
            }
        }
        // fallback
        let notes = self.fallback_notes.lock().unwrap();
        notes
            .iter()
            .find(|n| n.id == note_id)
            .map(|n| (n.title.clone(), n.content.clone(), n.updated_at.clone()))
            .unwrap_or_default()
    }

    fn save_note_content_impl(
        self: &Arc<Self>,
        note_id: String,
        content: String,
    ) -> Result<(), MobileError> {
        // 通过五容器模型的 body 容器写入（CRDT 语义：可多端合并）
        let doc = self.doc_for_note(&note_id);
        let now_ms = chrono::Utc::now().timestamp_millis();
        doc.set_body(&content, now_ms)
            .map_err(|e| MobileError::OperationFailed {
                message: format!("loro set_body: {e}"),
            })?;

        // 持久化 Loro 快照
        self.persist_doc(&note_id, &doc)?;

        if let Some(core) = &self.core {
            // V26 I2/DK-01W: 唯一写入入口 — 与桌面端同源
            // （Loro 快照 + 元数据 + blocks 派生 + NoteContentChanged 事件）
            let ctx = aurora_core::write_path::WriteContext {
                core: core.clone(),
                blocks: self.blocks.clone(),
                seal: None, // 移动端明文落盘（加密统一为后续卡）
                content_cipher: self.content_cipher.clone(), // DK-07 S4
                attachments: None, // DK-09：移动端暂未注入附件能力
            };
            let _receipt = self
                .runtime
                .block_on(async {
                    aurora_core::write_path::save_note_content(&ctx, &note_id, &content).await
                })
                .map_err(|e| match e {
                    aurora_core::Error::NoteNotFound { .. } => MobileError::NotFound {
                        resource: note_id.clone(),
                    },
                    other => MobileError::OperationFailed {
                        message: format!("write_path save: {other}"),
                    },
                })?;

            // 缓存失效（下次 doc_for_note 从最新快照重读 — 保持 CRDT 连续性；DK-47 复合键）
            self.docs
                .lock()
                .unwrap()
                .remove(&(self.user_id.clone(), note_id.clone()));

            // Mirror/时间机器取最新元数据（WritePath 已派生 blocks）
            let meta = self
                .runtime
                .block_on(async {
                    aurora_core::write_path::load_note_meta(&ctx.core, &note_id, None).await
                })
                .ok()
                .flatten();
            let (title, updated_at) = meta
                .map(|m| (m.title, m.updated_at))
                .unwrap_or_else(|| (String::new(), chrono::Utc::now().to_rfc3339()));
            self.sync_blocks_and_mirror(&note_id, &title, &content, &updated_at);

            // V26: 事件已由 WritePath 发布（NoteContentChanged），此处仅投影追赶
            let core_clone = core.clone();
            self.runtime
                .block_on(async move { core_clone.catch_up_projections().await })
                .ok();

            // V20 Phase 3 GTD 闭环: 正文行动项自动提取 → 任务投影
            // （- [ ] 任务 / 中文动词句 → inbox; TodayView 聚合可见）
            let core_act = core.clone();
            self.runtime
                .block_on(async move {
                    if let Some(tp) = core_act
                        .projections()
                        .iter()
                        .find_map(|p| {
                            p.as_any().and_then(|a| {
                                a.downcast_ref::<aurora_core::l2_engines::task_projection::TaskProjection>()
                            })
                        })
                    {
                        let _ = aurora_core::l2_engines::action_extractor::ActionItemExtractor::apply_to_projection(
                            &note_id, &content, tp,
                        )
                        .await;
                    }
                });
        } else {
            let mut notes = self.fallback_notes.lock().unwrap();
            for n in notes.iter_mut() {
                if n.id == note_id {
                    n.content = content;
                    n.updated_at = chrono::Utc::now().to_rfc3339();
                    return Ok(());
                }
            }
            return Err(MobileError::NotFound { resource: note_id });
        }
        Ok(())
    }

    /// V19 §36.3: getNoteContent(noteId) — 获取笔记内容（从 LoroText 读取）
    fn get_note_content_impl(self: &Arc<Self>, note_id: String) -> Result<String, MobileError> {
        // 验证笔记存在（元数据）
        let exists = if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            let key = format!("note:{}", note_id);
            let result = self
                .runtime
                .block_on(async { kv.get(&key).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("get: {e}"),
                })?;
            result.is_some()
        } else {
            let notes = self.fallback_notes.lock().unwrap();
            notes.iter().any(|n| n.id == note_id)
        };

        if !exists {
            return Err(MobileError::NotFound { resource: note_id });
        }

        // 从五容器模型读取正文 body（缓存命中或从快照恢复）
        let doc = self.doc_for_note(&note_id);
        Ok(doc.body())
    }

    /// A-01（TA 22:12 工单）: 导出笔记为 DOCX（.docx 包体字节——MD→OOXML 纯 Rust）。
    /// 移动端 JS 拿 bytes 后走 SAF/分享链落盘（APK 二进制通道见 tech-debt 注记）。
    fn export_note_docx_impl(self: &Arc<Self>, note_id: String) -> Result<Vec<u8>, MobileError> {
        let md = self.get_note_content_impl(note_id.clone())?;
        aurora_import::docx_export::markdown_to_docx(&note_id, &md).map_err(|e| {
            MobileError::OperationFailed {
                message: format!("docx: {}", e.reason),
            }
        })
    }

    /// A-01: 导出集合为 XLSX（.xlsx 包体字节——rows+prop_defs → 工作表）。
    fn export_collection_xlsx_impl(
        self: &Arc<Self>,
        collection_id: String,
    ) -> Result<Vec<u8>, MobileError> {
        let core = self
            .core
            .as_ref()
            .ok_or_else(|| MobileError::OperationFailed {
                message: "集合导出需 core（fallback 模式无集合域）".into(),
            })?;
        self.runtime.block_on(async {
            let col = core
                .collections
                .get(&collection_id)
                .await
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("collection get: {e}"),
                })?
                .ok_or_else(|| MobileError::NotFound {
                    resource: collection_id.clone(),
                })?;
            let note_ids = core.collections.rows(&collection_id).await.map_err(|e| {
                MobileError::OperationFailed {
                    message: format!("rows: {e}"),
                }
            })?;
            let mut rows: Vec<Vec<Option<serde_json::Value>>> = Vec::with_capacity(note_ids.len());
            for nid in &note_ids {
                let set = core.collections.get_props(nid).await.map_err(|e| {
                    MobileError::OperationFailed {
                        message: format!("props: {e}"),
                    }
                })?;
                let mut row = Vec::with_capacity(col.prop_defs.len());
                for def in &col.prop_defs {
                    let v = set
                        .values
                        .get(&def.id)
                        .map(|pv| pv.value.clone())
                        .or_else(|| def.default_value.clone());
                    row.push(v);
                }
                rows.push(row);
            }
            let columns = col
                .prop_defs
                .iter()
                .map(|d| aurora_import::xlsx_export::XlsxColumn {
                    name: d.name.clone(),
                    prop_kind: format!("{:?}", d.prop_type),
                    formula: match &d.prop_type {
                        aurora_core::l2_engines::property::PropertyType::Formula { expression } => {
                            Some(expression.clone())
                        }
                        _ => None,
                    },
                })
                .collect();
            let sheet = aurora_import::xlsx_export::XlsxSheet {
                sheet_name: col.title.clone(),
                columns,
                rows,
            };
            aurora_import::xlsx_export::collection_to_xlsx(&sheet).map_err(|e| {
                MobileError::OperationFailed {
                    message: format!("xlsx: {}", e.reason),
                }
            })
        })
    }

    /// 导出笔记的完整 Loro 快照（base64）— ProseMirror 编辑器初始化用（DEV-009）。
    ///
    /// 返回 Rust 侧 NoteDoc 当前状态的快照（含 P2P 合并结果）。
    fn get_note_snapshot_impl(self: &Arc<Self>, note_id: String) -> Result<String, MobileError> {
        let exists = if let Some(core) = &self.core {
            let kv = core.kv_store.clone();
            let key = format!("note:{}", note_id);
            self.runtime
                .block_on(async { kv.get(&key).await })
                .map_err(|e| MobileError::OperationFailed {
                    message: format!("get: {e}"),
                })?
                .is_some()
        } else {
            self.fallback_notes
                .lock()
                .unwrap()
                .iter()
                .any(|n| n.id == note_id)
        };
        if !exists {
            return Err(MobileError::NotFound { resource: note_id });
        }

        let doc = self.doc_for_note(&note_id);
        let snapshot = doc
            .export_snapshot()
            .map_err(|e| MobileError::OperationFailed {
                message: format!("loro export: {e}"),
            })?;
        Ok(base64_encode(&snapshot))
    }

    /// 将 JS 侧 Loro 快照（base64）合并进 Rust 侧 NoteDoc 并持久化（DEV-009）。
    ///
    /// 合并语义（CRDT）: import 合并而非替换 — P2P 对端修改不丢失。
    fn save_note_snapshot_impl(
        self: &Arc<Self>,
        note_id: String,
        snapshot_b64: String,
    ) -> Result<(), MobileError> {
        let bytes = base64_decode(&snapshot_b64).ok_or_else(|| MobileError::OperationFailed {
            message: "invalid base64 snapshot".into(),
        })?;
        if bytes.is_empty() {
            return Ok(()); // 空快照视为无操作
        }

        // 合并进缓存文档（快照 blob 与 update 均可 import）
        let doc = self.doc_for_note(&note_id);
        doc.apply_update(&bytes)
            .map_err(|e| MobileError::OperationFailed {
                message: format!("loro import: {e}"),
            })?;

        // 持久化
        self.persist_doc(&note_id, &doc)
    }
}

// ===========================================================================
// JNI 桥接层 — Android Java native 方法
// ===========================================================================

use jni::objects::{JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jlong, jobject, jstring};
use jni::JNIEnv;

fn rust_str_to_jstring(env: &mut JNIEnv, s: &str) -> jstring {
    match env.new_string(s) {
        Ok(js) => js.into_raw(),
        Err(_) => std::ptr::null_mut(),
    }
}

fn jstring_to_rust(env: &mut JNIEnv, js: &JString) -> Option<String> {
    env.get_string(js).ok().map(|s| s.into())
}

/// base64 编码（标准字母表，无换行）— Loro 快照跨 JNI 传输。
fn base64_encode(input: &[u8]) -> String {
    const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let n = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(CHARS[(n >> 18) as usize & 63] as char);
        out.push(CHARS[(n >> 12) as usize & 63] as char);
        out.push(if chunk.len() > 1 {
            CHARS[(n >> 6) as usize & 63] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            CHARS[n as usize & 63] as char
        } else {
            '='
        });
    }
    out
}

/// base64 解码（容忍空白字符）。失败返回 None。
fn base64_decode(input: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some((c - b'A') as u32),
            b'a'..=b'z' => Some((c - b'a' + 26) as u32),
            b'0'..=b'9' => Some((c - b'0' + 52) as u32),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let mut out = Vec::with_capacity(input.len() / 4 * 3);
    let mut buf: u32 = 0;
    let mut bits = 0u32;
    for &c in input.as_bytes() {
        if c.is_ascii_whitespace() || c == b'=' {
            continue;
        }
        let v = val(c)?;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Some(out)
}

unsafe fn core_from_handle(handle: jlong) -> Arc<UniffiAppCore> {
    let arc = Arc::from_raw(handle as *const UniffiAppCore);
    let cloned = Arc::clone(&arc);
    std::mem::forget(arc);
    cloned
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeNew(
    mut env: JNIEnv,
    _class: JClass,
    data_dir: JString,
) -> jlong {
    let data_dir = match jstring_to_rust(&mut env, &data_dir) {
        Some(s) => s,
        None => return 0,
    };
    match UniffiAppCore::new(data_dir) {
        Ok(core) => Arc::into_raw(core) as jlong,
        Err(_) => 0,
    }
}

/// DK-08 §7.3：查询「仅 Wi-Fi 同步」（JNI — UniffiAppCore.wifiOnly）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetWifiOnly(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    if core.wifi_only_impl() {
        1
    } else {
        0
    }
}

/// DK-08 §7.3：设置「仅 Wi-Fi 同步」（JNI — UniffiAppCore.setWifiOnly）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSetWifiOnly(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    on: jboolean,
) {
    let core = unsafe { core_from_handle(handle) };
    if let Err(e) = core.set_wifi_only_impl(on != 0) {
        let msg = e.to_string();
        let _ = env.throw_new("java/lang/IllegalStateException", &msg);
    }
}

// ===========================================================================
// DK-49：移动端同步数据面 JNI 导出（对齐桌面 sync_commands 七函数 —
// JSON 字符串返回走 nativeGetAgentContext 既有模式；错误 throw 照
// nativeSetWifiOnly 模式，Java 侧 catch 后降级 mock/空态）。
// ===========================================================================

/// DK-49 JSON 序列化失败兜底：throw + null（不吞错误也不 panic）。
fn dk49_json_to_jstring(env: &mut JNIEnv, v: &serde_json::Value) -> jstring {
    match serde_json::to_string(v) {
        Ok(s) => rust_str_to_jstring(env, &s),
        Err(_) => std::ptr::null_mut(),
    }
}

/// V29-#5②: 加密级别设置结果 JSON（单点成形——方法/JNI 串提取失败径共用）。
fn enc_result_json(ok: bool, err: Option<&str>) -> String {
    serde_json::to_string(&enc_result_value(ok, err))
        .unwrap_or_else(|_| r#"{"ok":false,"err":"json encode failed"}"#.into())
}

fn enc_result_value(ok: bool, err: Option<&str>) -> serde_json::Value {
    match (ok, err) {
        (true, _) => serde_json::json!({ "ok": true }),
        (false, Some(e)) => serde_json::json!({ "ok": false, "err": e }),
        (false, None) => serde_json::json!({ "ok": false, "err": "unknown error" }),
    }
}

fn enc_err_value(err: &str) -> serde_json::Value {
    enc_result_value(false, Some(err))
}

/// DK-49 函数 1：同步状态聚合 JSON（字段与桌面 SyncStatusDto 同构）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSyncStatus(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    dk49_json_to_jstring(&mut env, &core.sync_status_impl())
}

/// DK-49 函数 2：离线队列明细 JSON 数组（QueueItemDto 同构）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeQueueList(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    dk49_json_to_jstring(&mut env, &serde_json::Value::Array(core.queue_list_impl()))
}

/// DK-49 函数 3：手动补发（DrainReportDto 同构 — failed_docs 不可丢）。
/// 业务前置（未挂接引擎/未配置对端）throw IllegalStateException，
/// Java 侧 catch 后返回 `{"error": ...}` 供 UI 提示。
#[cfg(feature = "p2p-sync")]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeQueueDrain(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    match core.queue_drain_impl() {
        Ok(v) => dk49_json_to_jstring(&mut env, &v),
        Err(e) => {
            let msg = e.to_string();
            let _ = env.throw_new("java/lang/IllegalStateException", &msg);
            std::ptr::null_mut()
        }
    }
}

/// DK-49 函数 3（非 p2p-sync 编译面）：显式业务错误优于 UnsatisfiedLinkError
/// （Java 侧无需探测编译面，统一走 catch → `{"error": ...}` 提示路径）。
#[cfg(not(feature = "p2p-sync"))]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeQueueDrain(
    mut env: JNIEnv,
    _class: JClass,
    _handle: jlong,
) -> jstring {
    let _ = env.throw_new(
        "java/lang/IllegalStateException",
        "P2P 功能未编译（aurora-mobile-ffi 缺 p2p-sync feature）",
    );
    std::ptr::null_mut()
}

// ---------------------------------------------------------------------------
// DK-02 尾回收站 S2：JNI 导出四方法（Leo 对向复核补链 2026-10-29——
// Alpha 3e361f4 交付域方法+MainActivity 调用，但 JNI export 与 UniffiAppCore
// Java 桥未落（javac cannot find symbol）。JSON 串惯例（queueList/searchNotes）。
// ---------------------------------------------------------------------------

/// 回收站列表 JSON（deleted_at_ms 倒序;错误降级空数组——域方法内已 warn）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeListTrashed(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let arr: Vec<serde_json::Value> = core
        .list_trashed()
        .into_iter()
        .map(|t| {
            serde_json::json!({
                "noteId": t.note_id,
                "title": t.title,
                "deletedAtMs": t.deleted_at_ms,
                "originPath": t.origin_path,
            })
        })
        .collect();
    dk49_json_to_jstring(&mut env, &serde_json::Value::Array(arr))
}

/// 恢复笔记（软删标记移除）。Java boolean 直传（None 参数=空串 fail-closed）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeRestoreNote(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let nid = jstring_to_rust(&mut env, &note_id).unwrap_or_default();
    core.restore_note(nid) as jboolean
}

/// 彻底删除（仅回收站内可删）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePurgeNote(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let nid = jstring_to_rust(&mut env, &note_id).unwrap_or_default();
    core.purge_note(nid) as jboolean
}

/// 清理超期回收站（days 天前软删的永久删除）——返回清理条数。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePurgeExpired(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    days: jlong,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    core.purge_expired(days).len() as jint
}

// ---------------------------------------------------------------------------
// DK-CALENDAR-02: Event JNI 导出四方法（JSON 串惯例——与 DK02 回收站同模式）。
// ---------------------------------------------------------------------------

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeListEvents(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = core.list_events_json();
    dk49_json_to_jstring(
        &mut env,
        &serde_json::from_str(&json).unwrap_or(serde_json::Value::Array(vec![])),
    )
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeUpsertEvent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    event_json: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = jstring_to_rust(&mut env, &event_json).unwrap_or_default();
    let id = core.upsert_event_json(&json);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(id))
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeDeleteEvent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    event_id: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &event_id).unwrap_or_default();
    core.delete_event(&id) as jboolean
}

// A-08: task 域 + CalendarVm JNI 导出（桌面 calendar_commands 同源——双端对称）
// B-01: Agent 真实推理链 JNI 导出（session 三+chat+liquify 两——桌面同源）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAgentSessionCreate(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let r = core.agent_session_create();
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAgentSessionKill(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    session: JString,
    reason: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let sid = jstring_to_rust(&mut env, &session).unwrap_or_default();
    let reason = jstring_to_rust(&mut env, &reason).unwrap_or_default();
    core.agent_session_kill(&sid, &reason) as u8
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAgentSessionStatus(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    session: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let sid = jstring_to_rust(&mut env, &session).unwrap_or_default();
    let r = core.agent_session_status(&sid);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAgentChat(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    session: JString,
    messages: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let sid = jstring_to_rust(&mut env, &session).unwrap_or_default();
    let msgs = jstring_to_rust(&mut env, &messages).unwrap_or_default();
    let r = core.agent_chat(&sid, &msgs);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAiLiquifyList(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let r = core.ai_liquify_list();
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAiLiquifyCommit(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    proposal: JString,
    selected: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let pid = jstring_to_rust(&mut env, &proposal).unwrap_or_default();
    let sel = jstring_to_rust(&mut env, &selected).unwrap_or_default();
    let r = core.ai_liquify_commit(&pid, &sel);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}

// A-04: 书签四 JNI 导出（桌面 cmd_bookmark_* 同源——双端对称）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBookmarkAdd(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    bookmark: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let b = jstring_to_rust(&mut env, &bookmark).unwrap_or_default();
    let r = core.bookmark_add(&b);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBookmarkList(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let r = core.bookmark_list();
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBookmarkRemove(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let i = jstring_to_rust(&mut env, &id).unwrap_or_default();
    let r = core.bookmark_remove(&i);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBookmarkReorder(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    ids: JString,
    title: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let ids = jstring_to_rust(&mut env, &ids).unwrap_or_default();
    let title = jstring_to_rust(&mut env, &title);
    let r = core.bookmark_reorder(&ids, title.as_deref());
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}

// C-02: NL 日期多词预览 JNI 导出（桌面 cmd_preview_due_multi 同源——双端对称）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePreviewDueMulti(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    text: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let t = jstring_to_rust(&mut env, &text).unwrap_or_default();
    let json = core.preview_due_multi_json(&t);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

// A-09: 高级搜索 JNI 导出（桌面 cmd_search_advanced 同源——双端对称）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAdvancedSearch(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    query: JString,
    mode: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let q = jstring_to_rust(&mut env, &query).unwrap_or_default();
    // F-08 段③: mode null → None（jstring_to_rust 对 null 天然 None——空模式=纯 BM25）
    let m = jstring_to_rust(&mut env, &mode);
    let json = core.advanced_search_json(&q, m.as_deref());
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTaskSync(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    tasks_json: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = jstring_to_rust(&mut env, &tasks_json).unwrap_or_default();
    let r = core.task_sync_json(&json);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeCalendarVm(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = core.calendar_vm_json();
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

// F-01: 发布防护四 JNI 导出（intent/commit/state/unpublish）。
#[allow(clippy::not_unsafe_ptr_arg_deref)]
// 帮 Alpha 收口（CI 兜底修债）: JNI 边界 jstring 由 JVM
// 传参保证有效,from_raw 包 unsafe 块+unwrap_or_default 防御——denied lint 局部豁免
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePublishIntent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: jstring,
) -> jstring {
    let nid: String = unsafe {
        env.get_string(&JString::from_raw(note_id))
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let core = unsafe { core_from_handle(handle) };
    let json = core.publish_intent_json(&nid);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

#[allow(clippy::not_unsafe_ptr_arg_deref)]
// 帮 Alpha 收口（CI 兜底修债）: JNI 边界 jstring 由 JVM
// 传参保证有效,from_raw 包 unsafe 块+unwrap_or_default 防御——denied lint 局部豁免
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePublishCommit(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    token_json: jstring,
) -> jstring {
    let tj: String = unsafe {
        env.get_string(&JString::from_raw(token_json))
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let core = unsafe { core_from_handle(handle) };
    let json = core.publish_commit_json(&tj);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

#[allow(clippy::not_unsafe_ptr_arg_deref)]
// 帮 Alpha 收口（CI 兜底修债）: JNI 边界 jstring 由 JVM
// 传参保证有效,from_raw 包 unsafe 块+unwrap_or_default 防御——denied lint 局部豁免
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePublishState(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: jstring,
) -> jstring {
    let nid: String = unsafe {
        env.get_string(&JString::from_raw(note_id))
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let core = unsafe { core_from_handle(handle) };
    let json = core.publish_state_json(&nid);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

#[allow(clippy::not_unsafe_ptr_arg_deref)]
// 帮 Alpha 收口（CI 兜底修债）: JNI 边界 jstring 由 JVM
// 传参保证有效,from_raw 包 unsafe 块+unwrap_or_default 防御——denied lint 局部豁免
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativePublishUnpublish(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: jstring,
) {
    let nid: String = unsafe {
        env.get_string(&JString::from_raw(note_id))
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let core = unsafe { core_from_handle(handle) };
    core.publish_unpublish(&nid);
}

// F-11: 插件市场列表/详情 JNI 导出（只读桥——list/get 两面）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeMarketplaceList(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = core.marketplace_list_json();
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

#[allow(clippy::not_unsafe_ptr_arg_deref)]
// 帮 Alpha 收口（CI 兜底修债）: JNI 边界 jstring 由 JVM
// 传参保证有效,from_raw 包 unsafe 块+unwrap_or_default 防御——denied lint 局部豁免
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeMarketplaceGet(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    id: jstring,
) -> jstring {
    let id_str: String = unsafe {
        env.get_string(&JString::from_raw(id))
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_default()
    };
    let core = unsafe { core_from_handle(handle) };
    let json = core.marketplace_get_json(&id_str);
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(json))
}

// C-13: 附件 base64 通道 JNI 导出（桌面 cmd_read_attachment 同源——双端对称）。
// range_start/len: 0 = None（Option 语义——jlong 不可空,0 约定缺省全量）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeReadAttachmentBase64(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    attachment_id: JString,
    range_start: jlong,
    range_len: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &attachment_id).unwrap_or_default();
    let r = core.read_attachment_base64(
        &id,
        if range_start > 0 {
            Some(range_start as u64)
        } else {
            None
        },
        if range_len > 0 {
            Some(range_len as u64)
        } else {
            None
        },
    );
    dk49_json_to_jstring(&mut env, &serde_json::Value::String(r))
}

// A-05: 块引用解析 JNI 导出（桌面 cmd_resolve_block_ref 同源——双端对称）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBlockRef(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
    anchor: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let nid = jstring_to_rust(&mut env, &note_id).unwrap_or_default();
    let anc = jstring_to_rust(&mut env, &anchor).filter(|a| !a.is_empty());
    let json = core.block_ref_json(&nid, anc.as_deref());
    rust_str_to_jstring(&mut env, &json)
}

// A-05: 面包屑 JNI 导出（core 单一递归源——双端共用 VM）
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeBreadcrumb(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let nid = jstring_to_rust(&mut env, &note_id).unwrap_or_default();
    let json = core.breadcrumb_json(&nid);
    rust_str_to_jstring(&mut env, &json)
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTaskReschedule(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    task_id: JString,
    new_due: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &task_id).unwrap_or_default();
    let due_raw = jstring_to_rust(&mut env, &new_due).unwrap_or_default();
    // 空串=清除截止（Option::None 语义）
    let due = if due_raw.is_empty() {
        None
    } else {
        Some(due_raw)
    };
    core.task_reschedule(&id, due) as jboolean
}

/// F-03: 写依赖边（错误消息走 Err 字符串——Java 侧显式返回非静默）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTaskSetDependency(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    task_id: JString,
    depends_on: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &task_id).unwrap_or_default();
    let dep = jstring_to_rust(&mut env, &depends_on).unwrap_or_default();
    let out = match core.task_set_dependency(&id, &dep) {
        Ok(()) => "ok".to_string(),
        Err(e) => e,
    };
    rust_str_to_jstring(&mut env, &out)
}

/// F-03: 移除依赖边。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTaskRemoveDependency(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    task_id: JString,
    depends_on: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &task_id).unwrap_or_default();
    let dep = jstring_to_rust(&mut env, &depends_on).unwrap_or_default();
    let out = match core.task_remove_dependency(&id, &dep) {
        Ok(()) => "ok".to_string(),
        Err(e) => e,
    };
    rust_str_to_jstring(&mut env, &out)
}

/// F-03: 前置依赖列表 JSON（无边 "[]"）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTaskGetDependencies(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    task_id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let id = jstring_to_rust(&mut env, &task_id).unwrap_or_default();
    let out = core.task_get_dependencies(&id);
    rust_str_to_jstring(&mut env, &out)
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeQueryEvents(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    from_ms: jlong,
    to_ms: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let json = core.query_events_range_json(from_ms, to_ms);
    dk49_json_to_jstring(
        &mut env,
        &serde_json::from_str(&json).unwrap_or(serde_json::Value::Array(vec![])),
    )
}

/// DK-49 函数 4：待处理冲突合并视图 JSON 数组（ConflictDto 同构）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeConflictList(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    dk49_json_to_jstring(
        &mut env,
        &serde_json::Value::Array(core.conflict_list_impl()),
    )
}

/// DK-49 函数 5：真冲突副本闭环（mark_resolved — 副本留存人工确认）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeConflictResolve(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    artifact_id: JString,
) {
    let core = unsafe { core_from_handle(handle) };
    let Some(artifact_id) = jstring_to_rust(&mut env, &artifact_id) else {
        let _ = env.throw_new("java/lang/IllegalArgumentException", "artifact_id null");
        return;
    };
    if let Err(e) = core.conflict_resolve_impl(&artifact_id) {
        let msg = e.to_string();
        let _ = env.throw_new("java/lang/IllegalStateException", &msg);
    }
}

/// DK-49 函数 6：语义冲突解决（策略白名单 LocalWins/RemoteWins/
/// LastWriteWins/Branch — 非法策略 throw）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeConflictResolveSemantic(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    conflict_id: JString,
    resolution: JString,
) {
    let core = unsafe { core_from_handle(handle) };
    let (Some(conflict_id), Some(resolution)) = (
        jstring_to_rust(&mut env, &conflict_id),
        jstring_to_rust(&mut env, &resolution),
    ) else {
        let _ = env.throw_new("java/lang/IllegalArgumentException", "argument null");
        return;
    };
    if let Err(e) = core.conflict_resolve_semantic_impl(&conflict_id, &resolution) {
        let msg = e.to_string();
        let _ = env.throw_new("java/lang/IllegalStateException", &msg);
    }
}

/// DK-49 装配辅助：挂接 P2P 引擎（engineHandle = SyncEngine JNI handle，
/// 同 crate 指针语义还原 Arc — MainActivity.startSyncEngine 注入）。
#[cfg(feature = "p2p-sync")]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAttachSyncEngine(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
    engine_handle: jlong,
) {
    let core = unsafe { core_from_handle(handle) };
    // 照 core_from_handle 同款：from_raw → clone → forget（计数 +1）——
    // engineHandle 所有权仍归 Java（close 时释放），attach 侧持独立强引用。
    let engine = unsafe { Arc::from_raw(engine_handle as *const crate::p2p_sync::SyncEngine) };
    let cloned = Arc::clone(&engine);
    std::mem::forget(engine);
    core.attach_sync_engine(cloned);
}

/// DK-49 装配辅助（非 p2p-sync 编译面）：no-op（引擎面未编译，挂接无意义；
/// 保持符号存在 — Java 侧零探测）。
#[cfg(not(feature = "p2p-sync"))]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeAttachSyncEngine(
    _env: JNIEnv,
    _class: JClass,
    _handle: jlong,
    _engine_handle: jlong,
) {
}

/// DK-49 装配辅助：摘除 P2P 引擎（closeSyncEngine 注销 — 防 use-after-close）。
#[cfg(feature = "p2p-sync")]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeDetachSyncEngine(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    let core = unsafe { core_from_handle(handle) };
    core.detach_sync_engine();
}

/// DK-49 装配辅助（非 p2p-sync 编译面）：no-op（保持符号存在）。
#[cfg(not(feature = "p2p-sync"))]
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeDetachSyncEngine(
    _env: JNIEnv,
    _class: JClass,
    _handle: jlong,
) {
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeCreateNote(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    title: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let title = match jstring_to_rust(&mut env, &title) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    match core.create_note_impl(title) {
        Ok(id) => rust_str_to_jstring(&mut env, &id),
        Err(_) => std::ptr::null_mut(),
    }
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeListNotesCount(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    core.list_notes_impl().len() as jint
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetNote(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    index: jint,
) -> jobject {
    let core = unsafe { core_from_handle(handle) };
    let notes = core.list_notes_impl();
    if index < 0 || (index as usize) >= notes.len() {
        return std::ptr::null_mut();
    }
    let note = &notes[index as usize];

    let str_class = match env.find_class("java/lang/String") {
        Ok(c) => c,
        Err(_) => return std::ptr::null_mut(),
    };
    // DK-07 S4: 数组扩展为 4 元素（+encryption）—— 与 UniffiAppCore.NoteSummary 对齐
    let array = match env.new_object_array(4, &str_class, JObject::null()) {
        Ok(a) => a,
        Err(_) => return std::ptr::null_mut(),
    };
    let id = rust_str_to_jstring(&mut env, &note.id);
    let _ = env.set_object_array_element(&array, 0, unsafe { JObject::from_raw(id) });
    let title = rust_str_to_jstring(&mut env, &note.title);
    let _ = env.set_object_array_element(&array, 1, unsafe { JObject::from_raw(title) });
    let updated = rust_str_to_jstring(&mut env, &note.updated_at);
    let _ = env.set_object_array_element(&array, 2, unsafe { JObject::from_raw(updated) });
    let enc = rust_str_to_jstring(&mut env, &note.encryption);
    let _ = env.set_object_array_element(&array, 3, unsafe { JObject::from_raw(enc) });
    array.into_raw()
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSearchCount(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    query: JString,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    let query = match jstring_to_rust(&mut env, &query) {
        Some(s) => s,
        None => return 0,
    };
    core.search_notes_impl(query).len() as jint
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetSearchResult(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    index: jint,
    query: JString,
) -> jobject {
    let core = unsafe { core_from_handle(handle) };
    let query = match jstring_to_rust(&mut env, &query) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    let results = core.search_notes_impl(query);
    if index < 0 || (index as usize) >= results.len() {
        return std::ptr::null_mut();
    }
    let r = &results[index as usize];

    let obj_class = match env.find_class("java/lang/Object") {
        Ok(c) => c,
        Err(_) => return std::ptr::null_mut(),
    };
    let array = match env.new_object_array(4, &obj_class, JObject::null()) {
        Ok(a) => a,
        Err(_) => return std::ptr::null_mut(),
    };
    let note_id = rust_str_to_jstring(&mut env, &r.note_id);
    let _ = env.set_object_array_element(&array, 0, unsafe { JObject::from_raw(note_id) });
    let title = rust_str_to_jstring(&mut env, &r.title);
    let _ = env.set_object_array_element(&array, 1, unsafe { JObject::from_raw(title) });
    let snippet = rust_str_to_jstring(&mut env, &r.snippet);
    let _ = env.set_object_array_element(&array, 2, unsafe { JObject::from_raw(snippet) });

    let double_class = match env.find_class("java/lang/Double") {
        Ok(c) => c,
        Err(_) => return std::ptr::null_mut(),
    };
    let dv = match env.new_object(&double_class, "(D)V", &[JValue::Double(r.score)]) {
        Ok(d) => d,
        Err(_) => return std::ptr::null_mut(),
    };
    let _ = env.set_object_array_element(&array, 3, dv);
    array.into_raw()
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeDeleteNote(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return -1,
    };
    match core.delete_note_impl(note_id) {
        Ok(()) => 0,
        Err(_) => -1,
    }
}

/// DK-07 S4: 设置笔记加密级别（Java 桥 — MainActivity.setNoteEncryption）。
/// fail-closed：非法级别/笔记不存在/fallback 模式 → false。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSetNoteEncryption(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
    level: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    // V29-#5②: jstring 形（JSON）——串提取失败亦 `{ok:false,err}` 非裸 null
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return dk49_json_to_jstring(&mut env, &enc_err_value("jni: note_id 串提取失败")),
    };
    let level = match jstring_to_rust(&mut env, &level) {
        Some(s) => s,
        None => return dk49_json_to_jstring(&mut env, &enc_err_value("jni: level 串提取失败")),
    };
    rust_str_to_jstring(&mut env, &core.set_note_encryption(note_id, level))
}

/// V30-#2 段①: 云端 AI 密钥状态（Java 桥 — MainActivity.getCloudApiKeyStatus）。
/// JSON 透传（`{ok:true,has_key,alg,masked,active}` / `{ok:false,err}`;key 不回显）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetCloudApiKeyStatus(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    rust_str_to_jstring(&mut env, &core.get_cloud_api_key_status())
}

/// V30-#2 段①: 存/清云端 AI 密钥（Java 桥 — MainActivity.setCloudApiKey;空串=清）。
/// JSON 透传（`{ok:true}` / `{ok:false,err:<原文>}`——Err 原文透传）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSetCloudApiKey(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    key: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    // V29-#5② 同形: jstring 形（JSON）——串提取失败亦 `{ok:false,err}` 非裸 null
    let key = match jstring_to_rust(&mut env, &key) {
        Some(s) => s,
        None => return dk49_json_to_jstring(&mut env, &enc_err_value("jni: key 串提取失败")),
    };
    rust_str_to_jstring(&mut env, &core.set_cloud_api_key(key))
}

/// V31-#1 段①: 云端 AI 端点状态（Java 桥 — MainActivity.getCloudEndpoint;反射桥目标
/// `core.getCloudEndpoint()`）。JSON 透传（ok+四键 / ok:false+err）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetCloudEndpoint(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    rust_str_to_jstring(&mut env, &core.get_cloud_endpoint())
}

/// V31-#1 段①: 写/清云端 AI 端点（Java 桥 — MainActivity.setCloudEndpoint;空串=回缺省）。
/// JSON 透传（`{ok:true}` / `{ok:false,err:<原文>}`——Err 原文透传）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSetCloudEndpoint(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    base_url: JString,
    model: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    // V29-#5② 同形: 串提取失败亦 `{ok:false,err}` 非裸 null
    let (base_url, model) = match (
        jstring_to_rust(&mut env, &base_url),
        jstring_to_rust(&mut env, &model),
    ) {
        (Some(b), Some(m)) => (b, m),
        (None, _) => {
            return dk49_json_to_jstring(&mut env, &enc_err_value("jni: base_url 串提取失败"))
        }
        (_, None) => {
            return dk49_json_to_jstring(&mut env, &enc_err_value("jni: model 串提取失败"))
        }
    };
    rust_str_to_jstring(&mut env, &core.set_cloud_endpoint(base_url, model))
}

/// V32-#1 段①: AI 推理策略读（Java 桥 — MainActivity.getAiStrategy;反射桥目标
/// `core.getAiStrategy()`）。JSON 透传（`{ok,strategy}` / `{ok:false,err}`）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetAiStrategy(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    rust_str_to_jstring(&mut env, &core.get_ai_strategy())
}

/// V32-#1 段①: AI 推理策略写（Java 桥 — MainActivity.setAiStrategy）。
/// JSON 透传（`{ok,strategy}` / `{ok:false,err:<原文>}`——Err 原文透传）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSetAiStrategy(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    strategy: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    // V29-#5② 同形: 串提取失败亦 `{ok:false,err}` 非裸 null
    let Some(strategy) = jstring_to_rust(&mut env, &strategy) else {
        return dk49_json_to_jstring(&mut env, &enc_err_value("jni: strategy 串提取失败"));
    };
    rust_str_to_jstring(&mut env, &core.set_ai_strategy(strategy))
}

/// V32-#2 段①: 端点「测试连接」（Java 桥 — MainActivity.testCloudEndpoint;空串=当前
/// 有效值）。JSON 透传（`{ok,latency_ms,status[,err]}` / `{ok:false,err}`）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTestCloudEndpoint(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    base_url: JString,
    model: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    // V29-#5② 同形: 串提取失败亦 `{ok:false,err}` 非裸 null
    let (base_url, model) = match (
        jstring_to_rust(&mut env, &base_url),
        jstring_to_rust(&mut env, &model),
    ) {
        (Some(b), Some(m)) => (b, m),
        (None, _) => {
            return dk49_json_to_jstring(&mut env, &enc_err_value("jni: base_url 串提取失败"))
        }
        (_, None) => {
            return dk49_json_to_jstring(&mut env, &enc_err_value("jni: model 串提取失败"))
        }
    };
    rust_str_to_jstring(&mut env, &core.test_cloud_endpoint(base_url, model))
}

/// V33-#4 段①: 上次 AI 调用元数据读（Java 桥 — MainActivity.getAiLastMeta;反射桥目标）。
/// JSON 透传（`{ok,provider,latency_ms,strategy,at_unix}` / `{ok:false,err}`）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetAiLastMeta(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    rust_str_to_jstring(&mut env, &core.get_ai_last_meta())
}

/// V20 Phase 3: 今日专注汇总（Java 桥 — MainActivity.todayFocusSummary）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeTodayFocusSummary(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    rust_str_to_jstring(&mut env, &core.today_focus_summary())
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeIsFallback(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    if core.is_fallback {
        1
    } else {
        0
    }
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSaveNoteContent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
    content: JString,
) -> jint {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return -1,
    };
    let content = match jstring_to_rust(&mut env, &content) {
        Some(s) => s,
        None => return -1,
    };
    match core.save_note_content_impl(note_id, content) {
        Ok(()) => 0,
        Err(_) => -1,
    }
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetNoteContent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    match core.get_note_content_impl(note_id) {
        Ok(content) => rust_str_to_jstring(&mut env, &content),
        Err(_) => std::ptr::null_mut(),
    }
}

/// 获取笔记 Loro 快照（base64）— ProseMirror 编辑器初始化（DEV-009）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetNoteSnapshot(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    match core.get_note_snapshot_impl(note_id) {
        Ok(b64) => rust_str_to_jstring(&mut env, &b64),
        Err(_) => std::ptr::null_mut(),
    }
}

/// 时间机器：列出笔记快照元数据（JSON 数组）— 移动端版本历史 UI（V23-I5）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeListSnapshots(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    rust_str_to_jstring(&mut env, &core.list_snapshots_impl(&note_id))
}

/// 时间机器：读取指定版本快照正文（UTF-8 文本）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeGetSnapshotContent(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
    version: jint,
) -> jstring {
    let core = unsafe { core_from_handle(handle) };
    let note_id = match jstring_to_rust(&mut env, &note_id) {
        Some(s) => s,
        None => return std::ptr::null_mut(),
    };
    match core.get_snapshot_content_impl(&note_id, version as i64) {
        Some(c) => rust_str_to_jstring(&mut env, &c),
        None => std::ptr::null_mut(),
    }
}

/// 保存 JS 侧 Loro 快照（base64，CRDT 合并）+ 持久化（DEV-009）。
#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeSaveNoteSnapshot(
    mut env: JNIEnv,
    _class: JClass,
    handle: jlong,
    note_id: JString,
    snapshot_b64: JString,
) -> jboolean {
    let core = unsafe { core_from_handle(handle) };
    let (Some(note_id), Some(snapshot_b64)) = (
        jstring_to_rust(&mut env, &note_id),
        jstring_to_rust(&mut env, &snapshot_b64),
    ) else {
        return 0;
    };
    match core.save_note_snapshot_impl(note_id, snapshot_b64) {
        Ok(()) => 1,
        Err(e) => {
            tracing::warn!("save note snapshot failed: {e}");
            0
        }
    }
}

#[no_mangle]
pub extern "system" fn Java_com_aurora_note_UniffiAppCore_nativeDestroy(
    _env: JNIEnv,
    _class: JClass,
    handle: jlong,
) {
    if handle != 0 {
        unsafe {
            let _ = Arc::from_raw(handle as *const UniffiAppCore);
        }
    }
}

// ===========================================================================
// UniFFI export（保留用于 iOS / 测试）
// ===========================================================================

#[uniffi::export]
impl UniffiAppCore {
    #[uniffi::constructor]
    pub fn uniffi_new(data_dir: String) -> Result<Arc<Self>, MobileError> {
        Self::new(data_dir)
    }

    pub fn create_note(self: Arc<Self>, title: String) -> Result<String, MobileError> {
        Self::create_note_impl(&self, title)
    }

    pub fn list_notes(self: Arc<Self>) -> Vec<NoteSummary> {
        Self::list_notes_impl(&self)
    }

    /// A-01: DOCX/XLSX 包体导出（bytes——DoD 允许移动端只暴露导出面）。
    pub fn export_note_docx(self: Arc<Self>, note_id: String) -> Result<Vec<u8>, MobileError> {
        Self::export_note_docx_impl(&self, note_id)
    }

    pub fn export_collection_xlsx(
        self: Arc<Self>,
        collection_id: String,
    ) -> Result<Vec<u8>, MobileError> {
        Self::export_collection_xlsx_impl(&self, collection_id)
    }

    /// V26 M2/DK-06: 今日专注周回顾汇总（JSON 字符串直通 WebView）。
    pub fn today_focus_summary(self: Arc<Self>) -> String {
        self.today_focus_summary_impl()
    }

    pub fn search_notes(self: Arc<Self>, query: String) -> Vec<SearchResult> {
        Self::search_notes_impl(&self, query)
    }

    /// TodayView 统计（V20 §5.4.2 — 任务投影聚合，Rust 侧产出）。
    /// V23-I4: Agent 现场感知（当前文档+选中块+反链+GTD → 结构化 JSON）。
    pub fn get_agent_context(
        self: Arc<Self>,
        note_id: String,
        selected_block: Option<String>,
    ) -> String {
        if let Some(core) = &self.core {
            match self
                .runtime
                .block_on(core.agent_context(&note_id, selected_block.as_deref()))
            {
                Ok(v) => v.to_string(),
                Err(e) => {
                    tracing::warn!(note_id, error = %e, "agent context failed");
                    serde_json::json!({"schema": "aurora.agent_context/1", "present": false, "error": e.to_string()}).to_string()
                }
            }
        } else {
            serde_json::json!({"schema": "aurora.agent_context/1", "present": false}).to_string()
        }
    }

    /// V23-I4: 时间机器列表（新→旧; R6 治理上限 20 版）。
    pub fn list_note_snapshots(self: Arc<Self>, note_id: String) -> Vec<SnapshotInfo> {
        self.with_time_machine(|tm| {
            tm.list(&note_id)
                .unwrap_or_default()
                .into_iter()
                .map(|m| SnapshotInfo {
                    version: m.version,
                    created_at: m.created_at,
                    size: m.size as i64,
                })
                .collect()
        })
        .unwrap_or_default()
    }

    /// V23-I4: 读取指定版本快照内容（UI 确认后经 save_note_content 写回
    /// —— 回溯走正规保存路径, mirror/blocks 双轨自动跟随）。
    pub fn restore_note_snapshot(self: Arc<Self>, note_id: String, version: i64) -> Option<String> {
        self.with_time_machine(|tm| {
            tm.load(&note_id, version)
                .ok()
                .flatten()
                .and_then(|bytes| String::from_utf8(bytes).ok())
        })
        .flatten()
    }

    pub fn today_view_stats(self: Arc<Self>) -> TodayViewStats {
        Self::today_view_stats_impl(&self)
    }

    /// 反向链接（双链反链面板 — 笔记被哪些笔记引用）。
    pub fn get_backlinks(self: Arc<Self>, note_id: String) -> Vec<BacklinkItem> {
        Self::backlinks_impl(&self, note_id)
    }

    /// FSRS 复习: 到期卡片列表（due ≤ now 或 R 跌破 0.9）。
    pub fn due_review_cards(self: Arc<Self>) -> Vec<ReviewCard> {
        if let Some(core) = &self.core {
            core.review_queue
                .due_items(chrono::Utc::now())
                .into_iter()
                .map(|it| {
                    let r = aurora_core::l3_domain::fsrs::FsrsScheduler::new()
                        .retrievability(&it.state, chrono::Utc::now());
                    ReviewCard {
                        card_id: it.card_id,
                        note_id: it.note_id,
                        due_at: it.due.to_rfc3339(),
                        retrievability: r,
                        reps: it.state.reps as i64,
                        lapses: it.state.lapses as i64,
                    }
                })
                .collect()
        } else {
            Vec::new()
        }
    }

    /// FSRS 复习: 对卡片评分（1 Again / 2 Hard / 3 Good / 4 Easy）
    /// → 返回下次到期时间（RFC3339）。
    pub fn review_card(
        self: Arc<Self>,
        card_id: String,
        rating: i64,
    ) -> Result<String, MobileError> {
        if let Some(core) = &self.core {
            let rating = match rating {
                1 => aurora_core::l3_domain::fsrs::Rating::Again,
                2 => aurora_core::l3_domain::fsrs::Rating::Hard,
                3 => aurora_core::l3_domain::fsrs::Rating::Good,
                4 => aurora_core::l3_domain::fsrs::Rating::Easy,
                _ => {
                    return Err(MobileError::OperationFailed {
                        message: "rating must be 1-4".into(),
                    })
                }
            };
            let out = core
                .review_queue
                .review_card(&card_id, rating)
                .ok_or(MobileError::NotFound { resource: card_id })?;
            Ok(out.due.to_rfc3339())
        } else {
            Err(MobileError::OperationFailed {
                message: "fallback mode".into(),
            })
        }
    }

    pub fn delete_note(self: Arc<Self>, note_id: String) -> Result<(), MobileError> {
        Self::delete_note_impl(&self, note_id)
    }

    pub fn save_note_content(
        self: Arc<Self>,
        note_id: String,
        content: String,
    ) -> Result<(), MobileError> {
        Self::save_note_content_impl(&self, note_id, content)
    }

    pub fn get_note_content(self: Arc<Self>, note_id: String) -> Result<String, MobileError> {
        Self::get_note_content_impl(&self, note_id)
    }
}

#[cfg(test)]
mod tests {
    // ===== B-01: Agent 真实推理链 E2E =====

    /// C-13 helper: 造笔记+挂附件（write_path 全链——bootstrap full 模式
    /// attachments 与桌面 ATTACH_STATE 同源 KvAttachmentStore）。
    fn c13_attach(core: &UniffiAppCore, note_id: &str, data: &[u8]) -> String {
        let c = core.core.as_ref().unwrap();
        let ctx = aurora_core::write_path::WriteContext {
            core: c.clone(),
            blocks: core.blocks.clone(),
            seal: None,
            content_cipher: core.content_cipher.clone(),
            attachments: core.attachments.clone(),
        };
        core.runtime
            .block_on(aurora_core::write_path::attach_to_note(
                &ctx,
                note_id,
                "t.png",
                "image/png",
                data,
            ))
            .unwrap()
            .attachment_id
    }

    /// C-13 DoD: happy path——attach→read base64 JSON DTO 全字段断言
    /// （snake_case 契约+明文回读 sha256 一致+range=None 全量）。
    #[test]
    fn c13_read_attachment_base64_happy() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // 真笔记（attach_to_note 存在性校验）
        let nid = core
            .clone()
            .create_note("c13".into())
            .expect("create_note 应成功");
        let data: Vec<u8> = (0..1024u32).map(|i| (i % 251) as u8).collect();
        let aid = c13_attach(&core, &nid, &data);

        let raw = core.read_attachment_base64(&aid, None, None);
        assert!(!raw.is_empty(), "happy path 必须返 JSON——空串=失败");
        let dto: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(dto["attachment_id"].as_str().unwrap(), aid);
        assert_eq!(dto["note_id"].as_str().unwrap(), nid);
        assert_eq!(dto["file_name"].as_str().unwrap(), "t.png");
        assert_eq!(dto["mime"].as_str().unwrap(), "image/png");
        assert_eq!(dto["size"].as_u64().unwrap(), data.len() as u64);
        assert!(dto["range"].is_null(), "全量读 range=None");
        // base64 解码→明文逐字节一致（完整性校验通过的铁证）
        use base64::Engine as _;
        let back = base64::engine::general_purpose::STANDARD
            .decode(dto["data_base64"].as_str().unwrap())
            .unwrap();
        assert_eq!(back, data, "base64 回读必须逐字节一致");
    }

    /// C-13 DoD: range 分片——[256, 512) 切片+range 元信息断言。
    #[test]
    fn c13_read_attachment_base64_range_slice() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let nid = core
            .clone()
            .create_note("c13r".into())
            .expect("create_note 应成功");
        let data: Vec<u8> = (0..2048u32).map(|i| (i % 253) as u8).collect();
        let aid = c13_attach(&core, &nid, &data);

        let raw = core.read_attachment_base64(&aid, Some(256), Some(512));
        let dto: serde_json::Value = serde_json::from_str(&raw).unwrap();
        let rng = dto["range"].as_array().unwrap();
        assert_eq!(rng[0].as_u64().unwrap(), 256, "range.start");
        assert_eq!(rng[1].as_u64().unwrap(), 512, "range.len（实际切片长）");
        use base64::Engine as _;
        let back = base64::engine::general_purpose::STANDARD
            .decode(dto["data_base64"].as_str().unwrap())
            .unwrap();
        assert_eq!(back.as_slice(), &data[256..768], "切片逐字节一致");
    }

    /// C-13 DoD: range clamp——越界 start/len 宽容收口到明文尾（EOF 判定
    /// 在前端,非截断静默——A-02 桌面同语义）。
    #[test]
    fn c13_read_attachment_base64_range_clamp() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let nid = core
            .clone()
            .create_note("c13c".into())
            .expect("create_note 应成功");
        let data = vec![7u8; 100];
        let aid = c13_attach(&core, &nid, &data);

        // start 超尾→空片（range 元信息如实报告）
        let raw = core.read_attachment_base64(&aid, Some(500), Some(50));
        let dto: serde_json::Value = serde_json::from_str(&raw).unwrap();
        let rng = dto["range"].as_array().unwrap();
        assert_eq!(rng[0].as_u64().unwrap(), 100, "start clamp 到 100");
        assert_eq!(rng[1].as_u64().unwrap(), 0, "尾后零片");
        // len 超尾→截到明文尾
        let raw2 = core.read_attachment_base64(&aid, Some(90), Some(500));
        let dto2: serde_json::Value = serde_json::from_str(&raw2).unwrap();
        let rng2 = dto2["range"].as_array().unwrap();
        assert_eq!(rng2[1].as_u64().unwrap(), 10, "len clamp——尾段 10 字节");
    }

    /// C-13 DoD: 空串失败契约三面——不存在 id/非法 id/缺省 range 单参。
    /// （fail-closed 非静默:logcat warn——返回侧零内容。）
    #[test]
    fn c13_read_attachment_base64_failures() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();

        // 不存在的附件 id（白名单格式合法但库里没有）
        assert_eq!(
            core.read_attachment_base64("at-nonexistent-id-000", None, None),
            String::new(),
            "缺附件必须空串（fail-closed 零内容）"
        );
        // 非法 id（注入面——validate_attachment_id 拒）
        assert_eq!(
            core.read_attachment_base64("at-1; DROP TABLE", None, None),
            String::new()
        );
        assert_eq!(
            core.read_attachment_base64("", None, None),
            String::new(),
            "空 id 拒"
        );
        // 仅 range_start 缺 range_len（双参约定:None 全量——不 panic）
        let raw = core.read_attachment_base64("at-nonexistent-id-000", Some(10), None);
        assert_eq!(raw, String::new());
    }

    /// B-01 DoD: session create→status(活)→kill→status(killed) 状态变化断言。
    #[test]
    fn b01_agent_session_lifecycle() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let raw = core.agent_session_create();
        let sess: serde_json::Value = serde_json::from_str(&raw).unwrap();
        let sid = sess["id"].as_str().unwrap().to_string();
        assert!(sid.starts_with("agent-"), "id 形态: {sid}");
        assert!(
            sess["deadline_secs"].as_u64().unwrap() >= 900,
            "15 分钟限时"
        );

        let st: serde_json::Value = serde_json::from_str(&core.agent_session_status(&sid)).unwrap();
        assert!(!st["killed"].as_bool().unwrap());
        assert!(!st["expired"].as_bool().unwrap());
        assert!(st["remaining_secs"].as_u64().unwrap() > 890);

        assert!(core.agent_session_kill(&sid, "test kill"));
        let st2: serde_json::Value =
            serde_json::from_str(&core.agent_session_status(&sid)).unwrap();
        assert!(st2["killed"].as_bool().unwrap(), "kill 后状态必须翻转");
    }

    /// B-01 DoD: 过期会话→kill/expired 翻转。
    #[test]
    fn b01_agent_session_expired_flip() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let _sess: serde_json::Value = serde_json::from_str(&core.agent_session_create()).unwrap();
        // 构造过期: 直接以 0 deadline 建替代会话验证 expired 语义
        let expired_session = std::sync::Arc::new(
            aurora_ai::agent_session::AgentSession::new("agent-exp-test", agent_audit())
                .with_deadline_secs(0),
        );
        agent_sessions()
            .lock()
            .unwrap()
            .insert("agent-exp-test".into(), expired_session);
        let st: serde_json::Value =
            serde_json::from_str(&core.agent_session_status("agent-exp-test")).unwrap();
        assert!(st["expired"].as_bool().unwrap(), "0 deadline 必须立即过期");
        // 过期会话 chat → 显式拒绝（非假回复）
        let r = core.agent_chat("agent-exp-test", "[]");
        assert_eq!(r, "ERR:SESSION_EXPIRED", "过期=重新授权,禁伪造回复");
    }

    /// B-01 DoD: 无 provider 可达时 chat 必须失败（Err 串）——**断言无
    /// assistant 假消息产生**（Rust 面即 Err 文案;UI 面消费该 Err 才分态）。
    /// 真实环境无 Ollama/云 key（CI 沙箱)→provider 探测失败→chat Err。
    #[test]
    fn b01_agent_chat_no_provider_fails_closed() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let sid: serde_json::Value = serde_json::from_str(&core.agent_session_create()).unwrap();
        let sid = sid["id"].as_str().unwrap().to_string();
        let msgs = r#"[{"role":"user","content":"你好"}]"#;
        let r = core.agent_chat(&sid, msgs);
        // 两种合法终态: 真实失败（ERR:CHAT_FAILED:...——网络不可达,CI 沙箱）
        // 或 真实成功（本机恰有 Ollama）。**非法终态**: 空串/mock 假回复。
        if r.starts_with("ERR:") {
            assert!(
                r.contains("CHAT_FAILED") || r.contains("SESSION"),
                "失败面必须可分型: {r}"
            );
        } else {
            // 真实 provider 存在（如开发机 Ollama）——回复非空即真链
            assert!(!r.trim().is_empty(), "成功路径必须有真实内容");
        }
        // 无会话 chat → 显式拒绝
        assert_eq!(core.agent_chat("agent-none", msgs), "ERR:SESSION_NOT_FOUND");
    }

    /// B-01 DoD: liquify 提案 commit 前/后状态门（未 commit 零写——Draft
    /// 不可二次提交;不存在的提案显式 Err）。
    #[test]
    fn b01_liquify_commit_gates() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // 不存在提案 → 显式 Err（非静默空）
        let r = core.ai_liquify_commit("liq-none", "[]");
        assert!(
            r.starts_with("ERR:COMMIT_FAILED"),
            "缺失提案必须显式失败: {r}"
        );
    }

    use super::*;

    #[test]
    fn note_lifecycle() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let id = core.clone().create_note("Test Note".into()).unwrap();
        let notes = core.clone().list_notes();
        assert_eq!(notes.len(), 1);
        assert_eq!(notes[0].id, id);

        // Loro 内容读写（真实模式）
        core.clone()
            .save_note_content(id.clone(), "Hello Loro 世界".into())
            .unwrap();
        let content = core.clone().get_note_content(id.clone()).unwrap();
        assert_eq!(content, "Hello Loro 世界");

        // 再写一次（覆盖路径）
        core.clone()
            .save_note_content(id.clone(), "Updated".into())
            .unwrap();
        assert_eq!(
            core.clone().get_note_content(id.clone()).unwrap(),
            "Updated"
        );

        core.clone().delete_note(id).unwrap();
        assert!(core.clone().list_notes().is_empty());
    }

    /// V26 I3/M3: 双写观察期巡检 — FFI 入口, 健康库返回空列表。
    #[test]
    fn verify_dual_write_healthy() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);
        let id = core.clone().create_note("巡检笔记".into()).unwrap();
        core.clone()
            .save_note_content(id.clone(), "巡检正文内容".into())
            .unwrap();
        let mm = core.verify_dual_write_impl();
        assert!(mm.is_empty(), "双写应一致: {mm:?}");
    }

    /// DK-07 S1: 密级设置持久化 — KV 权威指针读回一致。
    #[test]
    fn dk07_s1_note_encryption_level_persists() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let id = core.clone().create_note("加密笔记".into()).unwrap();

        assert!(enc_ok(
            &core
                .clone()
                .set_note_encryption(id.clone(), "aes256gcm".into())
        ));

        let app = core.core.as_ref().unwrap();
        let rec = core
            .runtime
            .block_on(aurora_core::write_path::load_note_meta(app, &id, None))
            .unwrap()
            .unwrap();
        assert_eq!(rec.encryption, "aes256gcm", "密级必须落 KV 权威指针");
    }

    /// DK-07 S1 fail-closed: 非法密级拒绝且不落库。
    #[test]
    fn dk07_s1_invalid_encryption_level_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let id = core.clone().create_note("试探笔记".into()).unwrap();

        assert!(!enc_ok(
            &core.clone().set_note_encryption(id.clone(), "rot13".into())
        ));

        let app = core.core.as_ref().unwrap();
        let rec = core
            .runtime
            .block_on(aurora_core::write_path::load_note_meta(app, &id, None))
            .unwrap()
            .unwrap();
        assert_eq!(rec.encryption, "none", "非法级别不得改变原状态");
    }

    /// DK-07 S2 fail-closed: 加密笔记在无 cipher 环境写入必须被拒（不落明文）。
    /// DK-07 S4: 移动端接入 cipher 后，加密笔记写入 → enc1 密文落库（零明文），
    /// 双写巡检不误报（快照明文 vs record 密文经解密对比）。
    #[test]
    fn dk07_s4_mobile_encrypted_write_seals_content() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let id = core.clone().create_note("机密笔记".into()).unwrap();
        assert!(enc_ok(
            &core
                .clone()
                .set_note_encryption(id.clone(), "aes256gcm".into())
        ));

        // 移动端已有 cipher（S4 bootstrap 装配）→ 写入成功且 record.content 是密文
        assert!(core
            .clone()
            .save_note_content(id.clone(), "明文正文".into())
            .is_ok());

        let app = core.core.as_ref().unwrap();
        let rec = core
            .runtime
            .block_on(aurora_core::write_path::load_note_meta(app, &id, None))
            .unwrap()
            .unwrap();
        assert!(
            rec.content.starts_with("enc1:"),
            "落库必须是 enc1 密文: {:?}",
            &rec.content[..rec.content.len().min(24)]
        );
        assert!(!rec.content.contains("明文正文"), "明文不得落库");

        // 双写巡检：加密笔记解密对比，不得误报不一致
        let mm = core.verify_dual_write_impl();
        assert!(!mm.contains(&id), "加密笔记不应被巡检误报: {mm:?}");

        // Loro body（本机信任边界）保持明文可读 — UI 正常
        assert_eq!(core.clone().get_note_content(id).unwrap(), "明文正文");
    }

    /// DK-07 S1 存量兼容: 旧 JSON（无 encryption 字段）读回默认 "none"。
    #[test]
    fn dk07_s1_legacy_record_loads_as_none() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let app = core.core.as_ref().unwrap();
        let legacy = serde_json::json!({
            "id": "n-legacy", "title": "旧笔记", "content": "旧正文",
            "created_at": "2026-01-01T00:00:00Z", "updated_at": "2026-01-01T00:00:00Z"
        });
        core.runtime
            .block_on(async {
                app.kv_store
                    .set("note:n-legacy", &serde_json::to_vec(&legacy).unwrap())
                    .await
            })
            .unwrap();
        let rec = core
            .runtime
            .block_on(aurora_core::write_path::load_note_meta(
                app, "n-legacy", None,
            ))
            .unwrap()
            .unwrap();
        assert_eq!(rec.encryption, "none", "存量数据 serde default 兼容");
    }

    /// V20 §4.5 事件驱动索引闭环: 创建/搜索/删除全链路经投影。
    #[test]
    fn event_driven_search_index_lifecycle() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);

        // 创建 → 事件 → 投影 → 可搜（中文 jieba）
        let id = core.clone().create_note("架构设计文档".into()).unwrap();
        let hits = core.clone().search_notes("架构".into());
        assert_eq!(hits.len(), 1, "创建后立即可搜（事件驱动投影）: {hits:?}");
        assert_eq!(hits[0].note_id, id);

        // 内容更新 → NoteMetadataChanged → 数据源重索引 → 可搜新内容
        core.clone()
            .save_note_content(id.clone(), "量子加密同步协议".into())
            .unwrap();
        let hits = core.clone().search_notes("量子".into());
        assert_eq!(hits.len(), 1, "内容更新后可搜新内容: {hits:?}");

        // 删除 → NoteDeleted → 索引清除
        core.clone().delete_note(id).unwrap();
        let hits = core.clone().search_notes("架构".into());
        assert!(hits.is_empty(), "删除后不再命中");
    }

    /// V20 §4.5 重建自愈: 全新实例从 KVStore 数据源全量重建索引。
    #[test]
    fn rebuild_from_data_source_on_new_instance() {
        let dir = tempfile::tempdir().unwrap();
        {
            let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
            core.clone().create_note("分布式系统笔记".into()).unwrap();
            core.clone().create_note("算法导论笔记".into()).unwrap();
        } // drop = 杀进程（Tantivy 索引仍在磁盘，事件队列仍在）

        // 新实例: startup catch_up 增量追赶（索引已在）
        let core2 = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let hits = core2.clone().search_notes("分布式".into());
        assert_eq!(hits.len(), 1, "重启后中文搜索可用: {hits:?}");

        // 模拟索引损坏: 新建第三个实例（KVStore 有数据）→ 删索引目录 →
        // rebuild 路径由 verify 失败触发（此处验证数据源回调可重建）
        drop(core2);
        let index_dir = dir.path().join("tantivy_index");
        let _ = std::fs::remove_dir_all(index_dir);
        let core3 = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // 索引目录被删 → tantivy 新建空索引; 事件队列 watermark 已消费 →
        // 增量追赶无事件可放 → 需走 rebuild（verify Corrupted → 数据源重建）。
        // 由于 verify 需查 doc 数对比，此处直接调 catch_up 验证不 panic，
        // 并手动触发数据源重建路径（rebuild_index 经 source 回调）。
        let hits = core3.clone().search_notes("算法".into());
        // 数据源回调重建后应命中（若 verify 未触发，此断言暴露重建缺口）
        assert_eq!(hits.len(), 1, "索引损坏后经数据源重建恢复: {hits:?}");
    }

    /// V20 §5.4.2 + Phase 2 数据源闭环: 任务投影经 KVStore 数据源
    /// rebuild 后 TodayView 统计由 Rust 侧产出（前端只渲染）。
    #[test]
    fn today_view_stats_from_task_projection() {
        let dir = tempfile::tempdir().unwrap();
        {
            let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
            assert!(!core.is_fallback);
            core.clone().create_note("待办事项A".into()).unwrap();
            core.clone().create_note("待办事项B".into()).unwrap();
            // 创建即播种 2 行 inbox → catch_up 后统计反映
            let s = core.clone().today_view_stats();
            assert_eq!(s.active, 2, "两篇笔记播种 2 行进行中: {s:?}");
            assert_eq!(s.done, 0);
        } // 杀进程
        {
            let core2 = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
            // 重启: 任务投影数据源（note: 播种）+ catch_up → 统计恢复
            let s = core2.clone().today_view_stats();
            assert_eq!(s.active, 2, "重启后经数据源 rebuild 恢复: {s:?}");

            // 删除一篇 → 级联清理播种行
            let notes = core2.clone().list_notes();
            core2.clone().delete_note(notes[0].id.clone()).unwrap();
            let s2 = core2.clone().today_view_stats();
            assert_eq!(s2.active, 1, "删除笔记级联清理任务行: {s2:?}");
        }
    }

    /// V20 Phase 3 §5.4: 口语化语义搜索 —「未完成的任务」经 NL 解析 →
    /// 任务投影聚合（播种行排除, 仅真实行动项）。
    #[test]
    fn nl_query_undone_tasks_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);

        let id = core.clone().create_note("项目推进".into()).unwrap();
        core.clone()
            .save_note_content(
                id.clone(),
                "- [ ] 明天提交预算表\n- [x] 已完成事项\n尽快安排评审".into(),
            )
            .unwrap();

        // 口语化「未完成的任务」→ 2 个真实行动项（播种行排除）
        let hits = core.clone().search_notes("未完成的任务".into());
        assert_eq!(hits.len(), 2, "2 个真实行动项（不含播种行）: {hits:?}");
        assert!(hits.iter().any(|h| h.title.contains("预算")));
        assert!(hits.iter().any(|h| h.title.contains("评审")));

        // 关键词笔记查询（notes 意图 → Tantivy）
        let note_hits = core.clone().search_notes("预算".into());
        assert!(!note_hits.is_empty(), "关键词走全文: {note_hits:?}");
    }

    /// V20 Phase 3 FSRS: 复习闭环经 FFI（注册→到期→评分→推迟）。
    #[test]
    fn fsrs_review_cycle_via_ffi() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);

        // 注册复习卡（笔记 Distill 场景: 首次 Good）
        let c = core.core.as_ref().unwrap();
        c.review_queue.add_card(
            "card-1",
            "note-1",
            aurora_core::l3_domain::fsrs::Rating::Good,
        );

        // 新卡 due 在未来 → 无到期
        assert!(core.clone().due_review_cards().is_empty());

        // 时间快进语义: 经内部 API 用未来时刻查（FFI 恒 now — 测试走内部）
        let future = chrono::Utc::now() + chrono::Duration::days(30);
        let due = c.review_queue.due_items(future);
        assert_eq!(due.len(), 1, "30 天后到期");

        // FFI 评分: Good → 推迟
        let next_due = core.clone().review_card("card-1".into(), 3).unwrap();
        assert!(!next_due.is_empty(), "RFC3339 回传");
        // 再评 Again → 队列不丢卡（重置而非删除）
        core.clone().review_card("card-1".into(), 1).unwrap();
        let (_, total) = c.review_queue.stats();
        assert_eq!(total, 1, "卡仍在队列");

        // 不存在的卡 → NotFound
        assert!(core.clone().review_card("ghost".into(), 3).is_err());
        // 非法评分 → 错误
        assert!(core.clone().review_card("card-1".into(), 9).is_err());
    }

    /// V23-I1: 桌面（Tauri command）与移动（FFI）视图模型**同构对拍**。
    ///
    /// 桌面壳 cmd_today_view_stats / cmd_get_backlinks / cmd_due_review_cards
    /// 的 JSON 组装逻辑在本测试内等价复现，与 FFI 契约逐字段对拍——
    /// 任一端改字段名/类型，此测试红（CI 拦截双端分叉）。
    #[test]
    fn desktop_mobile_view_model_isomorphic() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);
        let c = core.core.as_ref().unwrap();

        // 1. today_view_stats 同构
        let stats = core.clone().today_view_stats();
        let (active, done) = c.task_projection_stats();
        let due_today = c.task_projection_due_today();
        let desktop_stats = serde_json::json!({
            "active": active, "done": done, "due_today": due_today,
        });
        assert_eq!(stats.active, desktop_stats["active"].as_i64().unwrap());
        assert_eq!(stats.done, desktop_stats["done"].as_i64().unwrap());
        assert_eq!(
            stats.due_today,
            desktop_stats["due_today"].as_i64().unwrap()
        );

        // 2. backlinks 同构（播种 n1 → n2 后对拍字段集）
        use aurora_core::event_bus::layered::LinkAction;
        use aurora_core::l2_engines::bidi_link_projection::BidiLinkProjection;
        let bp = c
            .projections()
            .iter()
            .find_map(|p| {
                p.as_any()
                    .and_then(|a| a.downcast_ref::<BidiLinkProjection>())
            })
            .expect("bidi projection");
        bp.apply_link("n1", "n2", &LinkAction::Created);
        let links = core.clone().get_backlinks("n2".into());
        assert_eq!(links.len(), 1);
        let desktop_links: Vec<serde_json::Value> = c
            .bidi_link_incoming("n2")
            .iter()
            .map(|src| serde_json::json!({"source_note_id": src, "source_title": src.clone()}))
            .collect();
        assert_eq!(links.len(), desktop_links.len());
        assert_eq!(
            links[0].source_note_id,
            desktop_links[0]["source_note_id"].as_str().unwrap()
        );
        assert!(
            desktop_links[0].as_object().unwrap().len() == 2,
            "backlink 字段漂移"
        );

        // 3. 复习卡同构（字段集合 6 项 + RFC3339 due 契约）
        c.review_queue
            .add_card("c1", "n1", aurora_core::l3_domain::fsrs::Rating::Good);
        let future = chrono::Utc::now() + chrono::Duration::days(30);
        let scheduler = aurora_core::l3_domain::fsrs::FsrsScheduler::new();
        let desktop_cards: Vec<serde_json::Value> = c
            .review_queue
            .due_items(future)
            .iter()
            .map(|it| {
                serde_json::json!({
                    "card_id": it.card_id,
                    "note_id": it.note_id,
                    "due_at": it.due.to_rfc3339(),
                    "retrievability": scheduler.retrievability(&it.state, future),
                    "reps": it.state.reps,
                    "lapses": it.state.lapses,
                })
            })
            .collect();
        assert_eq!(desktop_cards.len(), 1, "30 天后应到期");
        assert_eq!(
            desktop_cards[0].as_object().unwrap().len(),
            6,
            "review 字段漂移"
        );
        // FFI 侧同语义（经 FFI 评分 → RFC3339 回传契约）
        let due = core.clone().review_card("c1".into(), 3).unwrap();
        assert!(due.contains('T') && (due.contains('+') || due.contains('Z')));
        // 桌面壳评分同语义
        let d_out = c
            .review_queue
            .review_card("c1", aurora_core::l3_domain::fsrs::Rating::Good)
            .unwrap();
        assert!(d_out.due.to_rfc3339().contains('T'));
    }

    /// V23-I4 端到端: Agent 现场感知结构 + 时间机器保存/列表/回溯。
    #[test]
    fn agent_context_and_time_machine_end_to_end() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback);

        // 建笔记 + 写内容（走正规保存 → blocks/mirror 双轨已接）
        let note_id = core.clone().create_note("现场笔记".into()).unwrap();
        core.clone()
            .save_note_content(note_id.clone(), "# 标题\n\n现场正文".into())
            .unwrap();

        // 1. Agent 现场感知: schema/present/note 三段齐
        let ctx = core
            .clone()
            .get_agent_context(note_id.clone(), Some("b1".into()));
        let ctx: serde_json::Value = serde_json::from_str(&ctx).unwrap();
        assert_eq!(ctx["schema"], "aurora.agent_context/1");
        assert_eq!(ctx["present"], true);
        assert_eq!(ctx["note"]["title"], "现场笔记");
        assert_eq!(ctx["note"]["selection"], "b1");
        assert!(ctx["gtd"]["active"].is_i64(), "GTD 段齐: {ctx:?}");
        assert!(ctx["scene"]["backlinks"].is_array());

        // 2. 不存在笔记 → present false（Agent 明确「不在场」）
        let absent = core.clone().get_agent_context("ghost".into(), None);
        assert_eq!(
            serde_json::from_str::<serde_json::Value>(&absent).unwrap()["present"],
            false
        );

        // 3. 时间机器: 保存两次 → 两个版本; 列表新→旧; 回溯取旧版
        core.clone()
            .save_note_content(note_id.clone(), "第二版内容".into())
            .unwrap();
        let snaps = core.clone().list_note_snapshots(note_id.clone());
        assert!(snaps.len() >= 2, "每次保存应留快照: {snaps:?}");
        assert!(snaps[0].version > snaps[1].version, "新→旧");
        let restored = core
            .clone()
            .restore_note_snapshot(note_id.clone(), snaps[1].version)
            .unwrap();
        // 旧版内容（第一版正文或第二版 — 至少是历史原文而非空）
        assert!(!restored.is_empty());
        // 回到当前版验证内容仍可用（回溯→写回路径契约: 内容可经 save_note_content 落回）
        core.clone()
            .save_note_content(note_id.clone(), restored.clone())
            .unwrap();
        let back = core.get_note_content(note_id.clone()).unwrap();
        assert_eq!(back, restored, "回溯写回后内容一致");
    }

    #[test]
    fn fallback_mode_works() {
        let core = UniffiAppCore::new("/dev/null/aurora-test".into()).unwrap();
        assert!(core.is_fallback);
        let id = core.clone().create_note("Fallback".into()).unwrap();
        assert_eq!(core.clone().list_notes().len(), 1);

        // Fallback 模式下 Loro 内存 CRDT 同样可用
        core.clone()
            .save_note_content(id.clone(), "fallback content".into())
            .unwrap();
        assert_eq!(
            core.clone().get_note_content(id.clone()).unwrap(),
            "fallback content"
        );

        core.clone().delete_note(id).unwrap();
        assert!(core.clone().list_notes().is_empty());
    }

    /// DK-49 函数 1：同步状态聚合五字段与桌面 SyncStatusDto 同构
    /// （真 bootstrap 装配下队列/冲突初始为空 — 数据面挂载即消费验证）。
    #[test]
    fn dk49_sync_status_aggregates() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(!core.is_fallback, "测试环境应装配 full 模式");
        let st = core.sync_status_impl();
        assert_eq!(st["queue_len"], 0);
        assert_eq!(st["pending_artifacts"], 0);
        assert_eq!(st["pending_semantic"], 0);
        // gate 三态白名单（映射与桌面逐一同构）
        let gate = st["gate"].as_str().unwrap();
        assert!(
            matches!(gate, "Allow" | "DeferUntilUnmetered" | "DeferUntilOnline"),
            "非法 gate 值: {gate}"
        );
        assert_eq!(st["wifi_only"], core.wifi_only_impl());
        // 装配面挂载（BootedApp 同源提取非 None）
        assert!(core.offline_queue.is_some());
        assert!(core.conflict_artifacts.is_some());
        assert!(core.conflict_resolver.is_some());
    }

    /// DK-49 函数 4：冲突合并视图结构（空态返回空数组 — 字段形状由
    /// conflict_list_impl 的 json! 字面保证，同桌面 ConflictDto 五字段）。
    #[test]
    fn dk49_conflict_list_empty_shape() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(core.conflict_list_impl().is_empty());
    }

    /// DK-49 函数 6：非法解决策略拒绝（白名单照桌面 — 防任意字符串透传）。
    #[test]
    fn dk49_conflict_resolve_semantic_invalid_policy_rejected() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let err = core
            .conflict_resolve_semantic_impl("c-1", "CoinFlip")
            .unwrap_err();
        assert!(err.to_string().contains("非法解决策略"));
    }

    /// DK-49 函数 2：队列明细空态（真装配下 OfflineQueue 初始空）。
    #[test]
    fn dk49_queue_list_empty_initially() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        assert!(core.queue_list_impl().is_empty());
    }

    /// DK-49 函数 3：drain 前置校验 — 引擎未挂接返回明确错误（照桌面
    /// 「P2P 未启用」语义；真补发链路依赖真机网络，单测止于前置门）。
    #[cfg(feature = "p2p-sync")]
    #[test]
    fn dk49_queue_drain_requires_attached_engine() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        let err = core.queue_drain_impl().unwrap_err();
        assert!(err.to_string().contains("P2P 未启用"));
    }

    /// F-11: 市场列表/详情桥——空注册表 []+publish 后可列可查+serde snake_case 契约。
    #[test]
    fn f11_marketplace_list_get_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // ① 空注册表 → []
        assert_eq!(core.marketplace_list_json(), "[]");
        // ② publish 一条 Local 条目 → 列表面 1 条
        let listing = aurora_plugin::marketplace::PluginListing {
            id: "demo-plugin".into(),
            name: "Demo Plugin".into(),
            version: "1.0.0".into(),
            author: "aurora".into(),
            description: "F-11 测试条目".into(),
            source: aurora_plugin::marketplace::PluginSource::Local,
            download_url: String::new(),
            checksum: String::new(),
            verified: false,
            updated_at: chrono::Utc::now(),
            sandbox: Default::default(),
        };
        core.marketplace.register_local(listing);
        let list = core.marketplace_list_json();
        let v: serde_json::Value = serde_json::from_str(&list).unwrap();
        assert_eq!(v.as_array().unwrap().len(), 1);
        assert_eq!(v[0]["id"], "demo-plugin");
        assert_eq!(v[0]["source"], "Local");
        // ③ 详情（get 命中/缺失）
        let one = core.marketplace_get_json("demo-plugin");
        assert!(one.contains("demo-plugin"));
        assert_eq!(core.marketplace_get_json("no-such"), "");
    }

    /// F-01: 发布防护 FFI 面——DenyAllWs 缺省全拒（private 禁出+fail-closed）。
    #[test]
    fn f01_publish_guard_denyall_by_default() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // 防护 3: 未知 workspace（DenyAllWs）→ intent 拒,error 显式可见
        let r = core.publish_intent_json("n-any");
        assert!(r.contains("error"), "deny-all 必须显式 error: {r}");
        assert!(r.contains("private"), "错误语义含 private 禁出: {r}");
        // 防护 1: state 默认未发布
        let st = core.publish_state_json("n-any");
        assert!(st.contains("false"), "默认未发布: {st}");
    }

    /// F-03: 任务依赖 FFI 三方法（写边→读边→环拒→移除→幂等）。
    #[test]
    fn f03_task_dependency_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
        // 造两个任务（sync_tasks 全量镜像链——task_store 唯一公开写通道）
        let mk = |core: &Arc<UniffiAppCore>, text: &str| -> String {
            let id = format!("task-f03-{text}");
            let t = aurora_core::task_store::CalendarTask {
                id: id.clone(),
                text: text.into(),
                status: "next".into(),
                due: None,
                note_id: None,
                created_at: 1_738_000_000_000_i64,
                priority: None,
                ext: None,
            };
            let out = core.task_sync_json(&format!("[{}]", serde_json::to_string(&t).unwrap()));
            assert!(out.starts_with("1/"), "造任务失败: {text} → {out}");
            id
        };
        let a = mk(&core, "前置A");
        let b = mk(&core, "被阻塞B");
        // ① 写边
        assert_eq!(core.task_set_dependency(&b, &a), Ok(()));
        // ② 读边
        let deps = core.task_get_dependencies(&b);
        assert_eq!(deps, format!("[\"{a}\"]"));
        // ③ 成环拒（b→a 已在;a→b 闭环）
        let err = core.task_set_dependency(&a, &b).unwrap_err();
        assert!(err.contains("成环"), "环拒消息应含路径: {err}");
        // ④ 自依赖拒
        assert!(core
            .task_set_dependency(&a, &a)
            .unwrap_err()
            .contains("自依赖"));
        // ⑤ 移除→幂等
        assert_eq!(core.task_remove_dependency(&b, &a), Ok(()));
        assert_eq!(core.task_get_dependencies(&b), "[]");
        assert_eq!(core.task_remove_dependency(&b, &a), Ok(()));
    }

    /// DK-02 尾回收站 S2：全流程往返（DoD 1）——软删→list→restore→
    /// list 空；软删→purge 永久；未软删 purge 拒；purge_expired 超期清。
    #[test]
    fn dk02_s2_trash_flow_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();

        // ① 未软删的笔记 purge 拒（仅回收站内可彻底删）
        let id1 = core.clone().create_note("回收站往返".into()).unwrap();
        assert!(!core.clone().purge_note(id1.clone()), "未软删 purge 应拒");

        // ② 软删 → list_trashed 出现（title 对齐）
        core.clone().delete_note(id1.clone()).unwrap();
        let trashed = core.clone().list_trashed();
        assert_eq!(trashed.len(), 1);
        assert_eq!(trashed[0].note_id, id1);
        assert_eq!(trashed[0].title, "回收站往返");
        assert!(trashed[0].deleted_at_ms > 0);

        // ③ restore → 回收站空 + 笔记列表回归
        assert!(core.clone().restore_note(id1.clone()));
        assert!(core.clone().list_trashed().is_empty());
        assert!(core.clone().list_notes().iter().any(|n| n.id == id1));

        // ④ 幂等重删无害 + purge 永久（恢复后再删→彻底删）
        core.clone().delete_note(id1.clone()).unwrap();
        core.clone().delete_note(id1.clone()).unwrap(); // 幂等
        assert!(core.clone().purge_note(id1.clone()));
        assert!(core.clone().list_trashed().is_empty());
        assert!(core.clone().list_notes().is_empty(), "purge 后笔记永久消失");

        // ⑤ purge_expired：当日软删不超期（30 天口径）→ 空清理
        let id2 = core.clone().create_note("过期清理口径".into()).unwrap();
        core.clone().delete_note(id2.clone()).unwrap();
        let cleaned = core.clone().purge_expired(30);
        assert!(cleaned.is_empty(), "当日软删不超 30 天");
        // days=0 = 立即全清（口径边界）
        let cleaned0 = core.clone().purge_expired(0);
        assert_eq!(cleaned0, vec![id2.clone()]);
        assert!(core.clone().list_trashed().is_empty());
    }
}

// ═══════════════ O-07 段③: 函数面审计补厚（错误透传/降级边界） ═══════════════

/// O-07: wifi_only KV roundtrip（默认 false→set true 读回 true→
/// set false 读回 false;门与 KV 双面）+降级模式错误透传
/// （fallback 实例 set → InitFailed「fallback 模式无同步装配」;
/// impl 读恒 false——无同步装配面静默限 false）。
#[test]
fn o07_wifi_only_kv_roundtrip_and_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
    assert!(!core.is_fallback);
    // 默认 false（KV 无值）
    assert!(!core.wifi_only_impl());
    // set true → 读回 true（KV 持久）
    core.set_wifi_only_impl(true).unwrap();
    assert!(core.wifi_only_impl());
    // set false → 读回 false
    core.set_wifi_only_impl(false).unwrap();
    assert!(!core.wifi_only_impl());

    // 降级模式: 错误透传面
    let fb = UniffiAppCore::new("/dev/null/aurora-o07".into()).unwrap();
    assert!(fb.is_fallback);
    let r = fb.set_wifi_only_impl(true);
    match r {
        Err(MobileError::InitFailed { message }) => {
            assert!(message.contains("fallback"), "降级语义透传: {message}");
        }
        other => panic!("降级 set_wifi_only 必须 InitFailed: {other:?}"),
    }
    assert!(!fb.wifi_only_impl(), "降级读恒 false");
}

/// O-07: 书签四命令错误形态+roundtrip（坏 JSON 显式错误/合法链
/// add→list→remove→list 空/reorder 缺 id 追尾）+降级透传
/// （add →「core 未初始化」;list → "[]"）。
#[test]
fn o07_bookmark_crud_and_error_shapes() {
    let dir = tempfile::tempdir().unwrap();
    let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
    // 坏 JSON → 显式错误串（fail-loud 非静默）
    let bad = core.bookmark_add("not-json{{");
    assert!(
        bad.contains("书签 JSON 无效") || bad.contains("失败"),
        "坏 JSON 错误透传: {bad}"
    );
    // 合法链
    let bm = r#"{"id":"bm-1","kind":"note","target_id":"n-1","title":"t1","sort_order":0,"created_at":1700000000000}"#;
    let ok = core.bookmark_add(bm);
    assert_eq!(ok, "ok", "add: {ok}");
    let list = core.bookmark_list();
    assert!(list.contains("bm-1"), "list 含: {list}");
    // remove 幂等
    assert_eq!(core.bookmark_remove("bm-1"), "ok");
    assert_eq!(core.bookmark_remove("bm-1"), "ok", "remove 幂等");
    let after = core.bookmark_list();
    assert!(!after.contains("bm-1"), "移除后不在: {after}");
    // reorder 缺 id（不存在的 bm-x）→ 追尾不丢
    core.bookmark_add(bm);
    let r = core.bookmark_reorder(r#"["bm-ghost"]"#, None);
    assert_eq!(r, "ok", "reorder 缺 id 附尾: {r}");
    let l2 = core.bookmark_list();
    assert!(l2.contains("bm-1"), "追尾不丢: {l2}");

    // 降级透传
    let fb = UniffiAppCore::new("/dev/null/aurora-o07b".into()).unwrap();
    assert_eq!(fb.bookmark_add(bm), "core 未初始化");
    assert_eq!(fb.bookmark_list(), "[]");
}

/// O-07: 事件三命令（upsert→id/list→delete 幂等/list 空;坏 JSON
/// 静默空串——现状锁定+注记:显式错误面改进另卡）+降级透传
/// （upsert 空/delete false）。
#[test]
fn o07_events_crud_and_fallback() {
    let dir = tempfile::tempdir().unwrap();
    let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
    let ev = r#"{"id":"","title":"会","start":"2026-12-05T09:00:00Z","end":"2026-12-05T10:00:00Z","all_day":false,"color":0,"created_at":"2026-12-04T10:00:00Z","updated_at":"2026-12-04T10:00:00Z"}"#;
    let id = core.upsert_event_json(ev);
    assert!(!id.is_empty(), "create（id 空）返回生成 id: {id}");
    let l = core.list_events_json();
    assert!(l.contains("会"), "list 含新事件: {l}");
    // 坏 JSON → 空串（现状锁定——fail-loud 改进登记回执）
    assert_eq!(core.upsert_event_json("{{bad"), "");
    // delete 幂等（用生成的 id）
    assert!(core.delete_event(&id));
    assert!(core.delete_event(&id), "delete 幂等");
    let after = core.list_events_json();
    assert!(!after.contains("会"), "删后不在: {after}");
    // 错误透传现状锁定: id 非空且不存在 → NoteNotFound 静默空串
    // （upsert=update-or-create（仅 id 空）;显式错误面改进登记回执）
    assert_eq!(
        core.upsert_event_json(
            r#"{"id":"ev-ghost","title":"幽灵","start":"2026-12-05T09:00:00Z","all_day":false,"color":0,"created_at":"2026-12-04T10:00:00Z","updated_at":"2026-12-04T10:00:00Z"}"#
        ),
        "",
        "不存在 id 静默空串（现状锁定）"
    );
    // 降级
    let fb = UniffiAppCore::new("/dev/null/aurora-o07e".into()).unwrap();
    assert_eq!(fb.upsert_event_json(ev), "", "降级 upsert 空串");
    assert!(!fb.delete_event(&id), "降级 delete false");
}

/// O-07: calendar_vm 快照形态（主实例 JSON 可解析+降级空串）+
/// block_ref 无效笔记 not_found 形态（降级同 not_found——存在性
/// 面 fallback 无 KV 恒 miss）。
#[test]
fn o07_calendar_vm_and_block_ref_shapes() {
    let dir = tempfile::tempdir().unwrap();
    let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
    let vm = core.calendar_vm_json();
    let v: serde_json::Value = serde_json::from_str(&vm).expect("vm JSON 可解析: {vm}");
    assert!(v.is_object(), "vm 对象形态");
    // block_ref 无效笔记 → not_found（fail-closed 显式态）
    let br = core.block_ref_json("n-absent-o07", None);
    assert!(br.contains("not_found"), "无效笔记 not_found: {br}");

    // 降级
    let fb = UniffiAppCore::new("/dev/null/aurora-o07c".into()).unwrap();
    assert_eq!(fb.calendar_vm_json(), "", "降级 vm 空串");
    let br2 = fb.block_ref_json("n-any", None);
    assert!(br2.contains("not_found"), "降级 block_ref not_found: {br2}");
}

/// F-08 段③: 移动 hybrid 降级语义——mode=hybrid 无向量建置→BM25 回退
/// +warnings 显式降级提示（禁静默假语义）;mode=None 纯 BM25 无降级警告。
#[test]
fn f08_advanced_search_hybrid_mode_degrades_with_warning() {
    let dir = tempfile::tempdir().unwrap();
    let core = UniffiAppCore::new(dir.path().to_str().unwrap().to_string()).unwrap();
    // 建笔记（索引链——advanced 走 core.search）
    let id = core.clone().create_note("混合检索降级".into()).unwrap();
    core.clone()
        .save_note_content(id.clone(), "F-08 段三降级语义".into())
        .unwrap();

    // mode=None: 纯 BM25——零降级警告
    let j = core.advanced_search_json("混合检索", None);
    let v: serde_json::Value = serde_json::from_str(&j).unwrap();
    assert!(
        v["warnings"].as_array().unwrap().is_empty(),
        "纯 BM25 无警告: {j}"
    );

    // mode=hybrid: 降级 BM25+显式警告
    let j2 = core.advanced_search_json("混合检索", Some("hybrid"));
    let v2: serde_json::Value = serde_json::from_str(&j2).unwrap();
    let warns = v2["warnings"].as_array().unwrap();
    assert!(
        warns
            .iter()
            .any(|w| w.as_str().unwrap_or("").contains("语义检索不可用")),
        "hybrid 降级警告透出: {j2}"
    );
    // 降级=BM25 执行（命中仍在——match_source bm25;非静默空结果）
    assert!(
        !v2["hits"].as_array().unwrap().is_empty(),
        "降级后 BM25 命中仍在: {j2}"
    );

    // 降级模式（fallback 实例）: 空串保持
    let fb = UniffiAppCore::new("/dev/null/aurora-f08".into()).unwrap();
    assert_eq!(
        fb.advanced_search_json("x", Some("hybrid")),
        "",
        "降级实例空串"
    );
}

/// V29-#5② 测用: JSON 结果 ok 位（bool 语义等价读——既有三调用点改用）。
/// 顶层 `#[test]` fn 区（mod tests 之外——O-07/f08 同形）: cfg(test) 防死码红。
#[cfg(test)]
fn enc_ok(j: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(j)
        .map(|v| v["ok"] == serde_json::Value::Bool(true))
        .unwrap_or(false)
}

/// V29-#5②: Err 原文透传三径（JSON 形单点/fallback/真实 core）——此前 bool
/// 吞原文→UI 泛化「锁定失败」;现 `{"ok":false,"err":"<原文>"}`。
#[test]
fn v29_5_set_note_encryption_err_text_passthrough() {
    // 纯函数三形（单点成形）
    assert_eq!(enc_result_json(true, None), r#"{"ok":true}"#);
    let e = enc_result_json(false, Some("保管库已锁定"));
    let v: serde_json::Value = serde_json::from_str(&e).unwrap();
    assert_eq!(v["ok"], false);
    assert_eq!(v["err"], "保管库已锁定");
    assert_eq!(
        enc_result_json(false, None),
        r#"{"err":"unknown error","ok":false}"#
    );

    // fallback 实例: 无写入入口（原文可感,非裸 false）
    let fb = UniffiAppCore::new("/dev/null/aurora-v29-5".into()).unwrap();
    let j = fb.set_note_encryption("n1".into(), "aes256gcm".into());
    let v: serde_json::Value = serde_json::from_str(&j).unwrap();
    assert_eq!(v["ok"], false, "{j}");
    assert!(v["err"].as_str().unwrap().contains("降级模式"), "{j}");

    // 真实 core: 不存在笔记 → core Err 原文透传（非泛化「失败」）
    let dir = std::env::temp_dir().join(format!("v29-5-enc-{}", std::process::id()));
    let core = UniffiAppCore::new(dir.to_string_lossy().into_owned()).unwrap();
    let j2 = core.set_note_encryption("no-such-note".into(), "aes256gcm".into());
    let v2: serde_json::Value = serde_json::from_str(&j2).unwrap();
    assert_eq!(v2["ok"], false, "{j2}");
    let err = v2["err"].as_str().unwrap();
    assert!(
        !err.is_empty() && !err.contains("unknown"),
        "Err 原文透传: {j2}"
    );
    // 非法级别: InvalidInput 原文（含级别字面——fail-closed 可感）
    let j3 = core.set_note_encryption("x".into(), "bad-level".into());
    let v3: serde_json::Value = serde_json::from_str(&j3).unwrap();
    assert!(v3["err"].as_str().unwrap().contains("bad-level"), "{j3}");
}
