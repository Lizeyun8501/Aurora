# 派单任务书 · U-09——四态变体矩阵+冲突屏（Bravo）

**派单**: Leo · 2026-12-08 · **卡号**: U-09（41 卡 L68;P2/6 人日;依赖 U-02 ✅ CLOSED）
**域**: shared/views/states.md（新建文档）+ @aurora/ui-components 四态组件 + ConflictReviewPanel。

---

## 1. 前置对账（开工令第一步——必做）

同池位书帧链（24aed7c→4c45f77——U-07/U-08+13 两书在档）;CI 14/16 全绿常态;
E0063 夹具纪律/案录照旧。**串行**: 与 U-08 共用 mobile.css 面——若 U-08 在途,
本卡先做 states.md+组件矩阵段,CSS 面接线后置。

## 2. 现状与断点（Leo 已核,2026-12-08）

| 面 | 现状 | 缺口 |
|---|---|---|
| **四态底座** | EmptyState 组件在 ui-components;49 文件散布 loading/empty/error 态 | **无统一变体矩阵**——各视图自拼态（视觉/语义不一致;无 success 态体系） |
| **冲突屏** | ConflictReviewPanel（sync 冲突复核——kind 分派 artifact/semantic 两径,DK-49） | 语义可整合入四态体系（冲突=复合态:列表+决策,非纯态）——**数据语义冻结,仅呈现层归一** |
| **文档** | shared/views/ 仅 build 脚本——**states.md 不存在** | 四态规范文档缺位（矩阵+使用准则） |

## 3. 任务分段（建议三段 commit）

- **段① 变体矩阵+states.md**: 四态变体族（loading/empty/error/success——
  骨架/插画位/文案区/操作位四槽结构）;states.md 落规范（矩阵表+每态
  用例+反例）;ui-components 组件族实现（tokens 驱动——V20 语义键）;
- **段② 视图接入**: 高频视图按矩阵接入（列表/搜索/图/市场优先——纯替换
  既有散拼,不改业务语义）;conflict 屏呈现归一（ConflictReviewPanel 数据
  面冻结,外框入矩阵体系）;
- **段③ 测试+门禁**: vitest 四态渲染测（每态一断言面）+a11y（四态 aria-live
  语义）;tsc/vitest 0 红;CI 全绿。

## 4. DoD

- states.md 在档+四态组件族落地;高频视图接入 ≥5 处散拼替换;
- conflict 屏呈现归一（数据语义零改——DK-49 分派径冻结）;
- vitest 新增面全绿+CI 全绿;u02 0 违规（新样式循 tokens,u02-allow 惯例）。

## 5. 护栏与禁区

- **禁区**: ConflictReviewPanel 决策语义/数据面（kind 分派/DK-49 冻结）;
  tokens 命名面;既有视图业务逻辑（纯态呈现替换,不动交互语义）;
- MobileApp.tsx ⚠ 最小 diff;u02 border 行教训照旧。

## 6. 停手边界

- 全库 49 散拼文件全量接入——非本卡（高频优先,余量登记后续）;
- 插画资产创作——用既有图标族（F-14 设计资产域,不新做插画）。

## 7. 回执要求

`issues/wf/bravo-U09-四态变体矩阵-回执.md`:三段锚+DoD 逐项+接入清单
+CI 终态;CARD-REGISTRY U-09 行 CLOSED 回写。
