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
use parking_lot::RwLock;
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
    /// V29-#1 1c: 按引用 blob 删 keychain 条目（S-03 遗漏——清 key 不清条目=残留）。
    fn purge(&self, sealed: &[u8]) -> Result<(), String> {
        let account = sealed
            .strip_prefix(KEYCHAIN_BLOB_TAG)
            .ok_or("not a keychain-form blob")?;
        let account = std::str::from_utf8(account).map_err(|_| "malformed account ref")?;
        self.backend.delete(account)
    }
}

/// 路由密封器（bootstrap 装配位）: keychain 可用 → keychain 形写（Err 直透,
/// 不静默换形）;不可用 → vault 形。unseal 按 blob 魔术派发——历史 dek-v1 密文
/// 与 keychain-v1 引用并存可读（迁移期零停机）。
///
/// V29-#1 1b（R-β4①）: **惰性探测+按需重 probe**——此前 probe=装配期一次（早启
/// dbus 未就绪→整个会话 kc 形不可解,重启才恢复）。现: 首次使用时探测（Unknown）;
/// 探测失败=Unavailable（**写径不重试**——seal/seal_alg 走 vault 形,免每设置读写
/// 一次探测开销）;**unseal kc 形失败径强制重 probe**（会话内自愈——后端分钟级后
/// 可达即恢复,再败=Err 直透;重启仍为兜底）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum KcState {
    /// 尚未探测（惰性——首用才探）。
    Unknown,
    /// 探测通过,sealer 就绪。
    Available,
    /// 最近一次探测不过（写径沿用 vault 形;unseal kc 形径可重 probe）。
    Unavailable,
}

/// 探测闭包: Some(backend)=keychain 可达。生产=`SystemKeychain::probe`;测试注入。
pub type KcFactory = Arc<dyn Fn() -> Option<Arc<dyn KeychainBackend>> + Send + Sync>;

struct KcSlot {
    state: KcState,
    sealer: Option<Arc<KeychainSecretSealer>>,
}

pub struct RoutedSecretSealer {
    vault: Arc<VaultSecretSealer>,
    slot: RwLock<KcSlot>,
    /// None=eager 装配形（vault_only/with_keychain——探测结果已定,不可重 probe）。
    factory: Option<KcFactory>,
    account: String,
}

impl RoutedSecretSealer {
    fn new(
        vault: Arc<VaultSecretSealer>,
        state: KcState,
        sealer: Option<Arc<KeychainSecretSealer>>,
        factory: Option<KcFactory>,
        account: String,
    ) -> Self {
        Self {
            vault,
            slot: RwLock::new(KcSlot { state, sealer }),
            factory,
            account,
        }
    }

    /// vault 形降级装配（keychain 探测不过 / Android 编译面）。
    pub fn vault_only(vault: Arc<VaultSecretSealer>) -> Self {
        Self::new(vault, KcState::Unavailable, None, None, String::new())
    }

    /// keychain 形装配（backend 显式注入——探测已过的调用方/测试;eager 形）。
    pub fn with_keychain(
        vault: Arc<VaultSecretSealer>,
        backend: Arc<dyn KeychainBackend>,
        account: impl Into<String>,
    ) -> Self {
        Self::new(
            vault,
            KcState::Available,
            Some(Arc::new(KeychainSecretSealer::new(backend, account))),
            None,
            String::new(),
        )
    }

    /// 惰性探测装配（V29-#1 1b）: 构造零探测,首用才探;unseal kc 形失败径重 probe。
    pub fn probing(
        vault: Arc<VaultSecretSealer>,
        factory: KcFactory,
        account: impl Into<String>,
    ) -> Self {
        Self::new(vault, KcState::Unknown, None, Some(factory), account.into())
    }

    /// 当前 keychain 可用性状态（诊断/测试用;不触发探测——Unknown=未探或未用过）。
    pub fn kc_state(&self) -> KcState {
        self.slot.read().state
    }

    fn probe_into(&self, slot: &mut KcSlot) {
        let Some(f) = &self.factory else {
            // eager 形: 状态装配期已定。
            return;
        };
        match f() {
            Some(backend) => {
                slot.sealer = Some(Arc::new(KeychainSecretSealer::new(
                    backend,
                    self.account.clone(),
                )));
                slot.state = KcState::Available;
            }
            None => {
                slot.sealer = None;
                slot.state = KcState::Unavailable;
            }
        }
    }

