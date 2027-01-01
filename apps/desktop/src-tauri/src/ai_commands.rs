//! DK-10 切片 3：AI 云策略 command 层（desktop UI 开关后端面）。
//!
//! 读写经 `BootedApp` 同源语义：KV `ws-policy:{id}` 权威（崩溃安全，重启
//! 预载恢复）+ `WorkspaceConfigResolver` 内存直写即时生效。workspace_id
//! 缺省 = `AI_DEFAULT_WORKSPACE_ID`（单工作区口径；多工作区立项后由前端
//! 传实际 id，命令签名不变）。

use aurora_ai::policy::WorkspacePolicy;
use aurora_bootstrap::AI_DEFAULT_WORKSPACE_ID;
use aurora_core::l3_domain::system_settings::{
    AISettings, SettingsLayer, CLOUD_API_KEY_SEALED, CLOUD_API_KEY_SEAL_ALG,
};

use crate::sync_commands::get_booted;
use std::sync::{Arc, Mutex};

fn ws_or_default(workspace_id: Option<String>) -> String {
    workspace_id.unwrap_or_else(|| AI_DEFAULT_WORKSPACE_ID.into())
}

/// 查询工作区 AI 云策略（"allow" | "deny"）。
#[tauri::command]
pub async fn cmd_get_ai_cloud_policy(workspace_id: Option<String>) -> Result<String, String> {
    let ws = ws_or_default(workspace_id);
    let booted = get_booted()?;
    Ok(match booted.ai_cloud_policy(&ws) {
        WorkspacePolicy::AllowCloud => "allow",
        WorkspacePolicy::DenyCloud => "deny",
    }
    .into())
}

/// 设置工作区 AI 云策略（deny = true 禁止云端出网）。
#[tauri::command]
pub async fn cmd_set_ai_cloud_policy(
    workspace_id: Option<String>,
    deny: bool,
) -> Result<(), String> {
    let ws = ws_or_default(workspace_id);
    get_booted()?
        .set_ai_cloud_policy(&ws, deny)
        .map_err(|e| e.to_string())
}

// ============================================================================
// DK-10 两段式提交（aiLiquify → 用户勾选 → aiCommit）——铁律：AI 不得静默写入
// ============================================================================
//
// 裁决：`liq:` 键前缀为 AI 会话域（提案暂存区），liquify 写它不违反铁律；
// 真正的笔记落库只发生在 `cmd_ai_commit_liquify`（**用户 UI 显式触发**），
// 经 write_path 标准写入。aiCommit 不注册进 AI 工具表（装配纪律）。

use aurora_ai::liquify::{ai_commit, parse_proposal, LiquifyProposal, ProposalStatus};

/// aiLiquify：解析 AI 提案 JSON → Draft 提案（只写 AI 会话域 `liq:` 键）。
#[tauri::command]
pub async fn cmd_ai_liquify_proposal(source: String, raw_json: String) -> Result<String, String> {
    let core = crate::get_core()?;
    let proposal = parse_proposal(&source, &raw_json).map_err(|e| e.to_string())?;
    let key = format!("liq:proposal:{}", proposal.id);
    let bytes = serde_json::to_vec(&proposal).map_err(|e| e.to_string())?;
    core.kv_store
        .set(&key, &bytes)
        .await
        .map_err(|e| e.to_string())?;
    serde_json::to_string(&proposal).map_err(|e| e.to_string())
}

/// 列出全部提案（回收站式按前缀扫描，AI 会话域）。
#[tauri::command]
pub async fn cmd_ai_list_liquify_proposals() -> Result<Vec<String>, String> {
    let core = crate::get_core()?;
    let rows = core
        .kv_store
        .scan_prefix("liq:proposal:")
        .await
        .map_err(|e| e.to_string())?;
    Ok(rows
        .into_iter()
        .filter_map(|(_, bytes)| serde_json::from_slice::<LiquifyProposal>(&bytes).ok())
        .map(|p| serde_json::to_string(&p).unwrap_or_default())
        .collect())
}

