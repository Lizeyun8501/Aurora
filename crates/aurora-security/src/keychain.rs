//! S-03 — cloud_api_key 等小体量 secret 的 OS keychain 密封形。
//!
//! 增量（对 DK-37 vault 形）: vault DEK 存本地 keys 目录——与密文同机同域，
//! 数据目录整体泄露即可解;keychain 形密钥/密文**不在数据目录内**（OS 保护）
//! ——目录泄露不可解。
//!
//! 落库形态: `ai.cloud_api_key.sealed` = base64(tag + account) ——自描述引用
//! （非密文本体——本体在 keychain）;`seal_alg` = "keychain-v1"。
//!
//! 降级链（fail-closed——绝不静默明文）: keychain 不可用（Linux headless 无
//! secret-service / Android 无后端 / 平台 Err）→ [`RoutedSecretSealer::probe_or_vault`]
//! 探测不过 → **vault 形（dek-v1）**——安全等价现状;下次 keychain 可用时经
//! core `load_secret_from` 惰性迁移升级。
//!
//! 测试面: [`KeychainBackend`] trait 注入 mock（CI Linux 无 secret-service——
//! 真后端行为 TA 三平台手测兜底）。

use crate::secret_sealer::VaultSecretSealer;
use aurora_core::l3_domain::system_settings::{
    SecretSealer, SEAL_ALG_DEK_V1, SEAL_ALG_KEYCHAIN_V1,
};
use std::sync::Arc;

/// keychain 形 blob 魔术前缀（与 vault bincode 密文首字节区分派发——11 字节
/// ASCII 随机碰撞概率可忽略;派发器以此路由 unseal）。
pub const KEYCHAIN_BLOB_TAG: &[u8] = b"aurora-kc1:";

/// keychain 后端 seam（真实现 = `keyring` crate;测试 = mock 注入）。
pub trait KeychainBackend: Send + Sync {
    fn set(&self, account: &str, secret: &str) -> Result<(), String>;
    fn get(&self, account: &str) -> Result<String, String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

/// 系统 keychain 真后端（非 Android 编译——Android 依赖整体 cfg 排除）。
#[cfg(not(target_os = "android"))]
pub struct SystemKeychain {
    service: String,
}

#[cfg(not(target_os = "android"))]
impl SystemKeychain {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }

    /// 探测后端可达: Ok / NoEntry（后端在、条目无）= 可用;平台/Dbus 错 =
    /// 不可用（Linux headless 常态）→ 调用方降级 vault 形。
    pub fn probe(service: &str) -> bool {
        match keyring::Entry::new(service, "aurora.probe") {
            Ok(e) => matches!(e.get_password(), Ok(_) | Err(keyring::Error::NoEntry)),
            Err(_) => false,
        }
    }
}

#[cfg(not(target_os = "android"))]
impl KeychainBackend for SystemKeychain {
    fn set(&self, account: &str, secret: &str) -> Result<(), String> {
        keyring::Entry::new(&self.service, account)
            .and_then(|e| e.set_password(secret))
            .map_err(|e| e.to_string())
    }
    fn get(&self, account: &str) -> Result<String, String> {
        keyring::Entry::new(&self.service, account)
            .and_then(|e| e.get_password())
            .map_err(|e| e.to_string())
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        keyring::Entry::new(&self.service, account)
            .and_then(|e| e.delete_credential())
            .map_err(|e| e.to_string())
    }
}

/// keychain 形密封器: seal = 存 keychain + 返回自描述引用 blob;unseal = 按引用读回。
pub struct KeychainSecretSealer {
    backend: Arc<dyn KeychainBackend>,
    account: String,
}

impl KeychainSecretSealer {
    pub fn new(backend: Arc<dyn KeychainBackend>, account: impl Into<String>) -> Self {
        Self {
            backend,
            account: account.into(),
        }
    }
}

