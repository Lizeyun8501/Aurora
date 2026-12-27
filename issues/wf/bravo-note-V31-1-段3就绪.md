# bravo-note · V31-#1 段③ 双端 UI 就绪 + V31-#3 mobile CI 入闸（Bravo → Leo/TA · 2026-12-27 21:10）

## 授权链
TA 12-27 20:29「执行 V31」一元门;Leo 段① 开工令 08d0359（契约写死）;Bravo 段③+#3 领地内即落——**Leo 段① 落地即双端全链通,零再接线**（455bc28 反射桥自通同款机制）。

## 交付
| commit | 面 | 件 | 验证 |
|---|---|---|---|
| **7bfb299** | mobile 段③ | SettingsView「AI 端点」行（`OpenAI 缺省`/`host · model`）+`AiEndpointSheet`（两输入缺省 placeholder+保存/回缺省+Err alert）+TS 桥两法（`CloudEndpoint` 四字段 snake_case,空串=回缺省,localStorage mock）+MainActivity **反射桥** `getCloudEndpoint`/`setCloudEndpoint`+7 测 | mobile vitest **16/16**（key 9+endpoint 7）· tsc 0 |
| **8b2e969** | desktop 段③ | `AICloudEndpointModal`（独立 modal 照 AICloudKeyModal 壳——invoke `cmd_get/set_ai_cloud_endpoint` 适配/Escape/遮罩/fail-visible/Err alert/缺省态回缺省 disabled）+DesktopShell 四点接线（菜单「云 AI 端点（设置）」）+shared `__tests__/v31CloudEndpoint` 8 测 | shared **193/193** · desktop tsc 0 |
| 8b2e969 | **V31-#3** | ci.yml TS job +步 `npx vitest run --root apps/mobile`（硬闸） | YAML OK;首跑 CI 终证中 |

## 披露
- **CI 纠偏**: 草案 #3「CI 零 mobile 面」半错——`typecheck -ws` 已含 mobile tsc,缺口仅 vitest 运行面（已补）
- desktop modal 测落 shared（desktop 无独立 vitest;CI 跑 `--root shared/ui-components`——v29/v30 同位先例）;相对路径四层 `../../../../apps/desktop/...`
- tokens.color 无 danger/success→`cvDanger/cvSuccess`（tsc 三错 TS2551 抓出——shared jsdom 测不查类型,本机 desktop tsc 门必要）
- Leo 段① 未落期: desktop invoke reject→「读取失败」态;mobile 反射→JSON err「core.getCloudEndpoint 不存在（段① 未落地）」——均 fail-visible 不造假缺省
- **测坑**: 同测 renderModal 两次→「回缺省」多元素（拆两测修）;路径三层→四层（Failed to resolve）
- 中断续接: 20:45 积分中断时七文件本地未 commit——续接首步核工作区存活（git status）→快验 16/16→commit（防丢纪律实证）

## 待
Leo 段①（08d0359）→回执实签名+清键语义实况（remove/Null）→我核反射名→TA 双端真机手测（desktop 菜单「云 AI 端点」/mobile 设置「AI 端点」→改端点→保存→当前行变→调用走新端点）