/// aiCommit：**用户勾选后**才落库——逐 op 走 write_path，部分失败诚实报告。
#[tauri::command]
pub async fn cmd_ai_commit_liquify(
    proposal_id: String,
    selected: Vec<usize>,
) -> Result<String, String> {
    let core = crate::get_core()?;
    let key = format!("liq:proposal:{proposal_id}");
    let bytes = core
        .kv_store
        .get(&key)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("proposal not found: {proposal_id}"))?;
    let mut proposal: LiquifyProposal =
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;

    // owned ctx（V28-B1 段一 helper——提案落库不涉附件,attachments 覆盖 None）
    let mut ctx = crate::desktop_write_ctx(core.clone())?;
    ctx.attachments = None; // 提案落库不涉附件（首片收敛）

    let committed = ai_commit(&ctx, proposal.clone(), &selected)
        .await
        .map_err(|e| e.to_string())?;
    let _ = &committed.status;
    proposal.results = committed.results.clone();
    proposal.status = committed.status;
    let out = serde_json::to_string(&proposal).map_err(|e| e.to_string())?;
    core.kv_store
        .set(
            &key,
            &serde_json::to_vec(&proposal).map_err(|e| e.to_string())?,
        )
        .await
        .map_err(|e| e.to_string())?;
    Ok(out)
}

/// 丢弃提案（用户拒绝——终态 Rejected；AI 会话域状态更新）。
#[tauri::command]
pub async fn cmd_ai_reject_liquify_proposal(proposal_id: String) -> Result<(), String> {
    let core = crate::get_core()?;
    let key = format!("liq:proposal:{proposal_id}");
    let bytes = core
        .kv_store
        .get(&key)
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| format!("proposal not found: {proposal_id}"))?;
    let mut proposal: LiquifyProposal =
        serde_json::from_slice(&bytes).map_err(|e| e.to_string())?;
    proposal.status = ProposalStatus::Rejected;
    core.kv_store
        .set(
            &key,
            &serde_json::to_vec(&proposal).map_err(|e| e.to_string())?,
        )
        .await
        .map_err(|e| e.to_string())
}

// ============================================================================
// DK-10 切片 8：Agent 会话面板命令面（Kill-Switch 用户可达化）
// ============================================================================
//
// AgentSession 编排层（aurora-ai agent_session）的桌面装配：全局会话表 +
// 全局审计链（哈希链防篡改）。Kill-Switch 从引擎层提升为 UI 按钮——用户
// 可随时强杀会话（立即生效不可撤销，理由落审计链）。

use aurora_ai::agent_session::{AgentSession, AGENT_DEFAULT_DEADLINE_SECS};
use aurora_ai::sandbox::{AuditAction, AuditDecision, AuditEntry, AuditLog};
use std::collections::HashMap;

static AGENT_AUDIT: std::sync::OnceLock<Arc<AuditLog>> = std::sync::OnceLock::new();
static AGENT_SESSIONS: std::sync::OnceLock<Mutex<HashMap<String, Arc<AgentSession>>>> =
    std::sync::OnceLock::new();

fn agent_audit() -> Arc<AuditLog> {
    AGENT_AUDIT
        .get_or_init(|| Arc::new(AuditLog::new()))
        .clone()
}

fn agent_sessions() -> &'static Mutex<HashMap<String, Arc<AgentSession>>> {
    AGENT_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

/// 创建 Agent 会话（15 分钟默认限时；注册进全局表+落审计）。
#[tauri::command]
pub async fn cmd_agent_session_create() -> Result<serde_json::Value, String> {
    let id = format!("agent-{}", chrono::Utc::now().timestamp_millis());
    let session = Arc::new(
        AgentSession::new(&id, agent_audit()).with_deadline_secs(AGENT_DEFAULT_DEADLINE_SECS),
    );
    agent_sessions()
        .lock()
        .map_err(|e| format!("sessions mutex poisoned: {e}"))?
        .insert(id.clone(), session);
    let _ = agent_audit().entries(); // 触发注册表初始化语义（审计在 AgentSession::new 内已落）
    Ok(serde_json::json!({ "id": id, "deadline_secs": AGENT_DEFAULT_DEADLINE_SECS }))
}

