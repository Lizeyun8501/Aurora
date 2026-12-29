# V32 池候选草案（Bravo · 2026-12-29 · 窗口期侦察——AI 配置链（V29→V30→V31）闭环后继）

## 前情实勘
- V31 #1 代码全链通（edad339 19/19）——剩 TA 双端手测；#3 CLOSED
- **AI 调用真消费路径实读**：desktop AI 液化 / mobile AgentView → `OllamaProvider` → `is_available()` 瞬时读 → 不可用 `set_fallback(cloud)`（bootstrap L800）——V30 #1「key 即开」终点已到**真调用面**
- **缺口 1**：`AISettings.strategy`（LocalFirst 缺省/CloudOnly/Auto）**双端零 cmd/FFI/UI**（rg ai_commands/mobile-ffi 零命中）——用户无法选「强制走云」；TA 手测唯一走云路=关 Ollama（手测清单置顶前提）
- **缺口 2**：端点保存无连通验证——输错端点保存成功，首次调用才知（V31 #1 手测点 d 仅校验前缀）

| # | 候选 | 优先 | 领地 | 预估 | 实况/契约预写 |
|---|---|---|---|---|---|
| 1 | **AI 策略切换双端**（LocalFirst/CloudOnly/Auto） | **P1** | Leo（desktop cmd_get/set_ai_strategy + mobile-ffi get/set_ai_strategy JSON）/Bravo（desktop modal 内 segment + mobile SettingsView 行/sheet） | 1 | 策略写 `AISettings.strategy`（save_to 已有 ai.strategy 写——非 secret，零清键坑）；reload 后 `set_fallback`/路由即变；契约=三值枚举字符串+Err 原文；UI：desktop AICloudEndpointModal 旁「策略」segment（三段）/mobile「AI 策略」行+sheet——**TA 手测「走云」刚需+日常用户选路** |
| 2 | 端点「测试连接」 | P2 | Leo（cmd_test_ai_cloud_endpoint / FFI——`GET {base_url}/models` 轻探测，超时 5s）/Bravo（modal/sheet 按钮+结果行） | 0.5 | 保存前验连通——带当前 key；返 `{ok, latency_ms, err}`——失败不阻塞保存（仅提示） |
| 3 | 端点面板 shared 化 | P3 | Bravo | 0.5 | desktop AICloudEndpointModal / mobile AiEndpointSheet 两份同形——抽 `AICloudEndpointPanel` 入 shared/ui-components（照 AICloudKeyPanel 3a 先例，U-16 reuse 阈值） |
| 4 | pdf worker（V29 #6 续） | P3 | Bravo | 0.5 | 待 A-01②③ 真机观察（TA 手测项——未回） |
| 5 | Android Keystore 硬件绑定 | 另卡 | Leo | 4+ | dek-v1 已高于卡面；TA 12-26 拍板不阻塞 |

**链序建议**：#1 策略（解锁手测+用户选路——V31 #1 手测前置减负）→ #2 测试连接 → #3 shared 化顺带 → #4/#5 视手测反馈。
**请求**：TA 圈选（一句「执行 V32 #1」即开工——Leo cmd+FFI / Bravo 双端 UI 同 V31 节奏）。
