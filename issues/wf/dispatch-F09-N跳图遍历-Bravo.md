# 派单任务书 · F-09——N 跳图遍历（Bravo）

**派单**: Leo · 2026-12-06 · **卡号**: F-09（41 卡总表 L58;P2/6 人日;依赖 F-08 ✅ CLOSED——链路已解）

---

## 1. 前置对账（开工令第一步——必做）

1. `git fetch origin && git log --oneline HEAD..origin/main`——基线帧链
   24aed7c（Leo dtest 收口）→ac2c538（F-08 三段收口）→01f557f（注册表双行 CLOSED 回写）;
   开工帧注明回执。
2. CI 口径: **14/14 全绿常态化**（含 desktop-check 双连绿 24aed7c/ac2c538——
   Test 再红即真回归;desktop-check 若偶发红,先拉注记——**注记通道已修纯 tail
   保真末尾,OOM 标签别再顺走,dmesg 空要当反证看**）。
3. E0063 夹具纪律/动态 today/长命令分段——案录照旧。

## 2. 现状与断点（Leo 已核,2026-12-06）

| 面 | 现状 | 缺口 |
|---|---|---|
| **图数据面** | `build_links_graph` 全图 1 跳边集（nodes+edges+truncated,80 上限）+锁定/trash 语义已定（悬挂虚节点裁决在案 12-04） | **无 N 跳 BFS 遍历**（种子篇出发,bidi 双向,深度 N,邻域子图） |
| **core 底座** | `bidi_link_incoming/outgoing`（BidiLinkProjection per-note 双向邻接）齐 | 遍历聚合层（N 跳闭包/子图抽取）无——可纯命令层组装,core 可零动 |
| **GraphPanel** | v1 交互（节点点击跳转/hover 邻接高亮/布局） | 无种子+N 跳控制（「从本篇看 N 跳」入口+深度调节+结果子图聚焦） |

## 3. 任务分段（建议三段 commit）

- **段① 遍历核心（命令层）**: `build_n_hop_subgraph(seed_id, hops)`——BFS 双向
  （incoming+ outgoing 合成邻接;trash 语义沿用:trash 源不入/trash 目标悬挂虚节点
  ——12-04 裁决口径）;环/自环安全（visited 集）;深度上限 clamp（建议 ≤3 防
  全图爆炸）;单测覆盖（种子边界/环/trash/深度 0=自身）;
- **段② GraphPanel 接线**: 种子入口（当前打开篇「以此篇为中心 N 跳」+命令面板
  直达）;深度 stepper（1/2/3）;子图聚焦态+全图切换;空邻域友好态;
- **段③（可选,余量）**: hover 高亮 N 路径（种子→hover 节点的最短路标注）。
  超范围登记后续卡停手。

## 4. DoD

- 「从任意篇出发看 1-3 跳邻域」全链可用;
- desktop 测试新增面全绿+**CI 14/14**;
- core 零改动优先（纯命令层组装）;若需 core 动——先停手报 Leo 评审;
- 纯新增——`build_links_graph` 既有语义零改（12-04 裁决/trash/锁定面冻结）。

## 5. 护栏与禁区

- **禁区**: build_links_graph 语义/trash 面/事件字典/tokens（用既有 token+u02-allow
  规则——border 行别漏挂,sibling 行教训 0256d8f）;
- a11y: 深度 stepper 键盘可达+aria;
- DesktopShell.tsx 最小 diff（F-08 接线刚动过——外科级再入）。

## 6. 停手边界

- 图布局算法重写（力导向替换）——不在本卡;
- F-14/竞品实测——不碰。

## 7. 回执要求

`issues/wf/bravo-F09-N跳图遍历-回执.md`:三段锚+DoD 逐项+CI 终态;
CARD-REGISTRY F-09 行 CLOSED 回写。