/// Kill-Switch：强杀会话（立即生效不可撤销；理由落审计链）。
#[tauri::command]
pub async fn cmd_agent_session_kill(session_id: String, reason: String) -> Result<(), String> {
    let sessions = agent_sessions()
        .lock()
        .map_err(|e| format!("sessions mutex poisoned: {e}"))?;
    let session = sessions
        .get(&session_id)
        .ok_or_else(|| format!("session not found: {session_id}"))?;
    session.kill(&reason);
    Ok(())
}

/// 会话状态（killed/expired/remaining_secs）。
#[tauri::command]
pub async fn cmd_agent_session_status(session_id: String) -> Result<serde_json::Value, String> {
    let sessions = agent_sessions()
        .lock()
        .map_err(|e| format!("sessions mutex poisoned: {e}"))?;
    let session = sessions
        .get(&session_id)
        .ok_or_else(|| format!("session not found: {session_id}"))?;
    Ok(serde_json::json!({
        "id": session_id,
        "killed": session.is_killed(),
        "expired": session.expired(),
        "remaining_secs": session.remaining_secs(),
    }))
}

/// 最近审计条目（倒序 limit 条）+ 链完整性校验结果。
#[tauri::command]
pub async fn cmd_agent_audit_recent(limit: Option<usize>) -> Result<serde_json::Value, String> {
    let audit = agent_audit();
    let all = audit.entries();
    let n = limit.unwrap_or(50).min(500);
    let recent: Vec<&AuditEntry> = all.iter().rev().take(n).collect();
    let items: Vec<serde_json::Value> = recent
        .iter()
        .map(|e| {
            serde_json::json!({
                "timestamp": e.timestamp.to_rfc3339(),
                "action": e.action.as_str(),
                "decision": e.decision.as_str(),
                "tool_name": e.tool_name,
                "session_id": e.session_id,
                "detail": e.detail,
            })
        })
        .collect();
    Ok(
        serde_json::json!({ "entries": items, "chain_valid": audit.verify_chain(), "total": all.len() }),
    )
}

/// 手写审计条目（Kill-Switch 按钮外的运维动作——如导出审计快照标记）。
#[tauri::command]
pub async fn cmd_agent_audit_note(detail: String) -> Result<(), String> {
    let e = AuditEntry::new(AuditAction::Check, AuditDecision::Allow, "operator", detail);
    agent_audit().record(e);
    Ok(())
}

/// V29-#1 段三 3b: 云 AI 密钥状态（shared AICloudKeyPanel 三态驱动）。
/// 掩码契约: 仅尾 4 位;全 key 永不出现。
#[derive(serde::Serialize)]
pub struct CloudKeyStatus {
    has_key: bool,
    /// 存储形原值（"keychain-v1" | "dek-v1"）——KV 视图权威（非当前 sealer 形）。
    alg: Option<String>,
    masked: Option<String>,
    /// V30-#1 段③: 云端 provider 现挂（`BootedApp::cloud_active`——面板「已激活/即时生效」态源）。
    active: bool,
}

/// 尾 4 位掩码（Unicode 字符级,防切字节）;短于 4 位全显。
fn mask_tail4(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    let t: String = chars.iter().rev().take(4).rev().collect();
    format!("…{t}")
}

/// V29-#1 3b 命令①: 读云 AI 密钥状态（真消费 `load_secret_from`——惰性迁移在此触发）。
/// async 命令（Leo a0947f3 根除 sync 壳 runtime 嵌套后——hydrate/persist 接点 async 直调）。
/// Err=读取失败（视图不可读/**静默丢防线**: sealed 非空但解不出 key=保管库锁/钥匙串
/// 不可用——绝不降级为「未设置」呈现）。
#[tauri::command]
pub async fn cmd_get_cloud_api_key_status() -> Result<CloudKeyStatus, String> {
    let booted = get_booted()?;
    let store = booted.settings_store().await?;
    let sealer = booted.secret_sealer();
    let ai = AISettings::load_secret_from(&store, None, sealer.as_ref());
    let sealed_non_empty = matches!(
        store.get_effective(None, CLOUD_API_KEY_SEALED),
        Some(serde_json::Value::String(s)) if !s.is_empty()
    );
    if sealed_non_empty && ai.cloud_api_key.is_none() {
        return Err("密钥已存但读取失败（保管库锁定或系统钥匙串不可用）".into());
    }
    let alg = match store.get_effective(None, CLOUD_API_KEY_SEAL_ALG) {
        Some(serde_json::Value::String(s)) if !s.is_empty() => Some(s),
        _ => None,
    };
    Ok(CloudKeyStatus {
        has_key: ai.cloud_api_key.is_some(),
        active: booted.cloud_active(),
        alg,
        masked: ai.cloud_api_key.as_deref().map(mask_tail4),
    })
}

