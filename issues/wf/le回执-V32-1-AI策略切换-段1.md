# 回执 · V32-#1 段① AI 策略切换（cmd×2 + FFI×2 + provider 路由真消费）· Leo · 2026-12-30

**授权链**: TA 12-29 22:54「执行 V32」一元门整池;开工令 `aed57b3`（Bravo）;段③ 双端 UI **尚未落**
——本回执签名即契约（反射桥/invoke 名按开工令写死;段③ 落地即自通）。
**commit**: `a349aaa`。**领地**: aurora-ai 路由 + bootstrap 单源/注入 + desktop cmd/注册 + mobile-ffi
FFI/JNI/纯函数 + Java 壳;AISettings 字段语义/Key 卡/端点卡零碰。

## 一、实签名（供段③ 接——契约名,零接线）

```rust
// desktop ai_commands.rs（JS: invoke('cmd_get_ai_strategy') / invoke('cmd_set_ai_strategy', { strategy })）
pub async fn cmd_get_ai_strategy() -> Result<String, String>;              // "local_first" | "cloud_only" | "auto"
pub async fn cmd_set_ai_strategy(strategy: String) -> Result<String, String>; // Ok=有效值串;Err=原文（未写）
```
```rust
// mobile-ffi lib.rs（同步 JSON 串形）
impl UniffiAppCore { pub fn get_ai_strategy(self: &Arc<Self>) -> String;
                     pub fn set_ai_strategy(self: &Arc<Self>, strategy: String) -> String; }
Java_com_aurora_note_UniffiAppCore_nativeGetAiStrategy(env, class, handle) -> jstring;
Java_com_aurora_note_UniffiAppCore_nativeSetAiStrategy(env, class, handle, strategy: JString) -> jstring;
```
```java
// UniffiAppCore.java（反射桥目标）
public String getAiStrategy();                       // {"ok":true,"strategy":"cloud_only"}
public String setAiStrategy(String strategy);        // {"ok":true,"strategy":"<有效值>"} / {"ok":false,"err":"…"}
```

| 面 | 成功 | 失败（Err **原文透传**） |
|---|---|---|
| 读 | desktop 三值串 / mobile `{ok:true,strategy}`（KV 未设=缺省 `local_first`） | desktop `Err(String)` / mobile `{ok:false,err}`（降级模式=`降级模式无 AI 策略面`;视图不可读=`AI 设置视图读取失败: …`） |
| 写 | desktop `Ok(有效值串)` / mobile `{ok:true,strategy}`——**热重建**（fallback 与策略同会话生效） | 非法值: `策略须为 local_first / cloud_only / auto`（**未写**）;持久/重建失败: 原文 |

## 二、路由消费实况（哪几个入口转）

`OllamaProvider` 新增 `strategy: RwLock<InferenceStrategy>` 热替换槽（照 `fallback` 形）。
**五个入口全部**改经 `use_fallback()` 判定——`embed` / `complete` / `stream_complete` / `chat` / `function_call`:

| 策略 | 本地 Ollama 可用 | 本地不可用 |
|---|---|---|
| `local_first` / `auto` | 走本地（现状） | 转 fallback;无 fallback→「Ollama not running and no cloud provider configured」 |
| `cloud_only` | **无条件转 fallback** | 同左 |

- `cloud_only` 且无 fallback → **`仅云端模式但云端未配置——请先设置云 AI 密钥`**（不静默回本地: 用户选了仅云端）。
  `stream_complete` 同步签名无返回值→warn「routes to fallback … none configured; firing nothing」。
- **`auto` = `local_first` 同行为**（枚举注释语义重叠;本卡不扩「智能选路」——UI 文案建议「自动（本地优先）」如实）。
- 行为级实证: 计数 mock fallback + 本地「available」+ 不可达端口——`cloud_only` 五入口调用计数 5;`local_first`/`auto` 计数不增。

## 三、单源与**实况修正**（开工令未勘出）

