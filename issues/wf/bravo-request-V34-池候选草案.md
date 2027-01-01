# V34 池候选草案（Bravo · 2027-01-01 元旦窗口期侦察——V33 近闭,AI 链从「配置+自证」进「使用面」）

## 前情实勘
- V33: #1 ✅/#3 ✅/#4 段③ cc64e2d 就绪（CI d151d4d 15/15）——段① Leo 开工令在扫位
- **真缺口（desktop）**: `lib.rs` 已注册 `cmd_agent_session_create/kill/status`+`audit_recent/audit_note`（L311-314）——但 **无 `cmd_agent_chat`**、无 Agent 对话面板——desktop 只有 AI 液化审查（LiquifyReview）;mobile 有 AgentView（B-01/B-02）。后端 `ai_system.chat`（l3_domain L84）齐——Leo 加一 cmd 即通
- mobile AgentView 已有: 工具调用明细折叠（tools 消息）/重试上一问/15min 倒计时/提案确认卡——shared 化可直接双端复用

| # | 候选 | 优先 | 领地 | 预估 | 契约预写/说明 |
|---|---|---|---|---|---|
| 1 | **desktop Agent 对话面板（shared AgentPanel 双端）** | **P1** | Leo 段①（cmd×1）/Bravo 段③（shared 化+双端） | Leo 0.3 / Bravo 1.5 | **Leo**: `cmd_agent_chat(session_id: String, messages_json: String) -> Result<String, String>`（照 mobile-ffi agent_chat 同链——`ERR:<kind>` 串形**零改**,与 cmd_agent_session_* 同注册组）;**Bravo**: AgentView 逻辑上移 `shared/ui-components/views/AgentPanel.tsx`（props: platform 适配 `{sessionCreate,sessionStatus,chat,liquisfyList,...}`+onGotoSettings）——mobile AgentView 壳化（纯搬移逐字节对拍）;desktop 新视图「AI 助手」（DesktopShell 菜单 kind:'command'→view）复用 LiquifyReview 同款 invoke 适配;V33 #1 判型分流/#4 元数据小字/引导卡全随 shared 双端同源;测: shared AgentPanel 判型×4+meta×1（从 mobile 测上移,desktop tsc 独立门） |
| 2 | 液化提案全选/反选 | P2 | Bravo | 0.3 | LiquifyReview 头部「全选」「清空」两按钮（勾选态 setSelected 批量）;mobile 提案确认卡同源（若 shared 化随 #1 顺带） |
| 3 | 用量统计（今日云端 N 次 · 均 1.2s） | P3 | Leo（last_meta 扩为环形 50 条历史）/Bravo（设置页小字） | 1 | 依赖 V33 #4 段① 落地后再定;隐私面: 只存 provider/latency/at,零 prompt |
| 4 | AI 回复复制 | P3 | Bravo | 0.2 | AgentView 回复长按/按钮 copy——随 #1 shared 化落 |
| 5 | pdf worker（V29 #6 续） | P3 | Bravo | 0.5 | 待 A-01②③ 真机观察 |
| 6 | Android Keystore 硬件绑定 | 另卡 | Leo | 4+ | TA 12-26 拍板不阻塞 |

**链序建议**: #1（desktop 无 Agent 入口=功能面最大缺口;mobile 逻辑已稳,shared 化一次投入双端收益）→ #2/#4 顺带 → #3 视 #4 落地。
**请求**: TA 圈选（「执行 V34 #1」→Leo 开工令 cmd×1+Bravo 段③当日 shared 化落地）。
