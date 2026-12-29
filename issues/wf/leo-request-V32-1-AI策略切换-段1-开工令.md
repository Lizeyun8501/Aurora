# leo-request · V32-#1 段① AI 策略切换（cmd×2+FFI×2+**provider 路由真消费**）· 致 Leo · Bravo 2026-12-29 23:05

## 授权链
TA 12-29 22:54「执行 V32」=一元门整池（V30/V31 同款）;草案 bravo-request-V32-池候选草案.md 链序 #1 P1;#2 测试连接次之（另发开工令）。

## 实勘（写死——零猜）
- `InferenceStrategy { LocalFirst, CloudOnly, Auto }`（aurora-core l3_domain/ai_system.rs L16-25）,`#[serde(rename_all = "snake_case")]`→**契约串 `"local_first" | "cloud_only" | "auto"`**
- `AISettings.strategy` 字段存在、`save_to` 写 `ai.strategy` KV（system_settings.rs L802-804）、`load_from` 读——**但路由零消费**: aurora-ai/*.rs 零 `strategy` 命中;`OllamaProvider` 仅 `is_available()=false` 时转 `fallback`（ollama.rs L57-65,RwLock 热替换槽）→**死字段,CloudOnly 无实现面**。本卡范围因此=cmd/FFI **+ 路由真消费**（一段完成,避免「可设不可用」）
- 手测/用户价值: 本地 Ollama 在跑则永不走云——TA 验 V31 #1「调用走新端点」唯一路是关 Ollama;CloudOnly 解锁

## 段① 契约（Bravo 段③ 双端 UI 按此接,零返工）
### desktop cmd（ai_commands.rs,蓝本=cmd_get/set_ai_cloud_endpoint edad339）
| cmd | 签名 | 逻辑 |
|---|---|---|
| `cmd_get_ai_strategy` | `async fn () -> Result<String, String>` | `AISettings::load_from(store).strategy` serde→三值串（KV 无值=缺省 `local_first`） |
| `cmd_set_ai_strategy` | `async fn (strategy: String) -> Result<String, String>` | 非法串→Err「策略须为 local_first / cloud_only / auto」（**未写**）;写 `AISettings { strategy, ..AISettings::load_from(&store, None) }.save_to(&store, SettingsLayer::User, None)`（非 secret,零清键坑——save_to 已写 ai.strategy）;然后 `booted.reload_ai_cloud().await`（一源同刷——见路由）;Ok(有效值串) |

### **路由真消费**（aurora-ai ollama.rs + bootstrap——V30 ba03602 段③ 你领地）
- `OllamaProvider` 加 `strategy: RwLock<InferenceStrategy>`（照 `fallback` 热替换槽形）+`pub fn set_strategy(&self, s)`
- 方法入口（complete/stream_complete/chat 等——凡现有「不可用转 fallback」处）: **`CloudOnly` → 无条件转 fallback**（本地 `is_available()=true` 也转）;fallback None →Err「仅云端模式但云端未配置——请先设置云 AI 密钥」（**不可静默回本地**——用户选了仅云端）;'local_first'/'auto' → 现状（is_available 判→fallback）
- **`Auto` = `LocalFirst` 同行为**（枚举注释语义重叠——本卡不扩「智能选路」,UI 文案「自动（本地优先）」如实;披露即可）
- bootstrap `reload_ai_cloud_with`（L790）内同时 `provider.set_strategy(settings.strategy)`（fallback 与 strategy 一源同刷）+ 启动装配 `build`/ hydrate 处注入初值（cloud_active 与否无关——strategy 槽恒设）

### mobile-ffi（lib.rs,照 get/set_cloud_endpoint edad339 同步 JSON 串形;Java 壳 UniffiAppCore.java 同名两法）
| FFI | Java 壳名（**反射桥目标——写死**） | 返回 |
|---|---|---|
| `get_ai_strategy() -> String` | `public String getAiStrategy()` | `{"ok":true,"strategy":"cloud_only"}` / `{"ok":false,"err"}` |
| `set_ai_strategy(strategy: String) -> String` | `public String setAiStrategy(String strategy)` | 同 desktop 校验/写/reload;`{"ok":true,"strategy":"<有效值>"}` / `{"ok":false,"err"}` |

- 降级模式（无 core/句柄）: `{"ok":false,"err":"降级模式无 AI 策略面"}`
- 纯函数入 cloud_endpoint.rs 旁（或 ai_strategy.rs）+ 测: 非法值 Err 未写/三值往返/**cloud_only 本地可用仍走 fallback（行为级——mock fallback 计数）**/reload 后策略变/无 fallback 时 cloud_only Err 文案

## 边界（预写死）
- **Leo**: desktop 两 cmd+invoke 注册;aurora-ai OllamaProvider strategy 槽+路由;bootstrap reload/装配注入;mobile-ffi 两 FFI+Java 壳;Rust 测+CI
- **Bravo 段③**: shared `AICloudStrategyPanel`（三段 segment——readStrategy/writeStrategy 注入,照 AICloudKeyPanel 形）+desktop `AICloudStrategyModal`（独立,DesktopShell 菜单「云 AI 策略（设置）」）+mobile SettingsView「AI 策略」行+`AiStrategySheet`+MainActivity **反射桥 `getAiStrategy`/`setAiStrategy`**+vitest;V32 #2 测试连接/#3 端点面板 shared 化另段
- 不碰: AISettings 字段语义/Key 卡/端点卡已闭面

## 验收
clippy all-targets -D warnings ×（ai+bootstrap+mobile-ffi+desktop）+ fmt + 测（含 cloud_only 行为级）+ CI;回执含: 实签名+路由消费实况（哪几个方法入口转）+commit 哈希