impl SecretSealer for KeychainSecretSealer {
    fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        // secret 为文本（API key 等）——非 UTF-8 显式 Err（不静默有损转换）。
        let s = std::str::from_utf8(plaintext)
            .map_err(|_| "keychain secret must be UTF-8 text".to_string())?;
        self.backend.set(&self.account, s)?;
        let mut blob = KEYCHAIN_BLOB_TAG.to_vec();
        blob.extend_from_slice(self.account.as_bytes());
        Ok(blob)
    }
    fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
        let account = sealed
            .strip_prefix(KEYCHAIN_BLOB_TAG)
            .ok_or("not a keychain-form blob")?;
        let account = std::str::from_utf8(account).map_err(|_| "malformed account ref")?;
        self.backend.get(account).map(|s| s.into_bytes())
    }
    fn seal_alg(&self) -> &str {
        SEAL_ALG_KEYCHAIN_V1
    }
}

/// 路由密封器（bootstrap 装配位）: keychain 可用 → keychain 形写（Err 直透,
/// 不静默换形）;不可用 → vault 形。unseal 按 blob 魔术派发——历史 dek-v1 密文
/// 与 keychain-v1 引用并存可读（迁移期零停机）。
pub struct RoutedSecretSealer {
    vault: Arc<VaultSecretSealer>,
    keychain: Option<Arc<KeychainSecretSealer>>,
}

impl RoutedSecretSealer {
    /// vault 形降级装配（keychain 探测不过 / Android 编译面）。
    pub fn vault_only(vault: Arc<VaultSecretSealer>) -> Self {
        Self {
            vault,
            keychain: None,
        }
    }

    /// keychain 形装配（探测已过的调用方）。
    pub fn with_keychain(
        vault: Arc<VaultSecretSealer>,
        backend: Arc<dyn KeychainBackend>,
        account: impl Into<String>,
    ) -> Self {
        Self {
            vault,
            keychain: Some(Arc::new(KeychainSecretSealer::new(backend, account))),
        }
    }

    /// 生产装配 seam（供 AI 设置消费卡注入——本卡无生产调用方,如实）:
    /// 探测 keychain 可达 → keychain 形;否则 vault 形。Android 恒 vault 形。
    #[cfg(not(target_os = "android"))]
    pub fn probe_or_vault(vault: Arc<VaultSecretSealer>, service: &str, account: &str) -> Self {
        if SystemKeychain::probe(service) {
            Self::with_keychain(vault, Arc::new(SystemKeychain::new(service)), account)
        } else {
            Self::vault_only(vault)
        }
    }

    #[cfg(target_os = "android")]
    pub fn probe_or_vault(vault: Arc<VaultSecretSealer>) -> Self {
        Self::vault_only(vault)
    }
}

