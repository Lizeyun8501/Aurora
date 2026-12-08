# 派单任务书 · U-10 复用率度量 + U-12 平板/折叠屏回归（Bravo）

**派单**: Leo · 2026-12-08 · **卡号**: U-10（41 卡 L69;P2/2 人日;依赖 U-01 ✅）
**状态更新（12-08）**: **U-10 段已由 Leo 直执行收口**（scripts/measure-ui-reuse.mjs+基线入档 docs/evidence/ui-reuse-baseline.md|json+`npm run ui:reuse`;复用率 0.417/嫌疑 0）——**Bravo 只接 U-12 段（平板/折叠屏回归）**,基线帧对账含 U-10 收口帧。
+U-12（L70;P2/2 人日;依赖 U-05 ✅）——两卡均为度量/回归型小卡,**打包同派**
（域不重叠: U-10=新脚本零碰撞;U-12=MobileApp+E2E——**若 U-07 在途则 U-12 段
后置,先做 U-10**）。

---

## 1. 前置对账（同池位书帧链 24aed7c→4c45f77;CI 全绿常态;案录照旧）

## 2. 现状与断点（Leo 已核,2026-12-08）

| 卡 | 面 | 现状 | 缺口 |
|---|---|---|---|
| **U-10** | 度量脚本 | scripts/ 无 measure-ui-reuse.mjs | **复用率无度量**——组件复用/重复实现比例无基线数字 |
| **U-12** | 平板双栏 | A-10 SplitPane ≥768px（tabletSplit+旋转 resize 不卸载+localStorage 记忆——MobileApp.tsx 既在） | **无回归测**——断点/旋转/折叠形态无 E2E 面保护 |

## 3. 任务分段（建议两段 commit）

- **段①（U-10）measure-ui-reuse.mjs**: 组件复用度量脚本——
  ①import 图静态解析（tsx 源扫:自研组件 vs ui-components/shared 引用占比）
  ②重复实现嗅探（同名类/同构 JSX 块启发式）;输出 JSON+摘要行;npm script
  挂 `ui:reuse`;**基线数字落档 docs/evidence/ui-reuse-baseline.md**（当期
  快照,不设门禁阈值——度量先行,阈值另卡）;
- **段②（U-12）平板/折叠回归面**: vitest 视口族（≤375/768/1024 三档断言
  tabletSplit 启停+rotation resize 语义）;E2E c12 平板档（Playwright 视口
  模拟——SplitPane 渲染/选择记忆 localStorage 断言）;折叠屏=双宽断点
  （768 过渡带 jitter 防抖——既有 resize 处理验证）。

## 4. DoD

- `npm run ui:reuse` 可跑出复用率数字+基线入档;度量零侵入（纯读源码）;
- 平板三档视口+旋转+记忆面全测（vitest+E2E）;折叠过渡带回归断言;
- tsc/vitest/E2E 全绿;**CI 全绿**;度量脚本不进 CI 门禁（先行观测口径）。

## 5. 护栏与禁区

- **禁区**: SplitPane 业务语义（A-10 裁决口径冻结——比例/拖拽/记忆行为）;
  MobileApp.tsx 只允许测试相关 import;组件源码零改（U-10 纯度量,U-12 纯测试——
  发现真 bug 停手登记 Leo,不顺手修）;
- E2E 视口模拟=playwright config 档位——不引新依赖。

## 6. 停手边界

- 复用率阈值门禁化——另卡（本卡只立度量与基线）;
- 真机折叠屏验证——E2E 模拟面为准（真机验收属 TA 面挂账族）;
- U-07/U-08 在途冲突时——U-12 段后置,U-10 段先行。

## 7. 回执要求

`issues/wf/bravo-U10U12-复用度量+平板回归-回执.md`:两段锚+DoD 逐项
（**含复用率基线数字与平板测清单**）+CI 终态;CARD-REGISTRY U-10/U-12
双行 CLOSED 回写。
