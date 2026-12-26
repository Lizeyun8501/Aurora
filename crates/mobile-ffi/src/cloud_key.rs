//! V30-#2 段①: 移动端云端 AI 密钥面——纯函数（状态/失败 JSON 成形+尾 4 位掩码）。
//!
//! 契约: 桌面 `CloudKeyStatus`（desktop `ai_commands`）**同形 snake_case**——
//! `has_key`/`alg`/`masked`/`active`;**key 永不回显**（仅尾 4 位掩码）。
//! 失败形 `{ok:false,err}` 与 V29-#5 `enc_result_json` 同款——**Err 原文透传**。
//! 本模块零 FFI/runtime 依赖——rustc 直编 harness 可验（mobile-ffi 测试二进制
//! 本机不可链: ld SIGBUS/盘红线先例）。

/// 尾 4 位掩码（Unicode 字符级,防切字节）;短于 4 位全显。
/// 同 `desktop ai_commands::mask_tail4`（两处同形——抽公共件随 UI 共享卡）。
pub fn mask_tail4(key: &str) -> String {
    let chars: Vec<char> = key.chars().collect();
    let t: String = chars.iter().rev().take(4).rev().collect();
    format!("…{t}")
}

/// 状态 JSON（成功形: `ok` + 四字段;`alg`/`masked` 可为 null）。
pub fn status_json(
    has_key: bool,
    alg: Option<&str>,
    masked: Option<String>,
    active: bool,
) -> serde_json::Value {
    serde_json::json!({
        "ok": true,
        "has_key": has_key,
        "alg": alg,
        "masked": masked,
        "active": active,
    })
}

/// 失败形 `{ok:false,err}`——err 原文透传（调用方按读取/保存失败呈现,不吞）。
pub fn err_json(err: &str) -> serde_json::Value {
    serde_json::json!({ "ok": false, "err": err })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn v30_2_mask_tail4_ascii_short_unicode() {
        assert_eq!(mask_tail4("sk-abcdef1234"), "…1234");
        assert_eq!(mask_tail4("abc"), "…abc", "短于 4 位全显");
        assert_eq!(mask_tail4(""), "…");
        assert_eq!(
            mask_tail4("密钥甲乙丙丁"),
            // 6 个汉字取尾 4（字符级——非字节级: 每字 3 字节,字节切会碎成乱码）
            "…甲乙丙丁",
            "Unicode 字符级不切字节"
        );
    }

    #[test]
    fn v30_2_status_json_contract_matches_desktop() {
        let v = status_json(true, Some("dek-v1"), Some(mask_tail4("sk-1234")), false);
        assert_eq!(v["ok"], serde_json::json!(true));
        assert_eq!(v["has_key"], serde_json::json!(true));
        assert_eq!(v["alg"], serde_json::json!("dek-v1"));
        assert_eq!(v["masked"], serde_json::json!("…1234"));
        assert_eq!(v["active"], serde_json::json!(false));
        // 无 key 形: alg 可现值/可 null,masked 恒 null,has_key false
        let none = status_json(false, None, None, false);
        assert!(none["alg"].is_null() && none["masked"].is_null());
        assert_eq!(none["has_key"], serde_json::json!(false));
    }

    #[test]
    fn v30_2_err_json_raw_passthrough() {
        let v = err_json("密钥已存但读取失败（保管库锁定或系统钥匙串不可用）");
        assert_eq!(v["ok"], serde_json::json!(false));
        assert_eq!(
            v["err"],
            serde_json::json!("密钥已存但读取失败（保管库锁定或系统钥匙串不可用）")
        );
        let s = v.to_string();
        assert!(
            s.contains("读取失败"),
            "Err 原文必须在 JSON 串内（透传不吞）"
        );
    }

    /// key 不回显: 掩码串仅含尾 4 位——状态 JSON 全串不含 key 前缀。
    #[test]
    fn v30_2_key_never_echoed() {
        let key = "sk-PROLOGUE-secret-9876";
        let s = status_json(true, Some("dek-v1"), Some(mask_tail4(key)), true).to_string();
        assert!(
            !s.contains("PROLOGUE") && !s.contains("secret-9876"),
            "仅尾 4 位可见: {s}"
        );
        assert!(s.contains("…9876"));
    }
}
