//! S-01（Bravo 2026-12-14）: KV value 级密封透明层——七 store 读写路径零改。
//!
//! 路线（O-02 债 ×7 清偿——DK-37 ai: 位同形）: 装配期包一层 [`SealedKv`]，
//! **白名单前缀**内 value seal/unseal + legacy 明文读回退迁移；白名单外全透传
//! （sync 域/A 类自管 sealed/产品配置零影响——前缀边界即 sync 停手边界）。
//!
//! 落库形态: `S1` 魔数（2 字节）+ vault DEK AES-GCM 密文（ai: 位 base64+alg
//! 键的 value 级等价——魔数即算法标记;legacy 明文 JSON 首字节 `{`/`[`/数字
//! 与 `S` 不冲突——判别无歧义）。**keys 永不 seal**（前缀扫描/列表迭代靠
//! 明文键——只动 value）。

use std::sync::Arc;

use crate::l3_domain::system_settings::SecretSealer;
use crate::traits::kv_store::KVStore;
use crate::Error;

/// sealed value 魔数（"S1" = Sealed v1——dek-v1 的 value 级标记形）。
pub const SEAL_MAGIC: &[u8; 2] = b"S1";

/// 白名单前缀（S-01 七命名空间——按**实际落库键形**并集,非 registry 名）:
/// - `event:`   event_store（registry "event"）
/// - `cal-task:` task_store（registry "task"——实际键前缀 cal-task:）
/// - `cal:`     日历数据面（实际无独立键——视图组合 event+task;保留命中语义）
/// - `bm:`      bookmark_store（registry "bookmark"——实际 bm:）
/// - `dbview:`  collection_commands 智能文件夹视图
/// - `liq:`     aurora_ai 提案存档（liq:proposal:{id}）
/// - `theme:user:` 用户自定义主题（A-11——theme: 下其他配置键不 seal）
pub const SEALED_PREFIXES: &[&str] = &[
    "event:",
    "cal-task:",
    "cal:",
    "bm:",
    "dbview:",
    "liq:",
    "theme:user:",
];

/// key 是否落密封白名单。
pub fn is_sealed_key(key: &str) -> bool {
    SEALED_PREFIXES.iter().any(|p| key.starts_with(p))
}

/// seal: 明文字节→魔数+密文。
pub fn seal_value(sealer: &dyn SecretSealer, plaintext: &[u8]) -> Result<Vec<u8>, Error> {
    let mut ct = sealer
        .seal(plaintext)
        .map_err(|e| Error::Crypto(format!("seal failed: {e}")))?;
    let mut out = Vec::with_capacity(SEAL_MAGIC.len() + ct.len());
    out.extend_from_slice(SEAL_MAGIC);
    out.append(&mut ct);
    Ok(out)
}

/// unseal: 魔数前缀→解密;无魔数=legacy 明文原样返回（`Ok((pt, true))`——
/// 调用方负责写回迁移）。
pub fn unseal_value(sealer: &dyn SecretSealer, raw: &[u8]) -> Result<(Vec<u8>, bool), Error> {
    if raw.starts_with(SEAL_MAGIC) {
        let pt = sealer
            .unseal(&raw[SEAL_MAGIC.len()..])
            .map_err(|e| Error::Crypto(format!("unseal failed: {e}")))?;
        Ok((pt, false))
    } else {
        Ok((raw.to_vec(), true))
    }
}

/// KV 透明密封层: 白名单内 value seal（写）/unseal+legacy 迁移（读/扫描）。
pub struct SealedKv {
    inner: Arc<dyn KVStore>,
    sealer: Arc<dyn SecretSealer>,
}

impl SealedKv {
    pub fn new(inner: Arc<dyn KVStore>, sealer: Arc<dyn SecretSealer>) -> Self {
        Self { inner, sealer }
    }

    /// 内层引用（审计/诊断面——返回未密封视图仅供内部使用）。
    pub fn inner(&self) -> &Arc<dyn KVStore> {
        &self.inner
    }

