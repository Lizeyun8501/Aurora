# 四态变体矩阵 · Aurora 视图状态规范（U-09 · 2026-12-10）

> 单一真源：组件实现 `@aurora/ui-components`（`views/EmptyState.tsx` 四态家族）。
> 本文档=矩阵规范+使用准则；新视图接入按此表，散拼态一律替换。

## 一、矩阵总表

| 态 | 组件 | role / aria | 插画位 | 文案区 | 操作位 | 时效语义 |
|---|---|---|---|---|---|---|
| **loading** | `Skeleton` | `role=status` + `aria-label="加载中"` | 骨架条（禁 spinner 转圈） | 无（纯结构暗示） | 无 | 瞬态——数据到位即卸载 |
| **empty** | `EmptyState` | `role=status` | 线性 SVG 六景（inbox/search/trash/notes/calendar/generic）+ custom 槽 | title（必）+hint（选） | 单主行动（选——空态只留一个） | 稳态——直至用户行动产生数据 |
| **error** | `ErrorState` | `role=alert` | 无插画（红字语义即位） | title（默认「加载失败」）+hint | 重试（选） | 瞬态——重试成功即卸载 |
| **success** | `SuccessState` | `role=status` + `aria-live=polite` | check 圆环（success 令牌色） | title（必）+hint（选） | 后续行动（选——如「完成」） | 瞬态确认——完成反馈场景 |
| **loading/empty-fail· inline 变体**（U-15 登记;R-β2 前提修正） | 面板内行内文本（常驻面板专用——如 TodoView compact 副标题位） | loading=`status`;失败=`alert`（**纯失败/清空=alert 归位**;仅「数据仍显」的真降级才=status） | 无 | 文本（「加载中…」/「加载失败」） | 无 | 同源态——常驻面板骨架重排闪烁=视觉噪音违「仅基础过渡」，行内更稳 |

> inline 变体=矩阵登记变体（非替换项）：仅常驻面板适用；整页/首屏加载仍用 Skeleton 行。

## 二、aria 语义分级（a11y 准则）

- **error=alert**（assertive）: 失败需即时感知——读屏立即播报；
- **success=status+polite**: 结果通知不抢焦点——排队播报；
- **loading/empty=status**: 状态陈述——不催促。
- 离线态**不路由至 error**（V24.1 裁决: 离线不显示常驻错误条——同步徽章面承担）。

## 三、每态用例与反例

### loading
- ✅ 列表首屏/搜索进行中/附件读取中——`<Skeleton rows={n} />` 行数场景化；
- ❌ 禁 spinner 转圈（V19 §1.4「仅基础过渡无装饰动画」）；
- ❌ 数据已缓存仍全屏骨架（应先渲染缓存再静默刷新）。

### empty
- ✅ 收集箱空（inbox 插画+「去捕获」单行动）/搜索无果（search）/回收站空（trash）；
- ✅ title/hint/action **全场景传入**——组件零业务文案（工单铁律）；
- ❌ 多个行动按钮（空态决策负担——只留一个主行动）；
- ❌ 用 empty 表达 error（「加载失败」不是空——语义混用=读屏误导）。

### error
- ✅ 数据加载失败+重试按钮（onRetry 必传——错误态无重试=死路）；
- ✅ hint 说明失败原因与出路（如「检查网络后重试」）；
- ❌ 离线态走 error（V24.1 裁决）；
- ❌ 吞错不显示（静默失败=最差态——至少 ErrorState 无按钮形态）。

### success
- ✅ 同步完成/导出完成/操作确认——短暂呈现或 toast 化由场景定；
- ✅ 完成页场景（如首次配置完成）带「完成」后续行动；
- ❌ 高频操作每次弹 success 屏（打扰——toast 承担轻反馈）；
- ❌ success 代替 empty（「今天没有任务」是 empty 不是 success）。

## 四、冲突屏定位（复合态——不进四态矩阵）

`ConflictReviewPanel`（DK-49）=**列表+决策复合态**（冲突条目列表+逐条决策）——
数据语义与 kind 分派径冻结；仅外框（容器/标题/空冲突文案）复用本矩阵的
empty 形态（「无冲突」=empty 的 trash/generic 景——非独立态）。

## 五、接入准则

1. 新视图四态**必齐**——缺态=DoD 不完；
2. 散拼替换**纯呈现层**——业务逻辑/交互语义零改；
3. 样式循 tokens（u02 门禁——`u02-allow` 注释仅限合法 fallback 形态）；
4. 插画资产=既有线性族（F-14 域——新插画另卡）。
5. **框架瞬态（Suspense fallback）=矩阵外**（U-15 判定落档）: lazy chunk 加载非数据态——纯文本+`role=status` 保留，不替换四态组件；
6. **常驻面板行内态合规**（U-15）: 骨架重排闪烁=视觉噪音——行内文本态+`role=status`（本表 inline 变体行）即合规，非越界。
