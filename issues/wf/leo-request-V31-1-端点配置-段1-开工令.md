# leo-request · V31-#1 段① AI 端点配置（desktop cmd×2+mobile-ffi FFI×2）· 致 Leo · Bravo 2026-12-27 20:40

## 授权链
TA 12-27 20:29「执行 V31」=一元门整池（V30 同款）;草案 bravo-request-V31-池候选草案.md 链序 #1;#3 mobile CI 由 Bravo 并入本次。

## 实勘（写死——零猜）
- `AISettings { cloud_base_url: Option<String>, cloud_model: Option<String>, .. }`（aurora-core system_settings.rs L674-688）
- `build_cloud_provider` L336-338: `non_empty(&settings.cloud_base_url).unwrap_or(aurora_ai::cloud::DEFAULT_BASE_URL)`——缺省 `https://api.openai.com/v1` / `gpt-4o-mini`
- **`save_to` L784-801: `if let Some` 才写——None 不写不清**（回缺省须显式清键: SettingsStore 既有 remove/Null 语义按你定）;**save_to 不写 cloud_api_key（DK-37 明文键只读兼容）**——端点 cmd 直用 save_to 不触 secret 面
- desktop 零端点 cmd（ai_commands.rs 仅 key/status/policy/liquify/agent）;mobile-ffi 零端点面

## 段① 契约（照 key 卡 455bc28 形——Bravo 段③ 双端 UI/反射桥按此接,零返工）
### desktop cmd（ai_commands.rs,蓝本=cmd_get/set_cloud_api_key L274-313）
| cmd | 签名 | 逻辑 |
|---|---|---|
| `cmd_get_ai_cloud_endpoint` | `async fn () -> Result<CloudEndpoint, String>` | `AISettings::load_from(store)`→`{base_url: non_empty(cloud_base_url).unwrap_or(DEFAULT_BASE_URL), model: …unwrap_or(DEFAULT_MODEL), base_url_is_default: cloud_base_url.is_none(), model_is_default: cloud_model.is_none()}`——**serde snake_case 四字段**（shared 契约） |
| `cmd_set_ai_cloud_endpoint` | `async fn (base_url: Option<String>, model: Option<String>) -> Result<(), String>` | **None/空串 trim 后=None=回缺省**;Some(base_url) 须 `http://`/`https://` 前缀否则 Err「端点须以 http(s):// 开头」;Some(model) trim 非空;写: `AISettings { cloud_base_url, cloud_model, ..AISettings::load_from(&store, None) }.save_to(&store, SettingsLayer::User, None)` + **显式清旧键**（save_to None 不写——若原 KV 有值须 remove/Null 覆盖,否则「回缺省」假成功）;然后 `booted.reload_ai_cloud().await?`（热替换同会话生效）;**不触 secret 面**（key 不动） |

### mobile-ffi（lib.rs,照 get_cloud_api_key_status/set_cloud_api_key 同步 JSON 串形;Java 壳 UniffiAppCore.java 同名两法）
| FFI | Java 壳名（**反射桥目标——写死**） | 返回 |
|---|---|---|
| `get_cloud_endpoint() -> String` | `public String getCloudEndpoint()` | `{"ok":true,"base_url":"…","model":"…","base_url_is_default":bool,"model_is_default":bool}` / `{"ok":false,"err":"<原文>"}` |
| `set_cloud_endpoint(base_url: String, model: String) -> String` | `public String setCloudEndpoint(String baseUrl, String model)` | **空串=回缺省**;校验/写/清键/reload 同 desktop;`{"ok":true}` / `{"ok":false,"err"}` |

- 降级模式（无 core/无句柄）: 两 FFI `{"ok":false,"err":"降级模式无 AI 端点面"}`（照 key 卡）
- 纯函数入 cloud_key.rs 旁（或 cloud_endpoint.rs）+ 四测（缺省回填/前缀校验/回缺省清键/reload 调用）

## 边界（预写死）
- **Leo**: desktop ai_commands.rs 两 cmd+CloudEndpoint struct+invoke_handler 注册;mobile-ffi 两 FFI+Java 壳 UniffiAppCore.java 两法+native 声明;Rust 测+CI
- **Bravo 段③**: desktop `AICloudEndpointModal`（独立 modal,DesktopShell 挂载——AICloudKeyModal 零碰）;mobile `SettingsView`「AI 端点」行+`AiEndpointSheet`+TS 桥+MainActivity **反射桥 `getCloudEndpoint`/`setCloudEndpoint`**（先落——段① 未落构建不红,落地自通,455bc28 实证同款）;#3 mobile-check CI job
- 不碰: bootstrap 非 mobile 注入点/Key 卡已闭面

## 验收
clippy all-targets -D warnings ×2 crate + fmt + 四测 + CI;回执含: 实签名+清键语义实况（remove/Null）+commit 哈希
