//! V32-#1 段①: 移动端 AI 推理策略面——纯函数（JSON 成形）。
//!
//! 解析/持久/热重建在 `aurora_bootstrap` **单源**（desktop cmd 同源委托:
//! `parse_ai_strategy`/`ai_strategy_str`/`set_ai_strategy_with`）。
//! 契约: `{ok,strategy}`（三值串 snake_case,desktop 命令返回同串）;失败 `{ok:false,err}`
//! 复用 `cloud_key::err_json`（原文透传）。

/// 策略状态 JSON（成功形——`strategy`=有效值串）。
pub fn strategy_json(strategy: &str) -> serde_json::Value {
    serde_json::json!({ "ok": true, "strategy": strategy })
}

/// 降级模式（无 core/无密钥面句柄）固定 Err 文案——照 key/端点卡同形。
pub const DEGRADED_STRATEGY_ERR: &str = "降级模式无 AI 策略面";

/// V33-#4 段①: 上次 AI 调用元数据 JSON（五键;desktop `AiCallMeta` 同形）。
pub fn last_meta_json(m: &aurora_ai::ollama::AiCallMeta) -> serde_json::Value {
    serde_json::json!({
        "ok": m.ok,
        "provider": m.provider,
        "latency_ms": m.latency_ms,
        "strategy": m.strategy,
        "at_unix": m.at_unix,
    })
}

/// V33-#4 段①: 本会话尚无调用（与 desktop 命令 Err 同文案）。
pub const LAST_META_NONE_ERR: &str = "尚无 AI 调用";

/// V33-#4 段①: 降级模式固定 Err 文案。
pub const DEGRADED_LAST_META_ERR: &str = "降级模式无 AI 调用元数据面";

#[cfg(test)]
mod tests {
    use super::*;

    /// V33-#4: 元数据 JSON 契约（五键平铺）。
    #[test]
    fn v33_4_last_meta_json_contract() {
        let m = aurora_ai::ollama::AiCallMeta {
            provider: "cloud",
            latency_ms: 1234,
            strategy: "cloud_only",
            at_unix: 1735689600,
            ok: true,
        };
        assert_eq!(
            last_meta_json(&m),
            serde_json::json!({
                "ok": true, "provider": "cloud", "latency_ms": 1234,
                "strategy": "cloud_only", "at_unix": 1735689600
            })
        );
        assert_eq!(LAST_META_NONE_ERR, "尚无 AI 调用");
    }

    #[test]
    fn v32_1_strategy_json_contract() {
        let v = strategy_json("cloud_only");
        assert_eq!(v["ok"], serde_json::json!(true));
        assert_eq!(v["strategy"], serde_json::json!("cloud_only"));
        assert_eq!(v.as_object().map(|o| o.len()), Some(2), "ok+strategy 平铺");
        // 缺省（KV 未设）=local_first——单源回填
        let settings = aurora_core::l3_domain::system_settings::AISettings::default();
        assert_eq!(
            aurora_bootstrap::ai_strategy_str(settings.strategy),
            "local_first"
        );
        // 非法值=Err 原文（未写语义在 bootstrap 测锁定）
        assert_eq!(
            aurora_bootstrap::parse_ai_strategy("yolo").unwrap_err(),
            "策略须为 local_first / cloud_only / auto"
        );
    }
}
