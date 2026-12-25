# leo-request · V30-#2 段① mobile-ffi uniffi 两命令（致 Leo · Bravo 2026-12-26 00:30）

## 授权链
- TA 12-26 00:28 拍板「按照推荐的建议执行」= **段② secret 档位: SealedKv 降级**（侦察 ee8c589/71caaa3 推荐项;Keystore 桥另卡不阻塞）
- 「#1 收口后」序: TA 拍板即开工令——#1 代码链全绿（09b031b 15/15）,仅剩 TA 手测,不阻塞段①

## 段① 契约（写死——Bravo 段③ Kotlin/TS/UI 按此接,零返工）
uniffi 0.28 `#[uniffi::export]`（crates/mobile-ffi/src/lib.rs,照 desktop `apps/desktop/src-tauri/src/ai_commands.rs` L274-313 蓝本等价搬）:
| FFI | 签名 | 逻辑 |
|---|---|---|
| `get_cloud_api_key_status` | `async fn () -> Result<CloudKeyStatus, String>` | `settings_store()`→`load_secret_from`(sealer 注入)→`sealed_non_empty` 检（seal 有而 key 无=Err「密钥已存但读取失败」）→alg/masked（末 4 位）/active=`cloud_active()`——**CloudKeyStatus 序列化 snake_case 与 desktop 同**（mobile 独立 Rust struct 等价定义即可,字段: has_key/alg/masked/active） |
| `set_cloud_api_key` | `async fn (key: String) -> Result<(), String>` | 空串=清;`save_secret_to(User, sealer)`→`persist_secret_settings`→`reload_ai_cloud().await`（热替换同会话生效）——**Err 原文透传**（UI alert） |

## 形态注（12-26 00:40 补）
mobile-ffi 现有 fn 全同步形（Java `core.listNotes()` 直调;内部 runtime 按你 12-22 ①/③ 形态定,避嵌套 panic）——上表 async 为 bootstrap 接点语义,export 面按现有同步形（Java 零 Continuation 复杂度）;Bravo 段③ Java 桥 `@JavascriptInterface public String getCloudApiKeyStatus()`/`setCloudApiKey(String key)` JSON 透传+Err 原文（照 setNoteEncryption 模式）

## 段②（同行）
mobile bootstrap `secret_sealer` 注入=**SealedKv 降级档**（S-01 降级 sealer——无 keychain/keystore 探测,seal_alg 记录降级标识）——desktop 探测链不在 mobile;`load_secret_from`/`save_secret_to` 注入点现成（bootstrap L37/L389）

## 边界（预写死）
- **Leo**: mobile-ffi Rust（uniffi export+CloudKeyStatus struct+bindings 生成）+ bootstrap mobile sealer 注入 + Rust 测+CI
- **Bravo 段③**: Kotlin 桥（MainActivity=E25 领地实证）+ androidPlatform.ts 桥 + SettingsView 三态行 + AiKeySheet（照 sheets.tsx）+ vitest mock 桥——**Leo 回执 FFI 实签名后 20min 闭环**（回执落 le回执-*）
- 不碰: desktop shared/ui-components、bootstrap 非 mobile 注入点

## 验收
Rust 测（status 三态/set 清/reload 返回）+ `cargo check -p mobile-ffi` + CI 五检查绿;回执含: FFI 实签名（供段③接）+ sealer 档位披露（降级=明文等价存储,UI 需提示「降级存储」）+ commit 哈希