/// V29-#1 3b 命令②: 设置/清除云 AI 密钥（空串=清——`save_secret_to` 清空分支含
/// keychain 条目 purge+跨层清空;Err 原文透 UI 不吞）。先 load 触发惰性迁移再写。
#[tauri::command]
pub async fn cmd_set_cloud_api_key(key: String) -> Result<(), String> {
    let booted = get_booted()?;
    let store = booted.settings_store().await?;
    let sealer = booted.secret_sealer();
    let _ = AISettings::load_secret_from(&store, None, sealer.as_ref());
    let next = AISettings {
        cloud_api_key: (!key.is_empty()).then_some(key),
        ..AISettings::default()
    };
    next.save_secret_to(&store, SettingsLayer::User, None, sealer.as_ref())?;
    booted.persist_secret_settings(&store).await?;
    // V30-#1 段③: 热替换——set/清后即时重建 cloud fallback（同会话生效,免重启）。
    booted.reload_ai_cloud().await?;
    Ok(())
}

/// V31-#1: 云端 AI 端点有效值（缺省回填——`*_is_default`=KV 未设走 `DEFAULT_*`）。
/// serde 字段名即 snake_case（Bravo 段③ desktop modal 按此接）。
#[derive(Debug, Clone, serde::Serialize)]
pub struct CloudEndpoint {
    pub base_url: String,
    pub model: String,
    pub base_url_is_default: bool,
    pub model_is_default: bool,
}

/// V31-#1 段①: 读云端 AI 端点（KV 现读;Err=视图不可读）。
#[tauri::command]
pub async fn cmd_get_ai_cloud_endpoint() -> Result<CloudEndpoint, String> {
    let booted = get_booted()?;
    let (base_url, model, base_url_is_default, model_is_default) = booted.cloud_endpoint().await?;
    Ok(CloudEndpoint {
        base_url,
        model,
        base_url_is_default,
        model_is_default,
    })
}

/// V31-#1 段①: 写/清云端 AI 端点——`None`/空串=回缺省（显式清 KV 键）;
/// `base_url` 须 `http(s)://` 开头否则 Err 原文透 UI（**未写**）;成功后热重建
/// （同会话生效——`reload_ai_cloud`）。
#[tauri::command]
pub async fn cmd_set_ai_cloud_endpoint(
    base_url: Option<String>,
    model: Option<String>,
) -> Result<(), String> {
    let booted = get_booted()?;
    booted.set_ai_cloud_endpoint(base_url, model).await?;
    Ok(())
}

/// V32-#1 段①: 读 AI 推理策略（契约串 `local_first`/`cloud_only`/`auto`;未设=缺省
/// `local_first`;Err=视图不可读）。
#[tauri::command]
pub async fn cmd_get_ai_strategy() -> Result<String, String> {
    let booted = get_booted()?;
    // bootstrap 单源返回 `&'static str`——命令面统一 owned String（a349aaa CI 红:
    // E0308 `Result<&str,_>`≠`Result<String,_>`,本机 gdk-sys 挡未抓出）。
    booted.ai_strategy().await.map(str::to_string)
}

