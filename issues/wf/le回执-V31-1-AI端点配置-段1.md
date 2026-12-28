# 回执 · V31-#1 段① AI 端点配置（desktop cmd×2 + mobile-ffi FFI×2）· Leo · 2026-12-28

**授权链**: TA 12-27 20:29「执行 V31」一元门整池;开工令 `08d0359`（Bravo）;段③ 双端 UI 已落
（mobile `7bfb299` / desktop `8b2e969`）——本回执签名均按其桥实际调用名核对后落地。
**commit**: `edad339`。**领地**: desktop cmd/struct/注册 + mobile-ffi FFI/JNI/纯函数 + Java 壳 +
bootstrap 端点单源函数（新增,非注入点）;段③ UI/MainActivity 零碰。

## 一、实签名（供段③接——已对齐,零接线）

```rust
// desktop ai_commands.rs（Tauri 命令;JS invoke('cmd_set_ai_cloud_endpoint', { baseUrl, model })——camelCase 实参默认映射 ✓）
#[derive(serde::Serialize)] pub struct CloudEndpoint { pub base_url: String, pub model: String,
    pub base_url_is_default: bool, pub model_is_default: bool }
pub async fn cmd_get_ai_cloud_endpoint() -> Result<CloudEndpoint, String>;
pub async fn cmd_set_ai_cloud_endpoint(base_url: Option<String>, model: Option<String>) -> Result<(), String>;
```
```rust
// mobile-ffi lib.rs（同步 JSON 串形——反射桥 String.valueOf 同 key 卡）
impl UniffiAppCore { pub fn get_cloud_endpoint(self: &Arc<Self>) -> String;
                     pub fn set_cloud_endpoint(self: &Arc<Self>, base_url: String, model: String) -> String; }
Java_com_aurora_note_UniffiAppCore_nativeGetCloudEndpoint(env, class, handle) -> jstring;
Java_com_aurora_note_UniffiAppCore_nativeSetCloudEndpoint(env, class, handle, base_url: JString, model: JString) -> jstring;
```
```java
// UniffiAppCore.java（反射桥目标——getCloudEndpoint()/setCloudEndpoint(String,String)）
public String getCloudEndpoint();                      // = nativeGetCloudEndpoint(handle)
public String setCloudEndpoint(String baseUrl, String model); // = nativeSetCloudEndpoint(handle, baseUrl, model)
```

| 面 | 成功 | 失败（Err **原文透传**） |
|---|---|---|
| 状态 | desktop: 四键 snake_case 平铺 / mobile: `{ok:true,base_url,model,base_url_is_default,model_is_default}`（**缺省已回填**;`*_is_default`=KV 未设） | desktop `Err(String)` / mobile `{ok:false,err}`（降级模式=`降级模式无 AI 端点面`;视图不可读=`AI 设置视图读取失败: …`） |
| 设置 | desktop `Ok(())` / mobile `{"ok":true}`——写后**热重建**（同会话生效） | 校验: `端点须以 http(s):// 开头`（**未写**）;持久化/重建: `{kv_key}: 写回失败: …` 等 |

**逐字段语义**（desktop 两 `Option` / mobile 两 `String`）: `None`/空串/纯空白 = **该字段回缺省**;
`base_url` 有值须 `http://`/`https://` 开头（scheme 按 RFC 3986 大小写不敏感,原串保留）;`model` trim 后非空。
——两端均传全量两参（段③ UI 即如此）,不存在「只改一字段」的第三态。

## 二、清键语义实况（**与开工令卡面出入——如实**）

卡面: desktop「`AISettings{..}.save_to`」;勘: **`save_to` 的 `if let Some` 才写、None 不写不清**,
且 `persist_secret_settings` 只写有值键→「回缺省」只在本会话成立,**下次启动 hydrate 把旧值读回**。
本实现: `None`/空串 = 显式 `unset` 视图键 + **KV `delete`**（`persist_ai_cloud_endpoint`;幂等,键不存在亦 Ok）
——跨「重启」实测仍是缺省（`v31_1_endpoint_roundtrip_clear_and_reload`）。`remove/Null` 语义 = **delete**。

## 三、单源与边界

- `aurora-bootstrap`: `normalize_cloud_endpoint_input` / `resolve_cloud_endpoint`（与 `build_cloud_provider`
  同缺省常量 `OpenAiCompat DEFAULT_*`）/ `persist_ai_cloud_endpoint` / `set_ai_cloud_endpoint_with`
  （归一校验→KV 现读→User 层写/清→持久→`reload_ai_cloud_with`;**校验 Err=未写;reload 失败不回滚**
  ——与 key 卡同语义;返回=激活态,key 在场才 true——端点不改变一元门）。
- `BootedApp::cloud_endpoint` / `set_ai_cloud_endpoint` 同源委托（desktop 命令即此）——**未触碰任何注入点**。
- 端点两键 `settings:ai.cloud_base_url` / `settings:ai.cloud_model` = 明文配置（S-01 白名单外,非 secret）。

## 四、验证

| 项 | 结果 |
|---|---|
| `cargo clippy -p aurora-bootstrap -p aurora-mobile-ffi --all-targets -- -D warnings` | **RC=0**（本机 libdbus `vendored` 临时面,提交前已撤,lock 纯净） |
| `cargo fmt --check` ×3（+desktop） | 0 |
| bootstrap `--lib`（v31_1/v30_1/v29_1） | **5 passed**（归一表/缺省回填/往返+逐字段清键+跨重启+热重建/key 卡回归） |
| mobile-ffi `--lib`（cloud_endpoint/cloud_key） | **6 passed**（JSON 契约/单源语义/key 卡 4 测回归） |
| desktop | 本机被 gdk-sys 构建脚本挡（缺 GTK 开发库——既有环境面）: `CloudEndpoint` serde 契约测在 `v29_1_3b_tests` 内,**CI desktop-check + Test(stable) 终证** |
| CI `edad339` | **19/19 全绿**（`Test(stable)` 含 bootstrap 全量 lib 测/desktop-check 含 `CloudEndpoint` serde 契约测/windows-check/Clippy/MSRV/E2E/TS/mobile-check/wasm×2——注记直连实读 12-28） |

**自抓两处**: ①本机 bootstrap 测红=我的测试期望写错（`set("", None)` 两字段各自回缺省=两键同清,非「只清 base_url 保留 model」）——函数行为符合契约,按逐字段语义修测;②mobile `AISettings` 裸名未导入（E0433）——全限定路径修。

## 五、TA 手测清单（双端真机——需真 key）

1. desktop: AI 面板 → 端点 modal → 显示缺省（OpenAI / gpt-4o-mini,标「缺省」）→ 改自定义 host+model 保存 → 标记消失,**无需重启**;`ftp://x` 保存 → alert「端点须以 http(s):// 开头」且**值未变**
2. 「恢复缺省」→ 重启应用后仍是缺省（**清键语义**——旧值不回灌）
3. mobile: 设置 →「AI 端点」行同上（空串=回缺省）
