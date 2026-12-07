# 派单任务书 · U-08+U-13 同派——CSS 拆分+动效令牌三档（Bravo）

**派单**: Leo · 2026-12-07 · **卡号**: U-08（41 卡 L66;P2/4 人日）+U-13（L67;P3/1 人日）
**卡面明示同派**: 「U-02 同派 U-13」/「U-02 同派 U-08」——两卡同域打包（mobile.css 单文件域,
拆分与令牌三档一次过,避免同文件双卡串行开销）;依赖 U-02 ✅ CLOSED。
**域**: apps/mobile/src/styles/mobile.css（2171 行单文件）+ shared/design-tokens + a11y.css。

---

## 1. 前置对账（同 U-07 书——帧链 24aed7c→0c2f2bb;CI 16/16 常态;案录照旧）

**串行纪律**: 本双卡与 U-07 共用 mobile.css——**U-07 先行或本卡后派**
（派发纪律:共用文件串行）;若 U-07 已收口,基线续其帧。

## 2. 现状与断点（Leo 已核,2026-12-07）

| 面 | 现状 | 缺口 |
|---|---|---|
| **mobile.css** | 2171 行单文件（:root 变量段+组件段+FAB 段+暗色镜+媒体查询） | **未拆分**——组件域混编,维护面大 |
| **动效** | 43 处 transition/animation 散点;`prefers-reduced-motion` 仅 L1269 一处全局规则 | **无动效令牌**——时长/缓动/延迟硬编码散点;三档（全动效/减动效/无动画）未成体系 |
| **tokens** | design-tokens 无 motion 键族 | motion 令牌层缺位（间距/色彩已有先例形态） |

## 3. 任务分段（建议三段 commit）

- **段① 动效令牌三档（U-13）**: design-tokens 新增 motion 族（duration-fast/base/slow
  +easing 标准+stagger）;三档=「全动效/减动效（reduced-motion 降时长）/无动画」——
  prefers-reduced-motion 与 tokens 联动（a11y.css 挂钩）;散点 43 处
  按域批量替换为 var()（机械批替**排除字符串字面量**——CSS_VAR 映射桥教训在案）;
- **段② CSS 拆分（U-08）**: mobile.css 按组件域拆分（styles/ 下分文件: root 变量/
  fab/组件域/暗色镜/媒体查询——拆分后原文件为聚合入口或 main.tsx 多 import）;
  **纯搬家零视觉变化**（diff 应近乎纯行移动）;build/vite 消费链验证;
- **段③ 档位验证**: 三档切换目测表（桌面 devtools 模拟 reduced-motion）+vitest
  0 回归+tsc;build 产物体积变化记录（拆分后 gzip 变化如实入回执）。

## 4. DoD

- motion 令牌三档全链生效（全/减/无——切换可测）;43 散点全令牌化;
- mobile.css 拆分完成（单文件→域文件;纯搬家）;**视觉零回归**（截图对比或
  vitest 既有快照面全绿佐证）;
- vitest/tsc/build 三面 0 红;**CI 全绿**;u02 门禁 0 违规（搬家行带既有
  u02-allow 注释须随行迁移——别掉,掉了即门禁红）。

## 5. 护栏与禁区

- **禁区**: 拆分中**顺手改样式**（纯搬家纪律——任何视觉变更=另卡）;tokens 命名
  （新 motion 键循 V20 语义化命名口径）;FAB 视觉（U-07 域若已收口则冻结其形态）;
- 机械批替排除字面量列;MobileApp.tsx 若 main.tsx import 面改动——最小 diff;
- 共用 mobile.css——与 U-07 严格串行（对账基线含 U-07 收口帧）。

## 6. 停手边界

- 视觉重设计/新组件——不碰;对比度面（21/21 既有门禁）不碰;
- 桌面端 styles 拆分——本卡只动 mobile 面。

## 7. 回执要求

`issues/wf/bravo-U08U13-CSS拆分+动效令牌-回执.md`:三段锚+DoD 逐项+CI 终态
（拆分前后文件清单+体积数字）;CARD-REGISTRY U-08/U-13 双行 CLOSED 回写。
