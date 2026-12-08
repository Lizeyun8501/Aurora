# F-09 N 跳图遍历回执 · Bravo（任务书 issues/wf/dispatch-F09-N跳图遍历-Bravo.md）

## 前置对账
基线帧链 24aed7c→ac2c538（F-08）→01f557f→b874a05（U 系备派）→开工;CI 口径 14/14 常态绿。

## 四段 commit 锚
- **64c44fd** 段①: 遍历核心（build_n_hop_subgraph 纯函数+cmd_n_hop_graph+七测）
- **75db371** 段②: GraphPanel 接线（种子入口+深度 stepper+子图聚焦/全图切换+态面）
- **d6e6691** 段③: hover 最短路径标注（BFS 无向——种子→hover 路径边高亮+种子金边）
- **d77a55e** 段④（Leo 代修）: 环回目标误入悬挂分支——cycle_safe 测抓真 bug
  （match 卫兵落空致虚节点多计 3≠2;我诊断同根因同修法 743e9cc——Leo 先落即让位弃重复帧）

## DoD 逐项
- [x] 「从任意篇出发看 1-3 跳邻域」全链: InfoPanelTabs 链接图谱 tab→「以此篇为中心」
  +1/2/3 跳 stepper→cmd_n_hop_graph→子图渲染（degree 用 hop 反向=视觉层次即深度语义）
- [x] desktop 测试新增面全绿+CI 14/14（d77a55e 终证——f09 七测 CI dtest 全过）
- [x] core 零改动（纯命令层组装——backlink_commands.rs 旁路新增 ✓）
- [x] build_links_graph 既有语义零改（12-04 裁决/trash/锁定面冻结——旁路新增 ✓）

## 设计要点
- **S1 标题锚语义对齐**（自查捕获初版重大错位: 出链集=标题列表非 id——
  backlinks_of 按标题反查同源）;trash 语义沿 12-04 裁决（源不入不遍历/目标悬挂虚节点显示）
- hops clamp ≤3+节点 80 截断（truncated 分文案: 全图=裁剪/nhop=可缩深度）
- a11y: 控件 group+aria-label;stepper aria-pressed 键盘可达;无种子禁用+title 说明
- 态面: n-hop 加载态（防闪空）/空邻域友好态/降级不炸全图

## 验证矩阵
cargo check --all-targets RC=0（5m14s）· tsc 0 红（段②③各验）· **CI 14/14 全绿**（d77a55e）
· 七测: seed_zero/bidi/two_hops/cycle_safe/trash_semantics/truncated/clamp——CI dtest 全过

## 协作记录
- **cycle_safe 行为测抓真 bug**（环内回边误标悬挂——「行为级测试是复核核心武器」再证）
- CI 红诊断: check-runs annotation raw-tail 直读 failures 段（免认证通道）→定位
  f09_n_hop_cycle_safe 3≠2;Leo 同帧代修（rustc 直编 harness 12/12 绿——O-07 先例法绕 GTK
  **新法学习: 本机可验桌面纯函数测**）
- 显示层吞字再证: GraphPanel `[hover` 经 bash sed/rg 显示为 `over`——Read 核真才定案

## 停手边界
- 图布局算法重写（力导向替换）——未碰 ✓