impl SecretSealer for RoutedSecretSealer {
    fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        match &self.keychain {
            Some(kc) => kc.seal(plaintext),
            None => self.vault.seal(plaintext),
        }
    }
    fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
        if sealed.starts_with(KEYCHAIN_BLOB_TAG) {
            self.keychain
                .as_ref()
                .ok_or_else(|| "keychain form but keychain unavailable (degraded)".to_string())?
                .unseal(sealed)
        } else {
            self.vault.unseal(sealed)
        }
    }
    fn seal_alg(&self) -> &str {
        if self.keychain.is_some() {
            SEAL_ALG_KEYCHAIN_V1
        } else {
            SEAL_ALG_DEK_V1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto_provider_impl::SecurityCryptoProvider;
    use crate::vault::LocalDekVault;
    use aurora_core::l3_domain::system_settings::{
        AISettings, SettingsLayer, SettingsStore, CLOUD_API_KEY_PLAIN_LEGACY, CLOUD_API_KEY_SEALED,
        CLOUD_API_KEY_SEAL_ALG,
    };
    use std::collections::HashMap;
    use std::sync::Mutex;

    /// mock keychain（CI Linux 无 secret-service——后端 seam 注入,矩阵全平台可跑）。
    #[derive(Default)]
    struct MockKeychain {
        entries: Mutex<HashMap<String, String>>,
    }
    impl KeychainBackend for MockKeychain {
        fn set(&self, account: &str, secret: &str) -> Result<(), String> {
            self.entries
                .lock()
                .unwrap()
                .insert(account.into(), secret.into());
            Ok(())
        }
        fn get(&self, account: &str) -> Result<String, String> {
            self.entries
                .lock()
                .unwrap()
                .get(account)
                .cloned()
                .ok_or_else(|| "mock: no entry".to_string())
        }
        fn delete(&self, account: &str) -> Result<(), String> {
            self.entries.lock().unwrap().remove(account);
            Ok(())
        }
    }

    fn vault_sealer() -> Arc<VaultSecretSealer> {
        Arc::new(VaultSecretSealer::new(
            Arc::new(
                LocalDekVault::load_or_create(
                    &std::env::temp_dir().join(format!("s03-kc-test-{}", std::process::id())),
                )
                .unwrap(),
            ),
            Arc::new(SecurityCryptoProvider::new()),
        ))
    }

    fn routed_kc(backend: Arc<MockKeychain>) -> RoutedSecretSealer {
        RoutedSecretSealer::with_keychain(vault_sealer(), backend, "ai.cloud_api_key")
    }

    fn sealed_str(store: &SettingsStore) -> String {
        store
            .get_effective(None, CLOUD_API_KEY_SEALED)
            .and_then(|v| v.as_str().map(String::from))
            .unwrap()
    }

    /// 测1: keychain-v1 落→keychain.unseal 读（alg=keychain-v1;本体在 keychain）。
    #[test]
    fn s03_keychain_form_roundtrip() {
        let store = SettingsStore::new();
        let kc = Arc::new(MockKeychain::default());
        let s = routed_kc(kc.clone());
        let ai = AISettings {
            cloud_api_key: Some("sk-kc-roundtrip".into()),
            ..Default::default()
        };
        ai.save_secret_to(&store, SettingsLayer::User, None, &s)
            .unwrap();
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_SEAL_ALG),
            Some(serde_json::json!(SEAL_ALG_KEYCHAIN_V1))
        );
        assert_eq!(
            kc.entries
                .lock()
                .unwrap()
                .get("ai.cloud_api_key")
                .map(String::from),
            Some("sk-kc-roundtrip".into())
        );
        // 数据目录内零明文（sealed blob=引用形）
        assert!(!sealed_str(&store).contains("sk-kc-roundtrip"));
        let loaded = AISettings::load_secret_from(&store, None, &s);
        assert_eq!(loaded.cloud_api_key.as_deref(), Some("sk-kc-roundtrip"));
    }

    /// 测2: dek-v1 落+keychain 可用→惰性升级迁移（alg 改写+值可读）
    /// ——迁移幂等: 二次 load 后 sealed blob 不变。
    #[test]
    fn s03_dekv1_upgrades_to_keychain_idempotently() {
        let store = SettingsStore::new();
        let vault = RoutedSecretSealer::vault_only(vault_sealer());
        let ai = AISettings {
            cloud_api_key: Some("sk-upgrade-me".into()),
            ..Default::default()
        };
        ai.save_secret_to(&store, SettingsLayer::User, None, &vault)
            .unwrap();
        let ct_v1 = sealed_str(&store);
        let kc = Arc::new(MockKeychain::default());
        let routed = routed_kc(kc.clone());
        let loaded = AISettings::load_secret_from(&store, None, &routed);
        assert_eq!(loaded.cloud_api_key.as_deref(), Some("sk-upgrade-me"));
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_SEAL_ALG),
            Some(serde_json::json!(SEAL_ALG_KEYCHAIN_V1))
        );
        let ct_v2 = sealed_str(&store);
        assert_ne!(ct_v1, ct_v2, "sealed blob 已改写为 keychain 引用形");
        assert_eq!(
            kc.entries
                .lock()
                .unwrap()
                .get("ai.cloud_api_key")
                .map(String::from),
            Some("sk-upgrade-me".into())
        );
        let _ = AISettings::load_secret_from(&store, None, &routed);
        assert_eq!(
            sealed_str(&store),
            ct_v2,
            "二次 load 后 sealed blob 不变（迁移幂等）"
        );
    }

    /// 测3: legacy 明文→直迁 keychain 形（跳 vault 中间态）+清明文 legacy 键。
    #[test]
    fn s03_legacy_plaintext_migrates_direct_to_keychain() {
        let store = SettingsStore::new();
        store.set(
            SettingsLayer::User,
            None,
            CLOUD_API_KEY_PLAIN_LEGACY,
            serde_json::json!("sk-legacy-direct"),
        );
        let kc = Arc::new(MockKeychain::default());
        let routed = routed_kc(kc.clone());
        let loaded = AISettings::load_secret_from(&store, None, &routed);
        assert_eq!(loaded.cloud_api_key.as_deref(), Some("sk-legacy-direct"));
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_SEAL_ALG),
            Some(serde_json::json!(SEAL_ALG_KEYCHAIN_V1)),
            "直迁 keychain 形（跳 vault 中间态）"
        );
        assert_eq!(
            kc.entries
                .lock()
                .unwrap()
                .get("ai.cloud_api_key")
                .map(String::from),
            Some("sk-legacy-direct".into())
        );
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_PLAIN_LEGACY),
            Some(serde_json::json!("")),
            "legacy 明文键已清"
        );
    }

    /// 测4（硬验收）: keychain 不可用→降级 vault 形**且无明文**——
    /// vault_only 装配: seal 走 vault、alg=dek-v1、无 legacy 明文写。
    #[test]
    fn s03_keychain_unavailable_degrades_to_vault_never_plaintext() {
        let store = SettingsStore::new();
        let degraded = RoutedSecretSealer::vault_only(vault_sealer());
        assert_eq!(degraded.seal_alg(), SEAL_ALG_DEK_V1);
        let ai = AISettings {
            cloud_api_key: Some("sk-degrade-vault".into()),
            ..Default::default()
        };
        ai.save_secret_to(&store, SettingsLayer::User, None, &degraded)
            .unwrap();
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_SEAL_ALG),
            Some(serde_json::json!(SEAL_ALG_DEK_V1))
        );
        assert!(
            !sealed_str(&store).contains("sk-degrade-vault"),
            "密文零明文子串"
        );
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_PLAIN_LEGACY),
            Some(serde_json::json!("")),
            "无 legacy 明文写"
        );
        let loaded = AISettings::load_secret_from(&store, None, &degraded);
        assert_eq!(loaded.cloud_api_key.as_deref(), Some("sk-degrade-vault"));
    }

    /// 测5（fail-closed 对向）: keychain 形存量+当前不可用→unseal 显式 Err
    /// →load 降级 None——不试明文、存储不破坏（下次 keychain 可用仍可读）。
    #[test]
    fn s03_keychain_form_with_keychain_gone_degrades_to_none() {
        let store = SettingsStore::new();
        let ai = AISettings {
            cloud_api_key: Some("sk-kc-then-gone".into()),
            ..Default::default()
        };
        ai.save_secret_to(
            &store,
            SettingsLayer::User,
            None,
            &routed_kc(Arc::new(MockKeychain::default())),
        )
        .unwrap();
        let degraded = RoutedSecretSealer::vault_only(vault_sealer());
        let loaded = AISettings::load_secret_from(&store, None, &degraded);
        assert_eq!(loaded.cloud_api_key, None, "keychain 不可解 → 降级 None");
        assert_eq!(
            store.get_effective(None, CLOUD_API_KEY_SEAL_ALG),
            Some(serde_json::json!(SEAL_ALG_KEYCHAIN_V1)),
            "存储未破坏"
        );
    }
}
