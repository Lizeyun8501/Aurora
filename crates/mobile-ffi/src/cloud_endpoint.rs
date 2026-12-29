//! V31-#1 段①: 移动端云端 AI 端点面——纯函数（状态 JSON 成形）。
//!
//! 归一校验/缺省回填/写回清键在 `aurora_bootstrap` **单源**（desktop cmd 同源委托:
//! `normalize_cloud_endpoint_input`/`resolve_cloud_endpoint`/`set_ai_cloud_endpoint_with`）。
//! 契约: `{ok,base_url,model,base_url_is_default,model_is_default}` snake_case（desktop
//! `CloudEndpoint` 同形）;失败 `{ok:false,err}` 复用 `cloud_key::err_json`（原文透传）。

/// 端点状态 JSON（成功形——缺省已回填,`*_is_default` 标记 KV 未设）。
pub fn endpoint_json(
    base_url: &str,
    model: &str,
    base_url_is_default: bool,
    model_is_default: bool,
) -> serde_json::Value {
    serde_json::json!({
        "ok": true,
        "base_url": base_url,
        "model": model,
        "base_url_is_default": base_url_is_default,
        "model_is_default": model_is_default,
    })
}

/// 降级模式（无 core/无密钥面句柄）固定 Err 文案——照 key 卡同形。
pub const DEGRADED_ENDPOINT_ERR: &str = "降级模式无 AI 端点面";

/// V32-#2 段①: 「测试连接」降级模式固定 Err 文案。
pub const DEGRADED_ENDPOINT_TEST_ERR: &str = "降级模式无 AI 端点测试面";

/// V32-#2 段①: 「测试连接」结果 JSON——`{ok,latency_ms,status}`;失败形加 `status:null`+
/// `err`（desktop `CloudEndpointTest` 四键同形;`err` 仅在 Some 时出现）。
pub fn endpoint_test_json(
    ok: bool,
    latency_ms: u64,
    status: Option<u16>,
    err: Option<&str>,
) -> serde_json::Value {
    let mut v = serde_json::json!({
        "ok": ok,
        "latency_ms": latency_ms,
        "status": status,
    });
    if let Some(e) = err {
        v["err"] = serde_json::Value::String(e.to_string());
    }
    v
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v31_1_endpoint_json_contract_snake_case() {
        let v = endpoint_json("https://x/v1", "m2", false, true);
        assert_eq!(v["ok"], serde_json::json!(true));
        assert_eq!(v["base_url"], serde_json::json!("https://x/v1"));
        assert_eq!(v["model"], serde_json::json!("m2"));
        assert_eq!(v["base_url_is_default"], serde_json::json!(false));
        assert_eq!(v["model_is_default"], serde_json::json!(true));
        assert_eq!(v.as_object().map(|o| o.len()), Some(5), "ok+四键平铺");
    }

    #[test]
    fn v32_2_endpoint_test_json_contract() {
        let ok = endpoint_test_json(true, 123, Some(200), None);
        assert_eq!(
            ok,
            serde_json::json!({"ok": true, "latency_ms": 123, "status": 200})
        );
        let bad = endpoint_test_json(false, 5003, None, Some("连接超时（5000ms）"));
        assert_eq!(
            bad,
            serde_json::json!({"ok": false, "latency_ms": 5003, "status": null, "err": "连接超时（5000ms）"})
        );
    }

    /// 归一/回填单源在 bootstrap——mobile 面锁三条关键语义（空串=回缺省、
    /// 无 scheme=Err 原文、缺省回填+is_default）供段③ UI 文案对接。
    #[test]
    fn v31_1_endpoint_single_source_semantics() {
        assert_eq!(
            aurora_bootstrap::normalize_cloud_endpoint_input(Some(String::new()), None).unwrap(),
            (None, None)
        );
        assert_eq!(
            aurora_bootstrap::normalize_cloud_endpoint_input(Some("no-scheme".into()), None)
                .unwrap_err(),
            "端点须以 http(s):// 开头"
        );
        let (b, m, bd, md) = aurora_bootstrap::resolve_cloud_endpoint(&Default::default());
        assert_eq!(
            (b.as_str(), m.as_str()),
            (
                aurora_ai::cloud::DEFAULT_BASE_URL,
                aurora_ai::cloud::DEFAULT_MODEL
            )
        );
        assert!(bd && md);
    }
}