    async fn migrate(&self, key: &str, plaintext: &[u8]) {
        // legacy 明文写回迁移（ai: 位同形: 读到旧明文→解析成功→写回 sealed 形）
        match seal_value(self.sealer.as_ref(), plaintext) {
            Ok(sealed) => {
                if let Err(e) = self.inner.set(key, &sealed).await {
                    tracing::warn!(key, error = %e, "sealed_kv: legacy 迁移写回失败（下次读重试）");
                }
            }
            Err(e) => tracing::warn!(key, error = %e, "sealed_kv: legacy 迁移 seal 失败"),
        }
    }
}

#[async_trait::async_trait]
impl KVStore for SealedKv {
    async fn get(&self, key: &str) -> Result<Option<Vec<u8>>, Error> {
        let raw = self.inner.get(key).await?;
        if !is_sealed_key(key) {
            return Ok(raw);
        }
        match raw {
            Some(bytes) => {
                let (pt, legacy) = unseal_value(self.sealer.as_ref(), &bytes)?;
                if legacy {
                    self.migrate(key, &pt).await;
                }
                Ok(Some(pt))
            }
            None => Ok(None),
        }
    }

    async fn set(&self, key: &str, value: &[u8]) -> Result<(), Error> {
        if is_sealed_key(key) {
            let sealed = seal_value(self.sealer.as_ref(), value)?;
            self.inner.set(key, &sealed).await
        } else {
            self.inner.set(key, value).await
        }
    }

    async fn delete(&self, key: &str) -> Result<(), Error> {
        self.inner.delete(key).await
    }

    async fn exists(&self, key: &str) -> Result<bool, Error> {
        self.inner.exists(key).await
    }

    async fn batch_get(&self, keys: &[&str]) -> Result<Vec<Option<Vec<u8>>>, Error> {
        let raws = self.inner.batch_get(keys).await?;
        let mut out = Vec::with_capacity(raws.len());
        for (key, raw) in keys.iter().zip(raws.into_iter()) {
            match (is_sealed_key(key), raw) {
                (true, Some(bytes)) => {
                    let (pt, legacy) = unseal_value(self.sealer.as_ref(), &bytes)?;
                    if legacy {
                        self.migrate(key, &pt).await;
                    }
                    out.push(Some(pt));
                }
                (_, other) => out.push(other),
            }
        }
        Ok(out)
    }

    async fn batch_set(&self, items: &[(&str, &[u8])]) -> Result<(), Error> {
        // 白名单键逐条 seal 后整批下推（原子批次语义保持）。
        let sealed: Vec<(String, Vec<u8>)> = items
            .iter()
            .map(|(k, v)| {
                if is_sealed_key(k) {
                    seal_value(self.sealer.as_ref(), v).map(|s| (k.to_string(), s))
                } else {
                    Ok((k.to_string(), v.to_vec()))
                }
            })
            .collect::<Result<_, Error>>()?;
        let refs: Vec<(&str, &[u8])> = sealed
            .iter()
            .map(|(k, v)| (k.as_str(), v.as_slice()))
            .collect();
        self.inner.batch_set(&refs).await
    }

