//! DK-2.8 发布/分享（v1）：分享码全链——审阅报告 P2 功能。
//!
//! 数据链：cmd_create_share 读笔记（title+content+ts）→ JSON 打包 →
//! b64 分享码（前端复制/文件传递）；cmd_import_share 解码 → write_path
//! create_note 全纪律建新笔记（双写/blocks 派生/事件）+ rename。
//!
//! 语义边界（诚实化）：
//! - v1 分享码=文本传递（剪贴板/文件），**非 iroh 直传**——P2P 只读
//!   分享链接延后 v2（本机 endpoint 挂投影 doc+对端收件面，工程量大
//!   单列）；接收端拿到的是**副本**（改动不回传发布方——分享即断链）；
//! - 明文出库语义：分享码即明文（b64 非加密）——前端确认门（Export
//!   MarkdownGate 先例）+无水印溯源（v1 无追踪）。

use crate::{get_core, get_vault, unwrap_note_bytes};
use aurora_core::app_core::AppCore;
use aurora_security::LocalDekVault;
use serde::{Deserialize, Serialize};

/// 分享包（明文 JSON → b64 即分享码）。
#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SharePack {
    pub title: String,
    pub content: String,
    pub created_at: String,
    /// DK-水印（用户拍板 2026-10-20）：溯源标记——**默认关闭，分享时显式
    /// 勾选开启**。语义边界（诚实声明）：sid=分享会话随机 ID（非用户身份/
    /// 设备指纹）+ts_day=粗粒度日期——能力=接收副本间同源关联（同 sid 同源）
    /// +分享者本机留档自查（KV share:trace:{sid}，数据不出本机）；**不提供
    /// "追溯到人"**。serde 默认允许未知字段——旧端导入新包兼容（忽略）；
    /// 新端导入旧包 trace=None 兼容。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trace: Option<TraceMark>,
}

/// 溯源标记（见 SharePack.trace 语义边界）。
#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct TraceMark {
    /// 分享会话随机 ID（uuid v4——生成即嵌，非持久身份）。
    pub sid: String,
    /// 粗粒度日期（YYYY-MM-DD——精确时刻不嵌，降低关联面）。
    pub ts_day: String,
}

/// 水印留档 KV 前缀（share:trace:{sid} → {note_id, day} JSON）。
const TRACE_KV_PREFIX: &str = "share:trace:";

/// b64 编解码（快照域同款 STANDARD）。
fn b64_encode(data: &[u8]) -> String {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD.encode(data)
}

fn b64_decode(s: &str) -> Result<Vec<u8>, String> {
    use base64::Engine;
    base64::engine::general_purpose::STANDARD
        .decode(s.trim())
        .map_err(|e| format!("分享码解码失败: {e}"))
}

/// 生成分享码（笔记不存在/解密失败 fail-closed）。
///
/// `watermark=true` 时嵌入溯源标记（用户显式勾选——默认 false 零变化）
/// 并本机留档（share:trace:{sid}——数据不出本机，分享者可自查码流）。
///
/// # Errors
/// 应用未初始化 / 笔记不存在 / 解密失败 / KV 读失败。
pub async fn create_share_code(
    core: &AppCore,
    vault: &LocalDekVault,
    note_id: &str,
) -> Result<String, String> {
    create_share_code_with_watermark(core, vault, note_id, false).await
}

/// 带水印开关的分享码生成（create_share_code 的完整面——UI 勾选透传）。
///
/// # Errors
/// 同 create_share_code + 水印留档 KV 写失败。
pub async fn create_share_code_with_watermark(
    core: &AppCore,
    vault: &LocalDekVault,
    note_id: &str,
    watermark: bool,
) -> Result<String, String> {
    let bytes = core
        .kv_store
        .get(&format!("note:{note_id}"))
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("笔记不存在: {note_id}"))?;
    let json = unwrap_note_bytes(core, vault, &bytes)?;
    // 水印：会话级随机 ID+粗粒度日期——非身份（语义边界见 TraceMark）。
    // 精确时刻只在留档记录里（本机），嵌入包内仅日期。
    let (trace, ts_exact) = if watermark {
        let sid = uuid::Uuid::new_v4().to_string();
        let now = chrono::Utc::now();
        let mark = TraceMark {
            sid: sid.clone(),
            ts_day: now.format("%Y-%m-%d").to_string(),
        };
        let record = serde_json::json!({ "noteId": note_id, "day": mark.ts_day, "createdAt": now.to_rfc3339() });
        core.kv_store
            .set(
                &format!("{TRACE_KV_PREFIX}{sid}"),
                record.to_string().as_bytes(),
            )
            .await
            .map_err(|e| format!("水印留档失败: {e}"))?;
        (Some(mark), now.to_rfc3339())
    } else {
        (None, String::new())
    };
    let pack = SharePack {
        title: json
            .get("title")
            .and_then(|t| t.as_str())
            .unwrap_or("未命名")
            .to_string(),
        content: json
            .get("content")
            .and_then(|c| c.as_str())
            .unwrap_or("")
            .to_string(),
        created_at: json
            .get("updated_at")
            .and_then(|t| t.as_str())
            .unwrap_or(ts_exact.as_str())
            .to_string(),
        trace,
    };
    let plain = serde_json::to_vec(&pack).map_err(|e| e.to_string())?;
    Ok(b64_encode(&plain))
}

