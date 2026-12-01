# 界面设计资产（F-14）——截图基线入仓

> 卡: v26-task-cards-41 L52（P2·4 人日·U-03 同派）。资产=**UI 真值截图**
> （browser-mock 态渲染基线）+ manifest 索引——V26.1 规范六部的视觉对照源,
> 亦是视觉回归基线（后续 Playwright 对拍可挂 CI）。

## 采集

```bash
npm --prefix apps/desktop run build
node scripts/capture-screens.mjs              # 核心四视图
node scripts/capture-screens.mjs --full        # 全九视图
node scripts/capture-screens.mjs --views graph,tag
```

链路: vite preview（browser-mock 态）→ Playwright 逐视图导航+截图。

## 资产规范

- **命名**: `<view>.png`（视图枚举名——与 MainView 对齐）
- **视口**: 1440×900（桌面基线）;移动端资产另立 `mobile/` 子目录（待真机
  高帧截——APK 出包链路侧）
- **主题态**: 默认暗色基线（tokens.ts 真源）;亮色对 `@2x` 后缀另轮采集
- **manifest.json**: 视图元数据索引（caption/bytes/日期/导航命中）+
  history 留档（≤20 轮趋势）
- **更新纪律**: 视图改版后**必重采集**（PR 含 manifest diff——评审按图核
  视觉回归;「资产过期」以 manifest 生成日期>30d 且期间该视图有 commit 为判）

## 视图清单（九视图）

| 键 | 视图 | 截图要点 |
|---|---|---|
| today | 今日 | 收件箱/今日/后续三区+红徽标逾期态 |
| notes | 笔记 | 三栏布局（树/列表/编辑器） |
| tasks | 任务 | TodoView（F-03 依赖 UI 宿主） |
| calendar | 日历 | 周格+六色事件 |
| canvas | 画布 | 节点/深色面板系 |
| graph | 图谱 | 十色节点+面板 |
| tag | 标签 | 标签聚合 |
| review | 复习 | FSRS 统计面板 |
| plugins | 插件 | 软底钮三态 |