    /// 取 keychain 密封器: Available 直取;Unknown 首探;Unavailable 仅 `reprobe`
    /// （unseal kc 形径）重探。写径（seal/seal_alg）`reprobe=false`——不重试。
    fn resolve(&self, reprobe: bool) -> Result<Option<Arc<KeychainSecretSealer>>, String> {
        {
            let g = self.slot.read();
            if let Some(k) = &g.sealer {
                return Ok(Some(k.clone()));
            }
            if g.state == KcState::Unavailable && !reprobe {
                return Ok(None);
            }
            // Unknown（首探）或 reprobe（自愈重探）→ 落写锁探测。
        }
        let mut g = self.slot.write();
        if g.sealer.is_none() {
            self.probe_into(&mut g);
        }
        Ok(g.sealer.clone())
    }

    /// 生产装配 seam（AI 设置消费卡注入）: **惰性**——构造期零 probe（早启 dbus
    /// 竞态不再会话级锁定）;探测闭包=R-β4② secret-service 持久后端可达性。
    #[cfg(not(target_os = "android"))]
    pub fn probe_or_vault(vault: Arc<VaultSecretSealer>, service: &str, account: &str) -> Self {
        let svc = service.to_string();
        Self::probing(
            vault,
            Arc::new(move || {
                SystemKeychain::probe(&svc)
                    .then(|| Arc::new(SystemKeychain::new(svc.clone())) as Arc<dyn KeychainBackend>)
            }),
            account,
        )
    }

    /// Android 恒 vault 形（keyring 依赖整体 cfg 排除）。签名与非 Android 对齐
    /// （service/account 忽略）——装配调用点免 cfg 分叉。
    #[cfg(target_os = "android")]
    pub fn probe_or_vault(vault: Arc<VaultSecretSealer>, _service: &str, _account: &str) -> Self {
        Self::vault_only(vault)
    }
}