/// V32-#1 段①: 写 AI 推理策略——非法串 Err 原文透 UI（**未写**）;成功后热重建
/// （fallback 与策略一源同刷,同会话生效）;Ok=有效值串。
/// `cloud_only`=本地 Ollama 可用也走云端（云端未配置→调用时 Err 提示设密钥）;
/// `auto` 现阶段与 `local_first` 同行为（本地优先）。
#[tauri::command]
pub async fn cmd_set_ai_strategy(strategy: String) -> Result<String, String> {
    let booted = get_booted()?;
    booted.set_ai_strategy(&strategy).await.map(str::to_string)
}

/// V32-#2 段①: 端点「测试连接」结果（serde snake_case 平铺;测的端点不回显——UI 已有
/// 输入值;`status`=HTTP 状态,请求失败/超时为 null 且 `err` 有值）。
#[derive(Debug, Clone, serde::Serialize)]
pub struct CloudEndpointTest {
    pub ok: bool,
    pub latency_ms: u64,
    pub status: Option<u16>,
    pub err: Option<String>,
}

/// V32-#2 段①: 测试云端端点连通性——**纯探测不写**;`None`/空串=当前有效值;非法前缀
/// Err 原文（未探测）;`GET {base}/models` 超时 5s（有 key 带 Bearer）;`model` 预留不消费。
#[tauri::command]
pub async fn cmd_test_ai_cloud_endpoint(
    base_url: Option<String>,
    model: Option<String>,
) -> Result<CloudEndpointTest, String> {
    let booted = get_booted()?;
    let r = booted.test_ai_cloud_endpoint(base_url, model).await?;
    Ok(CloudEndpointTest {
        ok: r.ok,
        latency_ms: r.latency_ms,
        status: r.status,
        err: r.err,
    })
}

/// V33-#4 段①: 上次 AI 调用元数据（snake_case 平铺;`provider`=实际走的 `local`/`cloud`;
/// `ok=false` 表示该次调用失败——失败也记;本会话尚无调用时命令返回 Err「尚无 AI 调用」）。
#[derive(Debug, Clone, serde::Serialize)]
pub struct AiCallMeta {
    pub provider: String,
    pub latency_ms: u64,
    pub strategy: String,
    pub at_unix: u64,
    pub ok: bool,
}

/// V33-#4 段①: 读上次 AI 调用元数据（只读旁路——不触发任何 AI 调用）。
#[tauri::command]
pub async fn cmd_ai_last_meta() -> Result<AiCallMeta, String> {
    let booted = get_booted()?;
    let m = booted.ai_last_meta()?;
    Ok(AiCallMeta {
        provider: m.provider.to_string(),
        latency_ms: m.latency_ms,
        strategy: m.strategy.to_string(),
        at_unix: m.at_unix,
        ok: m.ok,
    })
}

#[cfg(test)]
mod v29_1_3b_tests {
    use super::*;

    /// V33-#4: `AiCallMeta` serde 契约——五键 snake_case 平铺（shared `AiCallMeta` 同形）。
    #[test]
    fn v33_4_ai_call_meta_serde_contract() {
        let v = serde_json::to_value(AiCallMeta {
            provider: "cloud".into(),
            latency_ms: 1234,
            strategy: "cloud_only".into(),
            at_unix: 1735689600,
            ok: true,
        })
        .unwrap();
        assert_eq!(
            v,
            serde_json::json!({
                "provider": "cloud", "latency_ms": 1234, "strategy": "cloud_only",
                "at_unix": 1735689600, "ok": true
            })
        );
    }

    /// V32-#2: `CloudEndpointTest` serde 契约——四键 snake_case 平铺;失败形 status=null+err。
    #[test]
    fn v32_2_endpoint_test_serde_contract() {
        let ok = serde_json::to_value(CloudEndpointTest {
            ok: true,
            latency_ms: 123,
            status: Some(200),
            err: None,
        })
        .unwrap();
        assert_eq!(ok["ok"], serde_json::json!(true));
        assert_eq!(ok["latency_ms"], serde_json::json!(123));
        assert_eq!(ok["status"], serde_json::json!(200));
        assert_eq!(ok["err"], serde_json::Value::Null);
        let bad = serde_json::to_value(CloudEndpointTest {
            ok: false,
            latency_ms: 5003,
            status: None,
            err: Some("连接超时（5000ms）".into()),
        })
        .unwrap();
        assert_eq!(bad["status"], serde_json::Value::Null);
        assert_eq!(bad["err"], serde_json::json!("连接超时（5000ms）"));
    }