- `aurora-bootstrap`: `parse_ai_strategy` / `ai_strategy_str` / `set_ai_strategy_with`
  （解析→KV 现读→`save_to` User 层→`persist_secret_settings`→`reload_ai_cloud_with`）;
  `reload_ai_cloud_with` 内 **`provider.set_strategy(ai.strategy)`**（fallback 与策略**一源同刷**,槽恒设——
  cloud_active 与否无关）;启动装配 `core_settings.ai.strategy = endpoint_view.strategy` 注入初值。
- **`ai.strategy` 全仓此前无 KV 持久键**: `save_to` 只写内存视图（每次调用由 KV 重新水合）,重启即回缺省——
  开工令「save_to 已写 ai.strategy,零清键坑」仅对内存成立。本卡**补 `settings:ai.strategy` 入
  `AI_SETTINGS_KEYS` 表（4→5 键）**: hydrate 读回 + persist 写回;跨「重启」测实证三值均读回。
  清键语义不适用（策略恒有值,非 Option）。

## 四、验证

| 项 | 结果 |
|---|---|
| `cargo clippy -p aurora-ai -p aurora-bootstrap -p aurora-mobile-ffi --all-targets -- -D warnings` | **RC=0**（libdbus `vendored` 临时面已撤,lock 纯净） |
| `cargo fmt --check` ×4（含 desktop） | 0 |
| aurora-ai `--lib strategy_tests` | **3 passed**（CloudOnly 本地可用仍走 fallback/无 fallback 专属文案/五入口全转） |
| bootstrap `--lib`（v32_1+v31_1+v30_1+v29_1） | **6 passed**（三值往返·KV 键落·跨重启读回·reload 后 provider 策略变·非法值未写;端点/key 卡零回归） |
| mobile-ffi `--lib`（ai_strategy+cloud_endpoint+cloud_key） | **7 passed** |
| desktop | 本机 gdk-sys 构建脚本挡（缺 GTK dev——既有环境面）: 契约串测在 `v29_1_3b_tests` 内,**CI desktop-check + Test(stable) 终证** |
| CI `a349aaa` | 15 个 job 中 **desktop-check + windows-check 双红**——注记实证 `E0308: expected Result<String,_> found Result<&str,_>`（desktop 两命令声明返回 `Result<String, String>`,bootstrap 委托返 `Result<&'static str, String>`）。**漏网面如实**: desktop crate 本机被 gdk-sys 挡、Clippy job 不含 desktop——仅这两 job 拦截 |
| CI `a29b914`（修 `.map(str::to_string)` ×2） | 自身 Rust job 被后继上游帧抢占取消（cancel-in-progress）——修复终证以后继帧为准 ↓ |
| CI `2962931`（含上述修复的上游帧） | **Rust 面全绿: desktop-check + windows-check + Test(stable) + Clippy + MSRV + Test(iroh-transport) 15/15 中全过**——E0308 修复终证（该帧唯一红=TS job,系 Bravo 段③ 测类型,非本卡;其 07:22 `1f11ae0` 已修） |
| CI `3afd2d7`（含本卡全部代码的最新帧） | **17/17 全绿**——策略卡终章 |

**自抓三处**: ①`InferenceStrategy` 非 `Copy`——`parsed` 移动后复用 E0382（`.clone()`）;②测内流式回调为
`Fn` + 装箱 `'static`,不可捕获 `&mut String`（改 `Arc<Mutex<String>>`）;③均由 clippy/本机测抓出,未流入 CI。

## 五、TA 手测清单（双端真机——需真 key + 本地 Ollama 在跑）

1. desktop 菜单「云 AI 策略」/ mobile 设置「AI 策略」→ 选「仅云端」保存 → **行/段即时变**（无需重启）
2. 本地 Ollama 在跑时发一问 → **走云端**（可抓包/看云端用量;或把端点改成自建反代观察）——此前必须关 Ollama 才走云
3. 选「仅云端」但未设 key → 发问得到提示「仅云端模式但云端未配置——请先设置云 AI 密钥」（**不**悄悄用本地回答）
4. 切回「本地优先」→ 同一会话立即恢复本地回答;「自动」现阶段行为与「本地优先」相同
5. 选「仅云端」→ **重启应用** → 仍是「仅云端」（持久键;本卡补）
