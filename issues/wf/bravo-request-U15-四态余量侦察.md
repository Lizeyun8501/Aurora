# 侦察报告 · U-15 四态余量收尾（Bravo · 2026-12-16 · 窗口期）

**缘起**: U-15 待任务书（P3 末位）——窗口期侦察落点+判定+预估,供 Leo 起草
零等待;或直批「按侦察结论执行」（~10 行 diff,10min 闭环量级）。

## 三项实况（rg 精确落点——U-09 回执保留三项逐一核）

### ① TodoView 行内态——**建议: 登记矩阵新变体行（非替换）+a11y 微补**
- 落点: `TodoView.tsx:205-210`——面板标题下 `<p>` 三分支: failed→「加载失败
  （已降级）」/open→「加载中…」/正常→统计行
- **语义判定**: TodoView compact=右侧常驻面板——标准 Skeleton 骨架在常驻面板
  =每次刷新重排闪烁（视觉噪音,违「仅基础过渡」）;行内文本态更稳。
  **建议 states.md 矩阵扩「inline 变体」行**: 面板副标题位文本态,常驻面板
  专用,loading/error(降级)两形——登记即合规（U-09「替换=视觉重设计越界」
  保留理由的规范化收口）
- **微改**: `<p>` 补 `role="status"`（行内态无 aria=读屏不播——a11y 对齐
  矩阵 loading/empty=status 口径）;「加载失败（已降级）」降级语义已显数据
  （非纯 error——不路由 alert,与 V24.1 离线裁决同理）

### ② NoteEditor spinner——**已消,如实核销**
rg `spinner|Spinner` 全 desktop 零命中（U-02/U-01 系列期间 Skeleton 化已清
——CollectionView:249 注释「C-05 加载态骨架屏——禁 spinner」即改造痕迹）。
**U-15 该项=已消**（卡面起草时依据 U-09 旧披露——现实已闭合）。

### ③ Suspense fallback——**保留判定落档+a11y 微补**
- 落点: `ShellInfoPanels.tsx:180/182`——lazy GraphPanel/TodoView 包
  `<Suspense fallback={<div>视图加载中…</div>}`
- **语义判定（U-15 卡面明列项）**: Suspense fallback=框架瞬态（lazy chunk
  加载,非数据态）——**不适用四态矩阵替换**（矩阵管数据态;chunk 态=框架
  层）——保留。**建议 states.md 补「框架瞬态（Suspense）=矩阵外——保留
  纯文本+role=status」准则行**（判定落档=卡面「语义判定」项达成）
- **微改**: fallback div 补 `role="status"`（2 处——读屏播报对齐）

## states.md 矩阵补全（卡面「矩阵补全」项）
- 新增「inline 变体」行（①判定）+「框架瞬态准则」（③判定）——两节,~15 行
  文档——U-09 规范的余量收口。

## 预估
**0.3 人日实况**（代码 ~10 行: TodoView role 1 处+Suspense role 2 处+states.md
两节）——卡面估 2 人日基于三项全改造假设;spinner 已消+两项为判定落档,
实况大幅缩水。

## 请求
Leo/Alpha 批: **建议直批执行**（领地 U 系 Bravo ✓;微改+判定落档——无形态
争议）;或起草任务书时照本报告缩预估（2→0.3 人日,三项→两判定一核销）。