#[tauri::command]
pub async fn cmd_create_share(note_id: String, watermark: Option<bool>) -> Result<String, String> {
    let core = get_core()?;
    let vault = get_vault()?;
    create_share_code_with_watermark(&core, &vault, &note_id, watermark.unwrap_or(false)).await
}

#[tauri::command]
pub async fn cmd_import_share(code: String) -> Result<serde_json::Value, String> {
    import_share_code(&code).await
}

/// 导入链核心（DK-2.8v2 抽取：分享码/直传收件共用）——解码 → write_path
/// create_note 全纪律建新笔记 + 首段内容回写。
///
/// # Errors
/// 解码失败 / 分享包格式无效 / 空包 / write_path 建笔记失败。
pub(crate) async fn import_share_code(code: &str) -> Result<serde_json::Value, String> {
    let plain = b64_decode(code)?;
    let pack: SharePack =
        serde_json::from_slice(&plain).map_err(|e| format!("分享包格式无效: {e}"))?;
    if pack.title.is_empty() && pack.content.is_empty() {
        return Err("分享包为空——拒绝导入".into());
    }
    let core = get_core()?;
    let vault = get_vault()?;
    let blocks = crate::blocks_store();
    let crypto = core.crypto.clone();
    let vault_seal = vault.clone();
    let seal = move |b: &[u8]| {
        vault_seal
            .encrypt(crypto.as_ref(), b)
            .map_err(|e| aurora_core::Error::Internal(e.to_string()))
    };
    let crypto2 = core.crypto.clone();
    let vault_unseal = vault.clone();
    let unseal = move |b: &[u8]| {
        vault_unseal
            .decrypt(crypto2.as_ref(), b)
            .map_err(|e| aurora_core::Error::Internal(e.to_string()))
    };
    let ctx = aurora_core::write_path::WriteContext {
        core: core.clone(),
        blocks,
        seal: Some(aurora_core::write_path::SealPair {
            seal: Box::new(seal),
            unseal: Box::new(unseal),
        }),
        content_cipher: Some(crate::content_cipher_pair()?), // S-02: 分享导入接 vault cipher（级别语义在 note.encryption 字段）
        attachments: crate::ATTACH_STATE
            .lock()
            .expect("ATTACH_STATE mutex poisoned")
            .clone(),
    };
    let note_id = aurora_core::write_path::create_note(&ctx, &pack.title)
        .await
        .map_err(|e| e.to_string())?;
    if !pack.content.is_empty() {
        aurora_core::write_path::save_note_content(&ctx, &note_id, &pack.content)
            .await
            .map_err(|e| e.to_string())?;
    }
    // 水印透明性（公平原则）：接收端知悉副本带溯源标记（UI 收件箱 badge
    // 消费）——标记内容不写进笔记正文（不污染内容），仅返回值透传。
    let traced = pack.trace.is_some();
    Ok(serde_json::json!({ "note_id": note_id, "title": pack.title, "traced": traced }))
}

// ===========================================================================
// DK-2.8v2: iroh 直传分享 + 收件箱（延迟拉取模式——批复卡 2026-10-18）
//
// 链路：cmd_share_send 直传（门禁 DK-51 案二→配对 addr→send_share ack 语义）；
// 收件侧 run_share_accept_loop（setup 接线，lib.rs）落 `share:inbox:{ts}` KV；
// cmd_inbox_list 扫前缀列条目 / cmd_inbox_import 取件即建笔记+删条目。
//
// 语义边界（诚实化）：
// - 收件循环接线：P2P 配对面已落（06b7cf9 DK-44 cmd_pair_enable 现场重接线
//   setup_share_accept——无需重启；未配对时 transport None 仍跳过）
// - 只读副本语义延续 v1：收到的即独立副本，改动不回传；
// - peer 标识仍缺省常量（配对模型是手动配对码，无对端身份面——改进候真实 EndpointId 透传）。
// ===========================================================================

