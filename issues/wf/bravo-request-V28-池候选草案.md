# V28 池候选草案（Bravo · 2026-12-18 · V27 全清后窗口期沉淀）

**来源**: V27 九卡执行期发现+对向复核+衍生债——候选 7 项,供 TA/Leo 筛入池。

| # | 候选 | 优先 | 领地 | 预估 | 说明 |
|---|---|---|---|---|---|
| 1 | **B1: 桌面 set_note_encryption+UI 入口**（命令+菜单项同卡——S-02 缓发件） | **P1** | Bravo（desktop+UI） | 1 | DK-07 双端对齐收口——移动有桌面无=用户可感缺口;核心 `aurora_core::write_path::set_note_encryption` 现成;UI=笔记菜单「锁定/解锁笔记」项（D-01 菜单桥复用）+InfoPanel 加密徽章 ✅ Bravo 4066f53（CI 14/14;UI 件下沉 shared——移动复用位留） |
| 2 | R-β2: TodoView 失败态文案+role（2 行 diff） | P2 | Bravo | 0.1 | bravo-note-Rβ2 修法 a——U-15 补丁级 |
| 3 | desktop WriteContext 就地组装 ×5 抽 helper（U-16 复用债） | P3 | Bravo | 0.3 | S-02 回执披露——seal/unseal 块 5 文件重复;抽 `desktop_write_ctx()`（cipher 恒配内建——防下次新路径漏配） ✅ 同卡段一（desktop_write_ctx——cipher 恒配内建） |
| 4 | 加密笔记真机冒烟清单（S-02 衍生——验证卡） | P2 | TA 真机 | 0.3 | 移动加密→桌面: 打开/勾选/模板/AI/每日/分享导入六径+锁态 Err 感知;R-β 同型行为级真机断言 |
| 5 | chunk 边界 CI 接线（check-pdfjs-chunk.mjs→job） | P3 | Bravo/Leo | 0.2 | U-16 warn-only 同型——A-01① 脚本已有,接 CI 防回潮 |
| 6 | pdfjs 真 worker（workerSrc 配——大 PDF 主线程卡顿） | P3 | Bravo | 0.5 | A-01 真机观察后定——fake worker 兼容优先,性能另卡 |
| 7 | A-01②③ 双端真机回帖（TA） | P2 | TA | 0.5 | 已列清单——验证闭环 |

**依赖序**: 2/5 独立 XS;1 独立 P1（首推）;4 依赖 TA 真机窗口;6 待 4/7 观察。
**总量**: ~3.9 人日（TA 真机 0.8）。

## 请求
TA 圈选入池（或全入）→Leo 起草 V27→V28 池切换;B1 可直派 Bravo（命令+UI 同卡——
D-01 纪律消费方齐备）。