impl SecretSealer for RoutedSecretSealer {
    fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
        match self.resolve(false)? {
            Some(kc) => kc.seal(plaintext),
            None => self.vault.seal(plaintext),
        }
    }
    fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
        if sealed.starts_with(KEYCHAIN_BLOB_TAG) {
            // kc 形: 可用→读;不可用→**强制重 probe**（R-β4① 会话内自愈）;再败 Err。
            match self.resolve(true)? {
                Some(kc) => kc.unseal(sealed),
                None => Err(
                    "keychain form but keychain unavailable (degraded; 系统钥匙串不可达——重启应用可恢复)"
                        .to_string(),
                ),
            }
        } else {
            self.vault.unseal(sealed)
        }
    }
    fn seal_alg(&self) -> &str {
        match self.resolve(false) {
            Ok(Some(_)) => SEAL_ALG_KEYCHAIN_V1,
            _ => SEAL_ALG_DEK_V1,
        }
    }
    /// V29-#1 1c: kc 形引用→删 keychain 条目（不可用=Err,调用方 warn——残留条目
    /// 为钥匙串侧债,本地 sealed 已清）;vault 形/未知形=Ok 无外部条目。
    fn purge(&self, sealed: &[u8]) -> Result<(), String> {
        if sealed.starts_with(KEYCHAIN_BLOB_TAG) {
            match self.resolve(false)? {
                Some(kc) => kc.purge(sealed),
                None => Err(
                    "keychain unavailable; keychain entry may remain (clear again once keychain is reachable)"
                        .to_string(),
                ),
            }
        } else {
            Ok(())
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

    // ===== V29-#1 段一 1b/1c: 惰性探测+重 probe（R-β4①）/ purge 径 =====
    use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

    /// 1b: 惰性探测——构造零探测,首次使用才探;Available 缓存（后续不重探）。
    #[test]
    fn v29_1_lazy_probe_on_first_use_then_cached() {
        let kc = Arc::new(MockKeychain::default());
        let calls = Arc::new(AtomicUsize::new(0));
        let (kc2, calls2) = (kc.clone(), calls.clone());
        let factory: KcFactory = Arc::new(move || {
            calls2.fetch_add(1, Ordering::SeqCst);
            Some(kc2.clone() as Arc<dyn KeychainBackend>)
        });
        let r = RoutedSecretSealer::probing(vault_sealer(), factory, "acct-lazy");
        assert_eq!(r.kc_state(), KcState::Unknown, "构造零探测");
        assert_eq!(calls.load(Ordering::SeqCst), 0);
        assert_eq!(r.seal_alg(), SEAL_ALG_KEYCHAIN_V1, "首用首探→keychain 形");
        assert_eq!(r.kc_state(), KcState::Available);
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        let blob = r.seal(b"sk-lazy").unwrap();
        assert!(blob.starts_with(KEYCHAIN_BLOB_TAG));
        assert_eq!(r.unseal(&blob).unwrap(), b"sk-lazy");
        assert_eq!(calls.load(Ordering::SeqCst), 1, "Available 缓存——不重探");
        assert_eq!(
            kc.entries
                .lock()
                .unwrap()
                .get("acct-lazy")
                .map(String::from),
            Some("sk-lazy".into())
        );
    }

    /// 1b（R-β4①）: 早启竞态会话内自愈——首探失败（Unavailable）→写径走 vault
    /// 且**不重试**;unseal kc 形→强制重 probe（再败直透 Err）;后端就绪后
    /// 再读即恢复,**无需重启**;自愈后写径亦转 keychain 形。
    #[test]
    fn v29_1_reprobe_recovers_within_session() {
        let kc = Arc::new(MockKeychain::default());
        kc.set("acct-race", "sk-raced").unwrap();
        let reachable = Arc::new(AtomicBool::new(false));
        let calls = Arc::new(AtomicUsize::new(0));
        let (kc2, reach2, calls2) = (kc.clone(), reachable.clone(), calls.clone());
        let factory: KcFactory = Arc::new(move || {
            calls2.fetch_add(1, Ordering::SeqCst);
            reach2
                .load(Ordering::SeqCst)
                .then(|| kc2.clone() as Arc<dyn KeychainBackend>)
        });
        let r = RoutedSecretSealer::probing(vault_sealer(), factory, "acct-race");
        assert_eq!(r.seal_alg(), SEAL_ALG_DEK_V1, "首探失败→vault 形");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        let blob = r.seal(b"x").unwrap();
        assert!(!blob.starts_with(KEYCHAIN_BLOB_TAG), "vault 形密文");
        assert_eq!(calls.load(Ordering::SeqCst), 1, "写径不重试");
        // kc 形引用（会话早于 dbus 就绪前所写）: 后端仍不可达→重探一次,再败 Err。
        let mut kc_blob = KEYCHAIN_BLOB_TAG.to_vec();
        kc_blob.extend_from_slice(b"acct-race");
        assert!(r.unseal(&kc_blob).is_err(), "再败直透 Err");
        assert_eq!(calls.load(Ordering::SeqCst), 2, "unseal kc 形径重 probe");
        assert_eq!(r.kc_state(), KcState::Unavailable);
        // 后端就绪（早启 dbus 竞态分钟级后）: 再读即自愈。
        reachable.store(true, Ordering::SeqCst);
        assert_eq!(r.unseal(&kc_blob).unwrap(), b"sk-raced");
        assert_eq!(calls.load(Ordering::SeqCst), 3);
        assert_eq!(r.kc_state(), KcState::Available);
        assert_eq!(
            r.seal_alg(),
            SEAL_ALG_KEYCHAIN_V1,
            "自愈后写径转 keychain 形"
        );
    }

    /// 1c: purge——kc 形引用→删条目;vault 形=Ok 无外部条目;不可用=Err
    /// （残留可感,不静默 Ok）。
    #[test]
    fn v29_1_purge_deletes_entry_or_reports_unavailable() {
        let kc = Arc::new(MockKeychain::default());
        let r = RoutedSecretSealer::with_keychain(vault_sealer(), kc.clone(), "acct-p");
        let blob = r.seal(b"sk-p").unwrap();
        assert!(kc.entries.lock().unwrap().contains_key("acct-p"));
        r.purge(&blob).unwrap();
        assert!(
            !kc.entries.lock().unwrap().contains_key("acct-p"),
            "条目已删"
        );
        let vault_blob = RoutedSecretSealer::vault_only(vault_sealer())
            .seal(b"v")
            .unwrap();
        r.purge(&vault_blob).expect("vault 形无外部条目");
        let gone = RoutedSecretSealer::vault_only(vault_sealer());
        assert!(gone.purge(&blob).is_err(), "不可用→Err 可感");
    }
}
