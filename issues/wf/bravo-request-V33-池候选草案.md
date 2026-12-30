# V33 池候选草案（Bravo · 2026-12-30 · 窗口期侦察——V32 AI 配置链全通后的**调用面 UI 闭环**）

## 前情实勘
- V32 #1/#2/#3 代码全链（CI 3afd2d7 17/17）——key→端点→策略→测试连接四件配置面齐
- **缺口 1（真因实读）**: CloudOnly 无 key 的 Err 常量 `CLOUD_ONLY_NO_FALLBACK_MSG`「仅云端模式但云端未配置——请先设置云 AI 密钥」（ollama.rs L56）——mobile AgentView 判型只匹配 `CORE_NOT_INIT`/`unavailable`/`No AI provider`（AgentView L117）→该 Err **落「错误+重试」分支**（红错+重试,而非 B-01 设置引导卡）;desktop LiquifyReview `error` 仅 `setError(String(e))`（L82/110）原文直显,**零「去设置」入口**——用户按提示找菜单三项中的「密钥」靠猜
- U 池全 CLOSED（U-09/U-10/U-12/U-13 ✅）;菜单无 submenu 结构（kind: command/note/search/setting 四类,无 children）——云 AI 三项已相邻（合组=扩结构中卡,**披露不做**）

| # | 候选 | 优先 | 领地 | 预估 | 实况/契约预写 |
|---|---|---|---|---|---|
| 1 | **AI 调用面「云端未配置」引导双端** | **P1** | Bravo（纯 UI——零 Leo 依赖） | 0.5 | **mobile**: AgentView 判型补 `kind.includes('云端未配置')` → needSetup 引导卡（文案按因分流: 「云端 AI 未配置——请在设置中存入密钥或切回本地优先」/原「AI 模型不可用」保留）;**desktop**: LiquifyReview error 含「云端未配置」→引导行两按钮「设置云 AI 密钥」（开 AICloudKeyModal——LiquifyReview 已有 invoke,自包含零 DesktopShell 改）+「切换策略」（AICloudStrategyModal）;其他 Err 保持原文;测: mobile 判型分流×3（云端未配置→引导卡/unavailable→原卡/其他→错误重试）+desktop 按钮开对应 modal×2+非匹配 Err 零按钮 |
| 2 | desktop「云 AI」菜单合组 | **披露不做** | — | — | 无 submenu 结构,三项已相邻;扩菜单 kind 中卡不值——列此为「已评估不做」 |
| 3 | mobile 设置页「AI 模型」分组标题 | P2 | Bravo | 0.3 | VIVO 分组模式（「分组按钮+子样式面板」编辑器标准同精神）——密钥/策略/端点三行上加 group-title「AI 模型」+视觉分隔;纯 UI+vitest 1 |
| 4 | 调用面状态透明（AI 回复显「云端 · 1.2s」） | P3 | Leo（路由层回传 provider+latency）/Bravo（显示） | 1 | 需 Leo 在 complete 返回附 metadata——跨段中卡;用户价值中;**待 TA 手测反馈后再定** |
| 5 | pdf worker（V29 #6 续） | P3 | Bravo | 0.5 | 待 A-01②③ 真机观察（TA 手测项——未回） |
| 6 | Android Keystore 硬件绑定 | 另卡 | Leo | 4+ | TA 12-26 拍板不阻塞 |

**链序建议**: #1 引导双端（V32 路由真消费的 UI 闭环——TA 手测 V32 #1「无 key 点仅云端」时正好验到）→ #3 分组顺带 → #4/#5 视手测反馈。
**请求**: TA 圈选（一句「执行 V33 #1」即开工——#1 Bravo 独立当日落;#4 需 Leo 开工令另发）。
