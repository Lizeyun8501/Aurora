# U-08+U-13 CSS 拆分+动效令牌三档回执 · Bravo（任务书 dispatch-U08U13-CSS拆分+动效令牌-Bravo.md）

## 前置对账
U-07 已 Leo 直执行收口（8e18c5b/f136800——串行前置解）;基线续其帧。

## 三段 commit 锚
- **9b3b8f7** 段①（U-13）: 动效令牌三档——motion 四键注入（tokens.motion 单一真源
  ADR-006 同链）+28 散点令牌化+减档属性规则
- **a0202f5** 段②（U-08）: mobile.css 2171 行→8 域文件纯搬家（聚合入口 @import）
- **cf4ce80** 段③: 三档档位验证+c09 锚点随迁

## 拆分清单（纯度逐字节实证: 原文==八域 concat 101166==101166）
| 域文件 | 行数 | 内容 |
|---|---|---|
| 01-base.css | 97 | 令牌变量基线/C-07 dock/V19 动效/AppBar |
| 02-shell.css | 155 | Tab 栏/收集箱/卡片/按钮/输入框 |
| 03-views.css | 595 | TodayView/知识库/搜索/日历三段 |
| 04-settings-agent.css | 103 | Agent/设置/底部抽屉 |
| 05-editor.css | 284 | 编辑页/工具栏/VIVO 对标/编辑画布 |
| 06-blocks-menus.css | 130 | 斜杠菜单/E23-E28 菜单 sheet/容器块/附件 |
| 07-toast-drawer.css | 359 | Toast/Drawer2/图标块/v16/浮动菜单 |
| 08-sync-calendar.css | 459 | DK-50 同步/CALENDAR-VIVO 全系 |

体积: dist gzip 3701.24kB（拆分前 3700.90——+0.34kB @import 内联开销）。

## 动效三档（全链 PW 实证）
| 档 | 触发 | 值 | 实证 |
|---|---|---|---|
| 全 | 默认 | 100/200/300ms | tab transition 0.1s ✓ |
| 减 | `[data-motion="reduced"]` | 80/120/160ms（!important 压内联注入） | computed 80/.12s/.16s ✓ |
| 无 | `prefers-reduced-motion: reduce` | 0.01ms（U-04 既有——a11y 面零改） | 1e-05s ✓ |

散点令牌化 28 处: ≤150ms→fast/180-220→normal/250+→slow（时长归一三档=V22.1
规范对齐;微变如实: 120→100/180→200）;循环动画（spin/shimmer）保留字面值
（非转场语义）;缓动散点不动（纯时长面——缓动归一另卡）。

## DoD 逐项
- [x] motion 令牌三档全链生效（切换可测——三档 PW 实证表）
- [x] 散点全令牌化（28 处;循环/a11y 规则非散点如实保留）
- [x] mobile.css 拆分完成（8 域;**逐字节纯搬家**——视觉零回归实证）
- [x] vitest/tsc/build 三面 0 红（160/160·双 tsc 0·build 0）
- [x] u02 门禁 0 违规（u02-allow 注释随行迁移）
- [x] 纯搬家纪律: 唯一非搬家的语义改动=c09 测锚点路径随迁（对拍语义不变）

## 发现与披露
- tokens.ts **已有 motion 族**（V23-I1 先例——卡面「无 motion 键族」过时;真缺口
  =CSS 变量层联动+散点令牌化——本卡补齐）
- 减档需 !important（main.tsx setProperty=inline style 压 CSS 规则——cascade:
  important author 声明胜 inline 非 important）
- c09 对拍测读文件路径——拆分类改动须同步锚点（测随文件走）

## 停手边界
- 视觉重设计/缓动归一/设置面开关——未碰（另卡）;桌面 styles——未碰 ✓