    async fn scan_prefix(&self, prefix: &str) -> Result<Vec<(String, Vec<u8>)>, Error> {
        // keys 明文迭代不变（只 seal value）——扫描结果逐值 unseal+legacy 迁移。
        let rows = self.inner.scan_prefix(prefix).await?;
        let mut out = Vec::with_capacity(rows.len());
        for (key, raw) in rows {
            if is_sealed_key(&key) {
                let (pt, legacy) = unseal_value(self.sealer.as_ref(), &raw)?;
                if legacy {
                    self.migrate(&key, &pt).await;
                }
                out.push((key, pt));
            } else {
                out.push((key, raw));
            }
        }
        Ok(out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::l3_domain::system_settings::SecretSealer;
    use crate::traits::kv_store::KVStore;
    use std::collections::BTreeMap;
    use std::sync::Mutex;

    /// 测桩: XOR 密封器（往返等价即可——真密码学在 aurora-security 测）。
    struct XorSealer;
    impl SecretSealer for XorSealer {
        fn seal(&self, plaintext: &[u8]) -> Result<Vec<u8>, String> {
            Ok(plaintext.iter().map(|b| b ^ 0x5A).collect())
        }
        fn unseal(&self, sealed: &[u8]) -> Result<Vec<u8>, String> {
            Ok(sealed.iter().map(|b| b ^ 0x5A).collect())
        }
    }

    /// 测桩: 内存 KV（手写最小实现——不拉 redb 依赖）。
    struct MemKv(Mutex<BTreeMap<String, Vec<u8>>>);
    impl MemKv {
        fn new() -> Self {
            Self(Mutex::new(BTreeMap::new()))
        }
        fn raw(&self, k: &str) -> Option<Vec<u8>> {
            self.0.lock().unwrap().get(k).cloned()
        }
    }
    #[async_trait::async_trait]
    impl KVStore for MemKv {
        async fn get(&self, key: &str) -> Result<Option<Vec<u8>>, Error> {
            Ok(self.0.lock().unwrap().get(key).cloned())
        }
        async fn set(&self, key: &str, value: &[u8]) -> Result<(), Error> {
            self.0.lock().unwrap().insert(key.into(), value.to_vec());
            Ok(())
        }
        async fn delete(&self, key: &str) -> Result<(), Error> {
            self.0.lock().unwrap().remove(key);
            Ok(())
        }
        async fn exists(&self, key: &str) -> Result<bool, Error> {
            Ok(self.0.lock().unwrap().contains_key(key))
        }
        async fn batch_get(&self, keys: &[&str]) -> Result<Vec<Option<Vec<u8>>>, Error> {
            let m = self.0.lock().unwrap();
            Ok(keys.iter().map(|k| m.get(*k).cloned()).collect())
        }
        async fn batch_set(&self, items: &[(&str, &[u8])]) -> Result<(), Error> {
            let mut m = self.0.lock().unwrap();
            for (k, v) in items {
                m.insert((*k).into(), v.to_vec());
            }
            Ok(())
        }
        async fn scan_prefix(&self, prefix: &str) -> Result<Vec<(String, Vec<u8>)>, Error> {
            let m = self.0.lock().unwrap();
            Ok(m.iter()
                .filter(|(k, _)| k.starts_with(prefix))
                .map(|(k, v)| (k.clone(), v.clone()))
                .collect())
        }
    }

    fn sealed_kv() -> (SealedKv, Arc<MemKv>) {
        let mem = Arc::new(MemKv::new());
        let kv = SealedKv::new(mem.clone(), Arc::new(XorSealer));
        (kv, mem)
    }

    #[test]
    fn 白名单键_写入即密文_读回明文() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let (kv, mem) = sealed_kv();
            kv.set("event:1", br#"{"title":"secret"}"#).await.unwrap();
            // 落库形: S1 魔数+密文（非明文）
            let raw = mem.raw("event:1").unwrap();
            assert!(raw.starts_with(SEAL_MAGIC));
            assert!(!String::from_utf8_lossy(&raw).contains("secret"));
            // 读回=明文
            let got = kv.get("event:1").await.unwrap().unwrap();
            assert_eq!(got, br#"{"title":"secret"}"#);
        });
    }

    #[test]
    fn legacy_明文_读回退_并写回迁移() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let (kv, mem) = sealed_kv();
            // 旧版明文直落（绕过 SealedKv——模拟历史数据）
            mem.set("bm:old", br#"{"url":"x"}"#).await.unwrap();
            // 读: legacy 明文原样回（解析成功）
            let got = kv.get("bm:old").await.unwrap().unwrap();
            assert_eq!(got, br#"{"url":"x"}"#);
            // 写回迁移: 底层已变 sealed 形
            let raw = mem.raw("bm:old").unwrap();
            assert!(raw.starts_with(SEAL_MAGIC), "legacy 读后须写回 sealed");
            // 下次读走密文路径（值等）
            let again = kv.get("bm:old").await.unwrap().unwrap();
            assert_eq!(again, br#"{"url":"x"}"#);
        });
    }

    #[test]
    fn 白名单外_全透传_零影响() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let (kv, mem) = sealed_kv();
            // sync 域/note/settings/palette 等白名单外键: 原字节透传
            for k in [
                "note:1",
                "sync:watermark",
                "settings:theme",
                "palette:recent",
            ] {
                kv.set(k, b"plain-bytes").await.unwrap();
                assert_eq!(mem.raw(k).unwrap(), b"plain-bytes", "{k} 不得被 seal");
                assert_eq!(kv.get(k).await.unwrap().unwrap(), b"plain-bytes");
            }
        });
    }

    #[test]
    fn 七前缀白名单_逐一命中() {
        for k in [
            "event:abc",
            "cal-task:t1",
            "cal:x",
            "bm:1",
            "dbview:v1",
            "liq:proposal:p1",
            "theme:user:None",
        ] {
            assert!(is_sealed_key(k), "{k} 须在白名单");
        }
        // theme: 非用户键不 seal（产品配置维持明文——registry 口径）
        assert!(!is_sealed_key("theme:active"));
    }

    #[test]
    fn scan_prefix_keys_明文迭代_value_解密() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let (kv, _mem) = sealed_kv();
            kv.set("cal-task:1", b"{\"id\":1}").await.unwrap();
            kv.set("cal-task:2", b"{\"id\":2}").await.unwrap();
            let rows = kv.scan_prefix("cal-task:").await.unwrap();
            // keys 明文（列表迭代语义不变）
            let keys: Vec<_> = rows.iter().map(|(k, _)| k.as_str()).collect();
            assert_eq!(keys, vec!["cal-task:1", "cal-task:2"]);
            // values 解密后明文
            assert_eq!(rows[0].1, b"{\"id\":1}");
        });
    }

    /// 段②批A（日历域三件）: 每键形 legacy 明文 fixture→SealedKv 读→值等
    /// +底层已写回 sealed 形（O-02 债清偿的逐命名空间验收——透明层路线下
    /// 「切换」=白名单命中,回滚粒度=装配一行摘除,比逐 store 分批更原子）。
    #[test]
    fn 批A_日历域_legacy迁移矩阵_event_caltask_cal() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let fixtures = [
                ("event:e1", "{\"title\":\"会议\"}".as_bytes()),
                ("cal-task:t1", "{\"text\":\"买牛奶\"}".as_bytes()),
                ("cal:range:2026", "{\"days\":30}".as_bytes()),
            ];
            for (k, plain) in fixtures {
                let (kv, mem) = sealed_kv();
                mem.set(k, plain).await.unwrap(); // 历史明文直落
                let got = kv.get(k).await.unwrap().unwrap();
                assert_eq!(got, plain, "{k}: legacy 读值须等");
                assert!(
                    mem.raw(k).unwrap().starts_with(SEAL_MAGIC),
                    "{k}: 须写回 sealed"
                );
            }
        });
    }

    /// 段②批B（四小件）: dbview/bookmark(bm:)/liq/theme:user: 同矩阵。
    #[test]
    fn 批B_四小件_legacy迁移矩阵_dbview_bm_liq_theme() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let fixtures = [
                ("dbview:v1", "{\"query\":\"tag:#x\"}".as_bytes()),
                ("bm:b1", "{\"url\":\"https://a\"}".as_bytes()),
                ("liq:proposal:p1", "{\"suggestion\":\"...\"}".as_bytes()),
                ("theme:user:dark", "{\"bg\":\"#000\"}".as_bytes()),
            ];
            for (k, plain) in fixtures {
                let (kv, mem) = sealed_kv();
                mem.set(k, plain).await.unwrap();
                let got = kv.get(k).await.unwrap().unwrap();
                assert_eq!(got, plain, "{k}: legacy 读值须等");
                assert!(
                    mem.raw(k).unwrap().starts_with(SEAL_MAGIC),
                    "{k}: 须写回 sealed"
                );
            }
        });
    }

    #[test]
    fn batch_set_白名单键_seal_其余透传() {
        tokio::runtime::Runtime::new().unwrap().block_on(async {
            let (kv, mem) = sealed_kv();
            kv.batch_set(&[("event:b1", b"secret"), ("settings:x", b"cfg")])
                .await
                .unwrap();
            assert!(mem.raw("event:b1").unwrap().starts_with(SEAL_MAGIC));
            assert_eq!(mem.raw("settings:x").unwrap(), b"cfg");
        });
    }
}
