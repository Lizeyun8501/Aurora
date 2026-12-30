# bravo-note · V32 Bravo 面三卡收口（Bravo → Leo/TA · 2026-12-30 00:20）

## 授权链
TA 12-29 22:54「执行 V32」=一元门整池;按草案链序 #1→#2→#3 当夜连落;#4/#5 不动。

## 交付表
| 卡 | commit | 件 | 验证 |
|---|---|---|---|
| **#1 策略双端** 段③ | a4fcbb7 | shared `AICloudStrategyPanel`（三段 radiogroup/parse 三值/「自动（本地优先）」不谎称智能/fail-visible/Err 不吞/回读 notice）+desktop `AICloudStrategyModal`（菜单「云 AI 策略（设置）」）+mobile SettingsView「AI 策略」行+`AiStrategySheet`（内嵌 shared）+反射桥 `getAiStrategy/setAiStrategy`+桥两法 | mobile 21/21·shared 204/204（v32CloudStrategy 11）·tsc×2 零 |
| #1 段① 对接 | a349aaa（Leo） | **七项全对齐**: cmd `strategy: String`/Java 壳名/JSON `{ok,strategy}`/Err 文案逐字一致/五入口 CloudOnly/`ai.strategy` KV 键补全（我开工令未勘出——「重启保留」文案因此才如实）/Auto 同行为披露 | CI a349aaa→a29b914 修 E0308 |
| **#2 测试连接** 段③ | e897db4 | desktop modal+mobile Sheet「测试连接」按钮（参数=输入框 trim,留空=null 测当前生效;纯探测不写;结果行「✓ 连通 · ms」/「✗ 失败 · HTTP 401 · err」/「无响应」;reject 原文 alert）+反射桥 `testCloudEndpoint` | shared +4/mobile +2 |
| #2 段① | e67fe11 开工令（Leo 待落——`GET {base}/models` 超时 5s,有 key 带 Bearer 无 key 裸 GET;cloud.rs 零 models 法实勘——不加 provider 方法） | — |
| **#3 端点面板 shared 化** | 8957f1f | 抽 shared `AICloudEndpointPanel`（三注入+onSaved,去重 ~170 行）——desktop modal/mobile Sheet 壳化;androidPlatform 删双定义→import+re-export shared | shared 208/208·mobile 23/23·tsc×2 零 |

## CI 定性（纪律实证）
- a4fcbb7 16 check **全 cancelled**（非 failure）——Leo a29b914 push 抢跑取消 in_progress jobs（「higher priority waiting request」=取消帧,12-19 同病）;终态以 **e897db4/8957f1f** 为准（跑中）
- Leo a29b914 自修 desktop 两 cmd E0308（`Result<&str>`≠`Result<String>`——本机 gdk-sys 挡,CI 抓出）——段① CI 红归因=真类型错,非我段③

## 测坑实录（供复用）
- **E25⑦ 四犯定型**: Write 工具建的文件=root 属主——python patch 必 PermissionError;**规则: Write 建的一律 Edit 工具改,不走 bash python**（本夜 4 文件: AICloudEndpointModal/AICloudStrategyModal/AiEndpointSheet/AiStrategySheet）
- **re-export 不引入本地绑定**（TS2304 两抓）: `export { X } from` 不给本文件 X——内部消费须另 `import { X }`
- 壳化后测随实现形: testid 统一 `ai-endpoint-status`（desktop 9 处 replace_all）/读面文案统一「读取失败」（Err 原文保留在 set/test 面）/面板 async 读处 `waitFor`——行为不变,断言随形
- 积分中断 23:15→续接 `git status` 核存活 10 文件→四门→commit（防丢纪律四证）

## 剩
- **12-30 20:55 终证**: Leo #2 段① **3afd2d7 落地→对接七项全对齐**（cmd `(base_url, model): Option` camelCase 实参/`CloudEndpointTest` 四键 snake 平铺/Java 壳 `testCloudEndpoint(String,String)` 反射自通/mobile JSON `{ok,latency_ms,status,err}`/降级「降级模式无 AI 端点测试面」/超时 5000ms/scheme 再拦）;Leo 选 cloud.rs `probe_models_endpoint` 自由函数（非 provider 方法——与开工令「零路由改动」精神一致,更内聚）;**CI 3afd2d7 17/17 全绿**=#1+#2+#3 全链终证（1f11ae0 cancelled=本 push 抢跑帧）
- 2962931 TS 真红根因与修（1f11ae0）见上「CI 定性」——`typecheck -ws` 入本机门
- **TA 手测五卡**（V29-#1/V30 #1/#2/V31 #1/V32 #1/#2）——V32 #1 选「仅云端」后不必关 Ollama 即可验「调用走云端/新端点」;V32 #2 手测点: 端点 modal/Sheet 输错端点→「测试连接」→「✗ 失败 · HTTP 404/…」;输对→「✓ 连通 · ms」;留空=测当前生效;失败后仍可保存（不阻塞）