use crate::sync_commands::get_booted;
use aurora_sync::iroh_transport::PublicEndpointAddr;

/// 收件箱 KV 键前缀（条目键 = `share:inbox:{received_at_rfc3339}`）。
pub(crate) const INBOX_PREFIX: &str = "share:inbox:";

/// 收件箱条目（KV 序列化形态）。
#[derive(Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct InboxEntry {
    /// SharePack JSON b64（与分享码同编码——import 链完全复用）
    pack_b64: String,
    peer: String,
    received_at: String,
}

/// 收件箱条目 DTO（前端列表行）。
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct InboxItemDto {
    pub id: String,
    pub title: String,
    pub peer: String,
    pub received_at: String,
    pub content_len: usize,
}

/// iroh 直传：门禁 → 配对地址 → 打包 → send_share（等对端落箱 ack）。
///
/// # Errors
/// 应用未初始化 / 门禁推迟 / P2P 未启用 / 对端未配置 / 打包失败 / 直传失败。
#[tauri::command]
pub async fn cmd_share_send(note_id: String) -> Result<serde_json::Value, String> {
    let booted = get_booted()?;
    // DK-51 案二同款门禁：网络策略拒绝不进入直传（Defer 不是错误——
    // 错误信息携带 decision+reason，前端直接展示）。
    let decision = booted.sync_gate.evaluate();
    if !decision.is_allowed() {
        return Err(format!(
            "直传被门禁推迟（{decision:?}）：{}——检查网络或「仅 Wi-Fi」设置后重试",
            decision.reason()
        ));
    }
    let Some(transport) = booted.p2p() else {
        return Err("P2P 未启用：请先完成设备配对".into());
    };
    let addr_raw = booted
        .core
        .kv_store
        .get("sync.peer.addr")
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "尚未配置同步对端".to_string())?;
    let addr: PublicEndpointAddr =
        serde_json::from_slice(&addr_raw).map_err(|e| format!("对端地址解析失败: {e}"))?;
    let vault = get_vault()?;
    let code = create_share_code(&booted.core, &vault, &note_id).await?;
    // pack 字节 = 分享码解码（SharePack JSON 原文——传输面与 v1 码同载荷）
    let pack = b64_decode(&code)?;
    let report = transport.send_share(addr, &pack).await?;
    Ok(serde_json::json!({
        "sent": report.sent_bytes,
        "peer": report.remote_peer,
    }))
}

/// 列收件箱（scan_prefix 前缀扫——收件顺序倒序展示）。
///
/// # Errors
/// 应用未初始化 / KV 扫描失败。
#[tauri::command]
pub async fn cmd_inbox_list() -> Result<Vec<InboxItemDto>, String> {
    let booted = get_booted()?;
    let items = booted
        .core
        .kv_store
        .scan_prefix(INBOX_PREFIX)
        .await
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for (key, value) in items {
        // 损坏条目跳过不阻断列表（诚实降级——不静默删，用户可清空重建）
        let Ok(entry) = serde_json::from_slice::<InboxEntry>(&value) else {
            continue;
        };
        let (title, content_len) = match b64_decode(&entry.pack_b64) {
            Ok(plain) => match serde_json::from_slice::<SharePack>(&plain) {
                Ok(p) => {
                    let len = p.content.chars().count();
                    (
                        if p.title.is_empty() {
                            "未命名".into()
                        } else {
                            p.title
                        },
                        len,
                    )
                }
                Err(_) => ("(格式损坏条目)".into(), 0),
            },
            Err(_) => ("(编码损坏条目)".into(), 0),
        };
        out.push(InboxItemDto {
            id: key,
            title,
            peer: entry.peer,
            received_at: entry.received_at,
            content_len,
        });
    }
    out.sort_by(|a, b| b.received_at.cmp(&a.received_at));
    Ok(out)
}

/// 取件导入：读条目 → import_share_code 全纪律建笔记 → 删条目（取件即清）。
///
/// # Errors
/// 应用未初始化 / 条目不存在 / 建笔记失败 / KV 删除失败。
#[tauri::command]
pub async fn cmd_inbox_import(id: String) -> Result<serde_json::Value, String> {
    let booted = get_booted()?;
    let raw = booted
        .core
        .kv_store
        .get(&id)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "收件条目不存在".to_string())?;
    let entry: InboxEntry =
        serde_json::from_slice(&raw).map_err(|e| format!("收件条目损坏: {e}"))?;
    let result = import_share_code(&entry.pack_b64).await?;
    booted
        .core
        .kv_store
        .delete(&id)
        .await
        .map_err(|e| e.to_string())?;
    Ok(result)
}

