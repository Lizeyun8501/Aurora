# 回执 · V30-#2 段① mobile AI key 两 FFI + 段② 档位实况（Leo · 2026-12-26）

**授权链**: TA 12-26 00:28 拍板「按照推荐的建议执行」（段② secret 档位=SealedKv 降级,Keystore 桥另卡）;
开工令 `acd4895`+形态注 `ec6b5b9`（Bravo）;段③ UI/桥已落 `790ab58`+就绪注 `3db7e5c`。
**领地**: mobile-ffi Rust + bootstrap 同源委托 + Java 壳（UniffiAppCore.java）——段③ UI/桥零碰。

## 一、FFI 实签名（供段③接——与 Bravo 790ab58 反射桥已对齐）

```rust
// crates/mobile-ffi/src/lib.rs —— impl UniffiAppCore（同步形,内部 runtime.block_on;JSON 串透传）
pub fn get_cloud_api_key_status(self: &Arc<Self>) -> String;
pub fn set_cloud_api_key(self: &Arc<Self>, key: String) -> String;   // 空串=清
// JNI（#[no_mangle] extern "system"）
Java_com_aurora_note_UniffiAppCore_nativeGetCloudApiKeyStatus(env, class, handle) -> jstring;
Java_com_aurora_note_UniffiAppCore_nativeSetCloudApiKey(env, class, handle, key: JString) -> jstring;
```
```java
// UniffiAppCore.java（Java 壳——反射桥 `core.getCloudApiKeyStatus()` / `core.setCloudApiKey(String)` 的目标）
public String getCloudApiKeyStatus();          // = nativeGetCloudApiKeyStatus(handle)
public String setCloudApiKey(String key);      // = nativeSetCloudApiKey(handle, key)
```

| 返回 | 形 |
|---|---|
| 状态 | `{"ok":true,"has_key":…,"alg":…\|null,"masked":"…尾4位"\|null,"active":…}` / `{"ok":false,"err":"<原文>"}` |
| 设置/清 | `{"ok":true}` / `{"ok":false,"err":"<原文>"}` |

- **key 永不回显**（仅尾 4 位,Unicode 字符级）;契约字段=desktop `CloudKeyStatus` snake_case 同形。
- 逻辑=desktop `ai_commands.rs` L274-313 等价: hydrate→`load_secret_from`（惰性迁移）→`sealed_non_empty`
  防线（seal 有而 key 无=`ok:false`「密钥已存但读取失败」,绝不降级为「未设置」）→`save_secret_to(User)`
  →`persist_secret_settings`→**热重建**（`reload_ai_cloud_with`——同会话即时生效）。
- 时序如实: persist 失败=本次未落盘;reload 失败=**密钥已存**但云端 provider 未重建（Err 文案点明,不回滚）。
- 降级模式（bootstrap 失败无 core/无密封器句柄）: 两 FFI 均 `{ok:false,err:"降级模式无 AI 密钥面"}`。

### 与开工令契约的偏差（如实）
1. **形态=同步 JSON 串**（形态注认可——「export 面按现有同步形」）,非 `async fn() -> Result<CloudKeyStatus, String>`
   typed 形: 段③ 反射桥 `String.valueOf(r)`——typed record/`Result` 经 toString/Continuation 均破 JSON;
   工程实况=uniffi 0.28 仅脚手架（`setup_scaffolding`+Record 派生）,导出面 67 个手写 JNI——照既有形。
   **未加 `uniffi::Record`/绑定生成**（同因）。
2. MainActivity 桥: 用 Bravo 790ab58 **反射桥自通**（`reflectCore("getCloudApiKeyStatus")`）——我 12-25
   夜先写的同名直调桥（`getCloudKeyStatus`/`setCloudKey`）已删,MainActivity.java 回上游态零 diff。

## 二、段② 档位披露（实况修正——卡面漂移）

**mobile 不需要新注入点**: shared bootstrap 装配 `RoutedSecretSealer::probe_or_vault(...)`,Android 分支=
`vault_only(vault)`（keychain.rs L266-269 `#[cfg(target_os = "android")]`）——**零 keychain/keystore 探测 ✓**
（契约意图达成）。

| 项 | 开工令卡面 | 实况 |
|---|---|---|
| 存储强度 | 「降级=明文等价存储」 | **`dek-v1`**: DEK 保管库密封（DEK 在 `data_dir/keys`,0600;Android 应用私有目录=沙箱边界）+ S-01 SealedKv 的 KV 层密封——**强度高于卡面** |
| `alg` 实值 | 「seal_alg 记录降级标识」 | `"dek-v1"`（**`mock_sealed_v1` 全仓不存在**） |
| UI 影响 | 「UI 需提示降级存储」 | AiKeySheet `degraded` 仅对 `mock_sealed_v1`/plaintext 类触发——`dek-v1` 走常规态（不谎称系统钥匙串）;**建议 Bravo**: mobile 侧 `degraded = has_key && alg !== 'keychain-v1'`（「未接入系统密钥库」在 mobile 恒真） |

- Android Keystore 硬件绑定=另卡（TA 拍板不阻塞）;mobile-ffi 取 `booted.secret_sealer` 单实例+`ai_provider`
  热替换句柄（full 模式同源提取;fallback=None）。
- bootstrap 改动仅一处: 新增无句柄形 `reload_ai_cloud_with(kv, sealer, provider)`,`BootedApp::reload_ai_cloud`
  **同源委托**（语义零变——桌面激活测覆盖;未触碰非 mobile 注入点）。

## 三、验证

| 项 | 结果 |
|---|---|
| `cargo clippy -p aurora-bootstrap -p aurora-mobile-ffi --all-targets -- -D warnings` | **RC=0**（本机 libdbus `vendored` 临时面,提交前移除） |
| `cargo fmt --check` ×2 crate | 0 |
| `cloud_key` 纯函数（rustc 隔离 harness——mobile-ffi 测二进制本机链不了先例） | **HARNESS_OK 20 断言**（harness 抓出我测试期望写错: 「密钥甲乙丙丁」6 字尾 4=「甲乙丙丁」——函数正确,期望已修） |
| `cloud_key` 四单测（`cargo test -p aurora-mobile-ffi --lib cloud_key`） | **4 passed / 0 failed,RC=0**（本机盘余 7G——mobile-ffi 测试二进制 744M **首次本机可链**;此前 SIGBUS 系盘红线非代码） |
| CI `455bc28` | **17/17 全绿**（Test(stable) 含 mobile-ffi lib 全量/Clippy/MSRV/desktop-check/windows-check/E2E top-paths+TS/DK-17 drill 全过——注记直连实读） |
| 段③ 对向（Bravo `251dde1`+收口注 `2923561`） | 反射桥名与本回执签名**完全一致零接线**;全收本回执两建议（顶层 ok 平铺解析/`degraded = has_key && alg !== 'keychain-v1'`）——vitest 9/9,tsc 0 |

## 四、TA 手测清单（mobile 真机——需真 key）

1. 设置页「AI 模型」行 → 浮层存 key → 状态行「已保存 …尾4位 · 云端 AI 已激活」（**无需重启**）
2. AI 面发一问 → 走云端;清 key → 状态「尚未配置密钥」即时,再问不再出云
3. 杀进程重开 → 状态与重启前一致（`dek-v1` 保管库形持久）