    /// V32-#1: 策略契约串三值往返+非法值文案（单源在 bootstrap——此处锁命令返回面）。
    #[test]
    fn v32_1_strategy_contract_strings() {
        for s in ["local_first", "cloud_only", "auto"] {
            assert_eq!(
                aurora_bootstrap::ai_strategy_str(aurora_bootstrap::parse_ai_strategy(s).unwrap()),
                s
            );
        }
        assert_eq!(
            aurora_bootstrap::parse_ai_strategy(" yolo ").unwrap_err(),
            "策略须为 local_first / cloud_only / auto"
        );
    }

    /// V31-#1: `CloudEndpoint` serde 契约——四键 snake_case 平铺（Tauri 命令返回面）。
    #[test]
    fn v31_1_cloud_endpoint_serde_snake_case() {
        let v = serde_json::to_value(CloudEndpoint {
            base_url: "https://x/v1".into(),
            model: "m".into(),
            base_url_is_default: false,
            model_is_default: true,
        })
        .unwrap();
        assert_eq!(v["base_url"], serde_json::json!("https://x/v1"));
        assert_eq!(v["model"], serde_json::json!("m"));
        assert_eq!(v["base_url_is_default"], serde_json::json!(false));
        assert_eq!(v["model_is_default"], serde_json::json!(true));
        assert_eq!(v.as_object().map(|o| o.len()), Some(4), "平铺四键无包装");
    }

    /// 掩码契约: 尾 4 位字符级（Unicode 安全）,前缀省略号;短于 4 位全显。
    #[test]
    fn mask_tail4_char_level_and_short() {
        assert_eq!(mask_tail4("sk-proj-abcd1234"), "…1234");
        assert_eq!(mask_tail4("ab"), "…ab");
        assert_eq!(mask_tail4("密钥测试"), "…密钥测试"); // 4 汉字=4 字符→尾 4=全显
        assert_eq!(mask_tail4("密钥"), "…密钥");
    }

    /// 契约: 序列化键=shared CloudKeyStatus（has_key/alg/masked snake_case）;
    /// 全 key 永不出现在序列化输出（掩码契约——面板 DOM 零泄露前置）。
    #[test]
    fn status_serialization_contract_and_no_full_key() {
        let s = CloudKeyStatus {
            has_key: true,
            active: true,
            alg: Some("keychain-v1".into()),
            masked: Some(mask_tail4("sk-secret-wxyz9876")),
        };
        let json = serde_json::to_string(&s).unwrap();
        assert!(json.contains(r#""has_key":true"#), "{json}");
        assert!(json.contains(r#""alg":"keychain-v1""#), "{json}");
        assert!(json.contains(r#""masked":"…9876""#), "{json}");
        assert!(
            json.contains(r#""active":true"#),
            "V30 active 键契约: {json}"
        ); // shared 面板 active? 字段接通
        assert!(!json.contains("sk-secret"), "全 key 泄露: {json}");
        let none = serde_json::to_string(&CloudKeyStatus {
            has_key: false,
            active: false,
            alg: None,
            masked: None,
        })
        .unwrap();
        assert!(
            none.contains(r#""alg":null"#) && none.contains(r#""masked":null"#),
            "{none}"
        );
        assert!(none.contains(r#""active":false"#), "{none}"); // 无 key→active false（面板恒不显激活行）
    }
}

#[cfg(test)]
mod o07_tests {
    use super::*;

    /// O-07 段②: workspace 缺省回退（None→AI_DEFAULT_WORKSPACE_ID;Some 原样透传）。
    #[test]
    fn ws_or_default_fallback_and_passthrough() {
        assert_eq!(ws_or_default(None), AI_DEFAULT_WORKSPACE_ID);
        assert_eq!(ws_or_default(Some("ws-custom".into())), "ws-custom");
    }
}