/// setup 接线：P2P transport 就绪时 spawn 分享收件循环（收件落
/// `share:inbox:{received_at}` KV——async 写经 tauri runtime spawn）。
///
/// transport 未就绪（用户未配对）时跳过并 info；06b7cf9 DK-44 起配对启用
/// 时由 cmd_pair_enable 现场重调本函数（无需重启应用）。
pub(crate) fn setup_share_accept(booted: std::sync::Arc<aurora_bootstrap::BootedApp>) {
    let Some(transport) = booted.p2p() else {
        tracing::info!("share accept loop skipped: P2P transport not enabled yet");
        return;
    };
    let kv = booted.core.kv_store.clone();
    let sink: aurora_sync::iroh_transport::ShareInboxSink =
        std::sync::Arc::new(move |pack: Vec<u8>, peer: String| {
            let kv = kv.clone();
            tauri::async_runtime::spawn(async move {
                let received_at = chrono::Utc::now().to_rfc3339();
                let key = format!("{INBOX_PREFIX}{received_at}");
                let pack_b64 = {
                    use base64::Engine;
                    base64::engine::general_purpose::STANDARD.encode(&pack)
                };
                let entry = InboxEntry {
                    pack_b64,
                    peer,
                    received_at,
                };
                match serde_json::to_vec(&entry) {
                    Ok(bytes) => {
                        if let Err(e) = kv.set(&key, &bytes).await {
                            tracing::error!("share inbox write failed: {}", e);
                        }
                    }
                    Err(e) => tracing::error!("share inbox encode failed: {}", e),
                }
            });
        });
    let (_shutdown_tx, shutdown_rx) = tokio::sync::watch::channel(false);
    // _shutdown_tx 常驻（app 生命周期——v1 不做运行时关闭；drop 即关闭语义
    // 由 watch 保留端保证，循环只看 false）
    std::mem::forget(_shutdown_tx);
    tauri::async_runtime::spawn(aurora_sync::iroh_transport::run_share_accept_loop(
        transport,
        shutdown_rx,
        sink,
    ));
    tracing::info!("share accept loop started");
}

#[cfg(test)]
mod share_tests {
    use super::*;

    #[test]
    fn roundtrip() {
        let pack = SharePack {
            title: "标题 <script>".into(), // 不可信内容原样承载——渲染侧防
            content: "# 正文\n- [ ] 待办".into(),
            created_at: "2026-10-18T00:00:00Z".into(),
            trace: None,
        };
        let plain = serde_json::to_vec(&pack).unwrap();
        let code = b64_encode(&plain);
        let back: SharePack = serde_json::from_slice(&b64_decode(&code).unwrap()).unwrap();
        assert_eq!(back, pack);
    }

    #[test]
    fn bad_codes_rejected() {
        assert!(b64_decode("!!!非法!!!").is_err());
        let junk = b64_encode(b"not json");
        let parsed: Result<SharePack, _> = serde_json::from_slice(&b64_decode(&junk).unwrap());
        assert!(parsed.is_err());
    }

    // ── DK-水印（用户拍板 2026-10-20）——默认关/显式开/双向兼容 ──

