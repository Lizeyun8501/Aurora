# leo-request · V33-#4 段① 调用面状态透明（last_meta 只读 cmd×1+FFI×1）· 致 Leo · Bravo 2026-12-31 23:55

## 授权链
TA 12-31 23:45「执行 V33」一元门整池（草案 bravo-request-V33-池候选草案.md）;#1 ✅（2134d36/31e281e,CI c2f7f31 15/15）/#2 不做/#3 **已满足**（B 系 settings-group「智能」既有——披露不改）→链序到 #4。

## 实勘（写死）
- `agent_chat`（mobile-ffi L1708）返纯文本或 `ERR:<kind>`——**零 provider/latency 元**;desktop `cmd_ai_list_liquify_proposals` 同零
- V32 #1 路由真消费后,用户「这次走本地还是云端」只能看日志——TA 手测反复问「怎么证走了云」（手测清单靠代理日志）
- **不改 chat 返形**（破坏 AgentView 判型契约 `ERR:`+纯文本）——改**只读旁路**: 调用完成时槽内记 last_meta,UI 事后取

## 段① 契约（Bravo 段③ 双端「云端 · 1.2s」小字按此接）
### 结构（desktop/mobile 同形;serde snake_case 平铺）
```
AiCallMeta { provider: "local"|"cloud", latency_ms: u64, strategy: "local_first"|"cloud_only"|"auto", at_unix: u64, ok: bool }
```
- `provider`=实际走的（五入口 `use_fallback()` 判定后真调的那个;CloudOnly 转云=`cloud`）
- `ok`=该次调用成功（失败也记——provider 记尝试目标,`ok:false` 时 UI 显「云端 · 失败 · 1.2s」）;**Err 不记**的仅 no_route（未真调）
- 记录点=五入口完成处（含流式末帧）——统一一处 `record_meta(provider, start, ok)`;strategy 取调用时快照

### desktop（ai_commands.rs）
| cmd | 签名 | 返回 |
|---|---|---|
| `cmd_ai_last_meta` | `async fn () -> Result<AiCallMeta, String>` | `Ok(meta)`;**本会话尚无调用**→`Err("尚无 AI 调用")`（UI 显「本会话尚无调用」非空白） |

### mobile-ffi（照 ai_strategy.rs 同步 JSON 串;Java 壳 `UniffiAppCore.java`）
| FFI | Java 壳名（**反射桥目标——写死**） | 返回 |
|---|---|---|
| `get_ai_last_meta(self: &Arc<Self>) -> String` | `public String getAiLastMeta()` | `{"ok":true,"provider":"cloud","latency_ms":1234,"strategy":"cloud_only","at_unix":1735689600,"ok":true}`;尚无调用 `{"ok":false,"err":"尚无 AI 调用"}`;降级 `{"ok":false,"err":"降级模式无 AI 调用元数据面"}` |

- 存放: `OllamaProvider` 槽 `last_meta: Mutex<Option<AiCallMeta>>`（与 strategy/fallback 同槽——五入口都在它内,零跨层）;`reload_ai_cloud_with` 换 fallback 时**不清**（历史元数据仍有值）
- 测: 五入口各一记 provider 正确（CloudOnly 本地可用→记 cloud）/失败记 ok:false/no_route 不记/跨 reload 保留/两端契约串

## 边界（预写死）
- **Leo**: aurora-ai 槽+结构+五入口记录点;desktop cmd+invoke 注册;mobile FFI+JNI+Java 壳;Rust 测+CI
- **Bravo 段③**: desktop LiquifyReview 头部「上次 AI 调用 · 云端 · 1.2s」小字（刷新提案时取;`Err("尚无")`→「本会话尚无 AI 调用」）;mobile AgentView 引导卡旁/回复列表尾「云端 · 1.2s」+MainActivity 反射桥 `getAiLastMeta()`+vitest
- 不碰: chat 返形/判型契约;端点/策略/key 已闭面

## 验收
clippy all-targets -D warnings ×3+fmt+测+CI;回执含实签名+记录点位置+commit 哈希
