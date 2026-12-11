# U-09 四态变体矩阵回执 · Bravo（任务书 dispatch-U09-四态变体矩阵-Bravo.md）

## 前置对账
U-08/U-13 已收口（fd4a28c——共用 mobile.css 面串行前置解）;基线续其帧。

## 三段 commit 锚
- **024d5d6** 段①: SuccessState 组件+states.md 矩阵规范
- **db9f368** 段②: 八处散拼接入+冲突屏外框归一
- **3b0183c** 段③: 四态渲染测+aria 语义级对照

## 段① 四态族补齐
- **SuccessState**（EmptyState 同族四槽: check 圆环插画/title/hint/可选行动）——
  role=status+aria-live=polite（结果通知不抢焦点——与 ErrorState role=alert 强语义分级）;
  var(--success) 令牌色驱动
- **shared/views/states.md**: 矩阵总表（四态×role/插画/文案/操作/时效六列）+aria 语义
  分级准则+每态用例反例+冲突屏复合态定位+接入准则四条

## 段② 接入清单（散拼替换 8 处——≥5 ✓）
| # | 文件 | 面 | 替换 |
|---|---|---|---|
| 1 | TrashView（desktop） | 四态齐 | !invoke→EmptyState/error→ErrorState/空→EmptyState trash/加载→Skeleton |
| 2 | ShellAgentReview | 空态 | 「暂无审计记录」→EmptyState |
| 3 | ShellSidebar | 空+错 | 书签空→EmptyState;目录树失败→ErrorState（两处） |
| 4 | SnapshotList（mobile） | 空态 | 「暂无快照」→EmptyState notes |
| 5 | ShellEditorPane | 加载 | 「加载中…」→Skeleton rows=6 |
| 6 | ConflictReviewPanel（mobile） | 空冲突 | →EmptyState——**DK-49 kind 分派径冻结,仅外框呈现归一** ✓ |

**保留如实披露（非替换——语义判定）**: TodoView 行内状态行（面板标题下小字——
替换=视觉重设计越界）/Suspense fallback「视图加载中…」（瞬态框架语义非数据态）/
NoteEditor spinner（E 系敏感面——余量登记后续卡）。

## 段③ 测试
- c05States 扩 3 测: SuccessState 渲染+action 回调/**四态 aria 语义级对照**
  （error=alert·success=status+polite·loading aria-label·empty=status）/
  无 action 纯确认形态

## DoD 逐项
- [x] states.md 在档+四态组件族落地（SuccessState 补齐 success 体系）
- [x] 高频视图接入 ≥5 处（8 处——清单表）
- [x] conflict 屏呈现归一（数据语义零改——DK-49 冻结 ✓）
- [x] vitest 新增面全绿（163/163）+u02 0 违规;CI 终态见下

## 验证矩阵
vitest 163/163（含新 3）· u02 门禁 0 · desktop/mobile tsc 0 红

## 停手边界
- 全库 49 散拼全量接入——未做（高频优先,余量: TodoView 行内态/Suspense
  fallback/NoteEditor spinner/ShellInfoPanels 等——登记后续）
- 插画资产创作——未做（用既有线性族 ✓）