    /// 关水印：pack JSON 不含 trace 键（skip_serializing_if 生效——
    /// 与 v1 包字节面完全一致，无追踪语义零变化）。
    #[test]
    fn wm_off_omits_trace_key() {
        let pack = SharePack {
            title: "t".into(),
            content: "c".into(),
            created_at: "2026-10-20".into(),
            trace: None,
        };
        let plain = serde_json::to_vec(&pack).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&plain).unwrap();
        assert!(json.get("trace").is_none(), "关水印不得出现 trace 键");
    }

    /// 开水印：trace 存在+sid 为 UUID 形态+ts_day 为日期形态。
    #[test]
    fn wm_on_embeds_session_mark() {
        let pack = SharePack {
            title: "t".into(),
            content: "c".into(),
            created_at: "2026-10-20".into(),
            trace: Some(TraceMark {
                sid: uuid::Uuid::new_v4().to_string(),
                ts_day: "2026-10-20".into(),
            }),
        };
        let plain = serde_json::to_vec(&pack).unwrap();
        let json: serde_json::Value = serde_json::from_slice(&plain).unwrap();
        let trace = json.get("trace").expect("开水印须有 trace");
        let sid = trace.get("sid").and_then(|v| v.as_str()).expect("sid");
        assert_eq!(sid.split('-').count(), 5, "sid 须为 UUID v4 形态");
        let day = trace.get("tsDay").and_then(|v| v.as_str()).expect("tsDay");
        assert_eq!(day.len(), 10, "ts_day 须为粗粒度日期（YYYY-MM-DD）");
    }

    /// 双向兼容：旧包（无 trace）导入→trace=None；新包（带 trace）旧语义
    /// 读取不炸（serde 默认容忍未知字段——roundtrip 反向验证）。
    #[test]
    fn wm_legacy_and_forward_compat() {
        // 旧包：v1 字节面（无 trace 键）
        let legacy = br#"{"title":"t","content":"c","createdAt":"2026-10-18"}"#;
        let pack: SharePack = serde_json::from_slice(legacy).unwrap();
        assert!(pack.trace.is_none(), "旧包 trace 须为 None（default）");
        // 新包多字段：旧消费方语义（我们只断言 serde 容忍——不炸即过）
        let forward = br#"{"title":"t","content":"c","createdAt":"x","trace":{"sid":"s","tsDay":"d"},"unknownField":1}"#;
        let pack2: SharePack = serde_json::from_slice(forward).unwrap();
        assert!(pack2.trace.is_some());
    }
}

// ════════════════════════════════════════════════════════════════════════
// F-01 尾段: 公开发布防护桌面命令面（协作 v2 接口段三——移动 FFI 四命令
// 同构;走同一 ShareCommands 实例+同一 KV 装配=单点 guard 不允许桌面绕过
// 移动侧四重防护语义）。
// ════════════════════════════════════════════════════════════════════════

use aurora_core::l3_domain::share_commands::{
    KvPublishStateStore, KvWorkspaceSource, PublishIntentToken, ShareCommands,
};

/// 桌面防护域单例（OnceLock 惰性装配——KV 双源与移动同构;
/// rt=None 走域内临时 runtime 分支,tauri async 命令内调用经一次性
/// 裸线程零嵌套）。
fn share_guard() -> Result<std::sync::Arc<ShareCommands>, String> {
    static SHARE: std::sync::OnceLock<std::sync::Arc<ShareCommands>> = std::sync::OnceLock::new();
    if let Some(s) = SHARE.get() {
        return Ok(s.clone());
    }
    let core = get_core()?;
    let guard = std::sync::Arc::new(ShareCommands::new(
        Box::new(KvWorkspaceSource::new(core.kv_store.clone(), None)),
        Box::new(KvPublishStateStore::new(
            core.kv_store.clone(),
            None,
            core.user_id.clone(),
        )),
    ));
    let _ = SHARE.set(guard.clone());
    Ok(SHARE.get().cloned().unwrap_or(guard))
}

/// F-01 桌面: 发布意图签发（防护 2 段一——token JSON 与移动 FFI 同形）。
#[tauri::command]
pub async fn cmd_publish_intent(note_id: String) -> Result<String, String> {
    let g = share_guard()?;
    match g.intent(&note_id) {
        Ok(tok) => serde_json::to_string(&tok).map_err(|e| e.to_string()),
        Err(e) => Err(e.to_string()),
    }
}

/// F-01 桌面: 发布提交（token 消费——单次+30s TTL;错误透传 fail-loud）。
#[tauri::command]
pub async fn cmd_publish_commit(token_json: String) -> Result<(), String> {
    let g = share_guard()?;
    let token: PublishIntentToken =
        serde_json::from_str(&token_json).map_err(|e| format!("token 解析失败: {e}"))?;
    g.publish(&token).map_err(|e| e.to_string())
}

/// F-01 桌面: 发布态查询（顶栏常驻红条数据源——跨重启 KV 持久）。
#[tauri::command]
pub async fn cmd_publish_state(note_id: String) -> Result<bool, String> {
    let g = share_guard()?;
    Ok(
        g.publish_state(&note_id)
            == aurora_core::l3_domain::share_commands::PublishState::Published,
    )
}

/// F-01 桌面: 撤销发布（防护 4 状态翻转）。
#[tauri::command]
pub async fn cmd_publish_unpublish(note_id: String) -> Result<(), String> {
    let g = share_guard()?;
    g.unpublish(&note_id);
    Ok(())
}
