# 派单任务书 · F-08——混合检索 RRF+语义徽章（Bravo）

**派单**: Leo · 2026-12-05 · **卡号**: F-08（41 卡总表 L54;注册表批次三 P2/10 人日;依赖 O-01 ✅ CLOSED）
**推进序**: ①dk02_s2 ✅→②F-01 尾段 ✅→③O-07 ✅（三挂账也已收口）→**④ F-08（本卡,批次三功能大卡）**

---

## 1. 前置对账（开工令第一步——必做）

1. `git fetch origin && git log --oneline HEAD..origin/main`——基线帧链
   16bdd70（O-07 收口）→6f20b1f（Leo 快修线: migration/backlink/HTML 三根因+CI 对策③）;
   开工帧注明回执。
2. **CI 现状如实披露**: Test (stable)/Clippy/Rustfmt/MSRV 等 13 面 14/14 常态绿;
   **desktop-check 当前红**=Leo 基建战役在途（dtest 编译内存边缘态 OOM,四帧同象;
   兜底重跑对策 6f20b1f 已推）——**非本卡回归基线**。本卡 DoD 以
   **Test (stable)+Clippy+fmt 全绿**为主面终证;desktop-check 若红,回执注明
   「 Leo 基建线在途」即可,不挂本卡账;若 desktop-check 转绿=顺带全绿。
3. E0063 夹具纪律/测试种子动态 today/长命令 <250s 分段——案录教训照旧。

## 2. 现状与断点（Leo 已核,2026-12-05）

| 面 | 现状 | 缺口方向 |
|---|---|---|
| **Rust 底座** | `HybridSearcher`（l2_engines/hybrid_search.rs）: search_hybrid+RRF 融合+测试（rrf_both_beats_single 等）✅ 齐;bootstrap `build_hybrid_searcher`（core+vec_idx+embed 三件套装配）就位 | 移动端无 hybrid 建置（mobile-ffi A-09 高级搜索=纯 BM25——注释明示） |
| **桌面命令面** | DesktopShell 搜索 `searchNotes(q, semantic?'hybrid':undefined)` 语义开关雏形已接;CommandPalette 有「进入全局搜索」入口+语义开关 | 无独立 SearchView 组件;结果面无语义徽章 |
| **徽章面** | HitSource（Bm25/Vector/Both）在 core traits 已有——UI 未消费 | 卡面「语义徽章」=结果行展示来源（BM25/向量/双命中）+融合分 |

## 3. 任务分段（建议三段 commit）

- **段① 语义徽章数据链**: search 命令面透出 HitSource+RRF 分（TS 契约同步
  shared/types;含移动端镜像字段——向后兼容追加）;
- **段② SearchView 组件**: 全局搜索结果页（命令面板「进入全局搜索」落地成真页面;
  徽章渲染+双模式切换+空态/降级态——AI 不可达时纯 BM25 提示,复用既有降级语义）;
- **段③ mobile hybrid（可选段,据段②后余量）**: mobile-ffi 高级搜索接 hybrid
  执行器（A-09 扩展——无向量建置时降级 BM25,同桌面降级语义）。
  若范围超卡,登记后续卡停手。

## 4. DoD

- 段①②交付后: 混合检索全链可用（开关→RRF 融合→结果+徽章）;
- vitest/tsc 面 0 红;**Test (stable)+Clippy+fmt 全绿**（desktop-check 按上口径）;
- 纯新增面——**core hybrid_search.rs 已绿测试零改动**（trait 底不动,只接 UI 链）;
- 若发现底座真 bug——停手登记快修卡（不夹带,域隔离纪律）。

## 5. 护栏与禁区

- **禁区**: hybrid_search.rs 测试/trash 面（dk02_s2 系刚收口）/事件字典 41 冻结面
  /V20 tokens 命名面（用既有 token,不新增裸 hex）;
- 共用文件: SearchView 新建免冲突;DesktopShell.tsx 接线最小 diff
  （本卡与 U-05/U-12 共用——接线段保持外科级）;
- a11y: 徽章非纯色语义（携文本/图标+aria）——U-04 同款纪律。

## 6. 停手边界

- 移动向量建置（nomic 本地模型移动侧加载）——不在本卡,段③只做降级语义;
- F-09 图遍历（依赖本卡）——另卡;
- coverage enforce——继续挂 Leo 裁决。

## 7. 回执要求

`issues/wf/bravo-F08-混合检索-回执.md`:三段锚+DoD 逐项+CI 终态（desktop-check
按基建口径注记）;CARD-REGISTRY F-08 行 CLOSED 回写。
