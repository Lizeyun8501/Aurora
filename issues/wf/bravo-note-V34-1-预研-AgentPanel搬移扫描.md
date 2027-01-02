# bravo-note · V34 #1 预研：AgentView → shared AgentPanel 搬移依赖扫描（Bravo · 2027-01-02 · TA 圈选前侦察）

> 09-25 教训: 上移类侦察须含**宿主模块依赖扫描**（RichEditor→androidPlatform 漏审靠注入化补救）。本件落盘=圈选后派单零等待。

## 一、AgentView 实况（apps/mobile/src/views/AgentView.tsx 302 行 + setup.test 84 行 5 测）
| 面 | 清单 | shared 化处置 |
|---|---|---|
| platform 直调（元数据） | `platform.getAiStrategy()`（返 AiStrategyResult 对象）/`getAiLastMeta()`（JSON 串） | 并入 agent 适配 |
| bridge（=platform）六法 | `agentSessionCreate/Status/Kill`、`agentChat(sessionId, messagesJson)`、`aiLiquifyList/aiLiquifyCommit` | **注入化**——shared 零 import androidPlatform |
| shared 已消费 | `callMetaLine/parseAiStrategy/AI_STRATEGY_LABEL/AiCallMeta` | 原样（shared 内相对 import） |
| mobile primitives | `I.lock`（图标）/`NoteCard`（提案卡）/`relativeTime`/`type Task`（NoteCard props） | **卡点**: NoteCard/Task 在 mobile components/primitives——shared 化需①上移 NoteCard 到 shared（含 Task 型）或②AgentPanel 接 `renderProposal` slot——**推荐①**（VIVO 分组标准,一次投入双端） |
| 导航 | `window.dispatchEvent('aurora:goto', {view:'settings'})`（引导卡「前往设置」） | props `onGotoSettings: () => void`（mobile 壳内 dispatch 不变） |
| 壳耦合 | `{ theme }` prop（void theme——零用）| 去 prop |
| localStorage | 无直接（经 platform getAiLastMeta 无桥分支） | 适配内 |

## 二、shared AgentPanel 契约（草案——圈选后开工令写死）
```ts
// shared/ui-components/src/views/AgentPanel.tsx
export type AgentBridge = {
  sessionCreate(): string | undefined;        // JSON {id, deadline_secs}
  sessionStatus(id: string): string | undefined; // JSON {killed, expired, remaining_secs}
  sessionKill(id: string): string | undefined;
  chat(id: string, messagesJson: string): string | undefined; // 纯文本 | ERR:<kind>
  liquifyList(): Promise<string[]> | string[];   // 同 desktop cmd 形
  liquifyCommit(pid: string, ops: number[]): Promise<unknown>;
  lastMeta(): string;  // JSON {ok,provider,latency_ms,strategy,at_unix} | {ok:false,err}
  strategy(): { ok: boolean; strategy?: unknown } | string;
};
export function AgentPanel({ agent, onGotoSettings }: { agent: AgentBridge; onGotoSettings: () => void })
```
- 判型契约零改: `ERR:`+`slice('ERR:'.length)`/SESSION_* 重置/「云端未配置」引导/「推理中…（策略标签）」/meta 小字——**V33 #1/#4 全随 shared 双端同源**
- desktop 适配: `agent = { sessionCreate: () => invoke('cmd_agent_session_create') ... }`（异步——AgentView 同步桥语义 vs invoke Promise: **卡点②**——AgentPanel 内部统一 async（mobile 同步桥包 Promise）——行为测用 fake timers）
- mobile 壳: `AgentView = () => <AgentPanel agent={platformAdapter} onGotoSettings={() => dispatch('aurora:goto')} />`（纯搬移逐字节对拍）

## 三、Leo 段①（cmd×1）
`cmd_agent_chat(session_id: String, messages_json: String) -> Result<String, String>`——照 mobile-ffi `agent_chat` 同链（`ERR:<kind>` 串形零改）;注册组同 `cmd_agent_session_*`（lib.rs L311）。后端 `ai_system.chat`（l3_domain L84）齐。

## 四、desktop 入口
DesktopShell 菜单 kind:'command'→view「AI 助手」（同 LiquifyReview 懒加载+invoke 适配）。审计面 `cmd_agent_audit_recent/note` 已注册——面板尾部「最近审计」小字可顺带（可选）。

## 五、预估
Leo 0.3（cmd+注册+1 测）/ Bravo 1.8（NoteCard 上移 0.4+AgentPanel 0.8+双端壳 0.3+测上移+desktop tsc 独立门 0.3）
