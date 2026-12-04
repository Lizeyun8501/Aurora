# dk02_s2 专项回执 · Leo（trash_flow 基线红根因收口）

**日期**: 2026-12-03 · **锚点**: 04604c4 · **结论**: 双层根因收口,本地三面全绿

## 背景与挂账

`dk02_s2_trash_flow_roundtrip`（mobile-ffi 五段: 未软删 purge 拒/软删→list/restore 回归/
幂等重删+purge 永久/purge_expired 30 天口径+days=0 边界）——**二十+卡一致 CI 基线红**
（A-01~A-11 案录+F-03 帧+V20 帧完全同形）,历次回执均按「基线红口径」分离归因。
本专项立项挖真根因（推进序 ①——CI 全绿是所有卡的护栏地基）。

## 根因（双层——证据链在案）

### 根因① FFI 入口漏改（V19 时代古董）

`mobile-ffi delete_note_impl`（L1078）裸调 `kv.delete("note:{id}")` **硬删**——
DK-02 S1 软删写路径落地时漏改的入口。**trash: 标记键从未写入** →

- `list_trashed()`（core 扫 `trash:` 前缀）恒空 → 断言 ② 直接红（`left: 0, right: 1`）;
- **真产品 bug**: 移动端删除笔记=无恢复永久丢失（桌面 cmd_delete_note 早已同源走写路径;
  FFI 侧 restore/purge/purge_expired 四件全走写路径——唯独 delete 漏改）。

### 根因② 投影数据源不识别软删（同类病灶,桌面同带）

`aurora-bootstrap` 任务投影+标签投影**数据源闭包**扫全量 `note:` 键不滤 `trash:`——
软删后物理键保留（restore 数据源语义）,NoteDeleted 级联清理的行被
`catch_up` 尾部 verify（表行数<源行数→判损坏）**rebuild 复活**:

- 幽灵任务行 → TodayView 统计入已删笔记（today_view_stats 断言红——修复过程首跑实证）;
- 幽灵标签行 → 智能文件夹计入已删笔记;
- **桌面端今天即带病**（桌面一直软删,verify-rebuild 路径长期存在）。

### 修复（双层同 commit）

1. `delete_note_impl` 走 `write_path::delete_note` 软删（与桌面/FFI restore/purge 同源）;
   幂等=覆盖刷新 deleted_at_ms;不存在→NoteNotFound 显式 error（fail-loud,错误域已登记）;
   NoteDeleted 事件由 write_path 发布（原手工 publish 双发消除）。
2. 双闭包 tokio::join 双前缀扫描,soft-deleted 不播种（与 `list_notes_impl` 同口径）;
   fallback 模式 DenyAll/MemState 语义不动。

## 验证（本地三面+CI 终证）

| 面 | 结果 |
|---|---|
| aurora-mobile-ffi 全量 | **33/33 绿**（含 dk02_s2 五段+today_view_stats 回归双绿——修复前该面 32/1 唯一红即本卡） |
| aurora-bootstrap --lib | 6/6 绿 |
| aurora-bootstrap --test dk02_s1_trash | 15/15 绿 |
| aurora-core | 本卡零 diff——CI 终证 |
| isomorphic_write_path/plugin_policy_e2e | 本地 30G 盘链不动（磁盘战役）——**CI 终证**（两测与 trash 面无共享状态,风险面低） |

## 环境战役记录（30G 盘第三次）

全 workspace debug 链+全量测试二进制周期性 100%（前科 2026-10-19）——
`tools-freespace.sh` 救援后测试二进制连不进 30G 盘。策略: 大二进制面交 CI 终证,
本地只证主链（lib+trash+mobile-ffi）。期间 504×2 断连——**当场 commit 锚定**生效
（04604c4 在断连后完好）。

## CI 意义与收尾

- Test job 唯一基线红清偿——**CI 预期 14/14 全绿**（dk02_s2 挂账收口,二十+卡一致红债终偿）;
- 后续卡回执「基线红」口径**作废**——若 Test 再红即真回归,不得再挂基线账;
- 41 卡总表推进序 ① 收口 → ②F-01 尾段（已派 Bravo,任务书 `dispatch-F01尾段-KV持久化+协作v2-Bravo.md`）。

## CI 终证补记（22:41 落章）

**52be0a6 帧 15/15 全绿**（check-runs API 实证,Test (stable) 于 14:41:05Z success 收官）:
Test (stable)/Test (iroh-transport)/desktop-check/Clippy/Rustfmt/MSRV/KV gate/
hardcoded-color gate/TS typecheck & vitest/Event dict parity/Docs 零断链/
三 Wasm guest/backup drill——无一失败。
**历史性帧**: 二十+卡以来 CI 首次全绿;isomorphic_write_path/plugin_policy_e2e
本地 30G 盘未跑面由 Test (stable) green 一并终证。基线红口径自此作废生效。

## 同类遗留（非本卡范围,登记待裁决）

- daily 投影 rebuild（event_bus/projection.rs L200）扫 `note:` 建日历索引,
  未滤 trash:——软删 DailyNote 的 daily:{date} 索引复活风险（影响面: 日历入口指向回收站笔记）;
- 搜索索引 rebuild 面同审计建议（l1_infrastructure/search.rs / vector_search.rs 扫 note: 面）。

## 同类遗留裁决终态（996b018,当晚收口）

**全审计结论（登记面+顺带 9 个 note: 扫描点全扫）**:

| 面 | 结论 |
|---|---|
| 搜索 rebuild 闭包（bootstrap L692） | ✅ 已滤（DK-02 S1 补丁在案）——零改动 |
| vector_search（L308 重建+L264 检索） | ✅ 已滤——零改动 |
| list_tree / evaluate_smart_folder | ✅ 已滤——零改动 |
| **daily 投影 rebuild** | ✗ 未滤→**修复**: 三段语义（活源 map→重灌→实证软删日期清幽灵索引）;清扫限实证软删面,防 seal 误判 |
| **blocks 派生 rebuild** | ✗ 未滤→**修复**: trash: 在册者不重派生 |
| 物理层扫描（verify_dual_write/resolve_origin_parent/collect_subtree/sort/move） | 语义正确不滤（物理完整性/恢复数据源） |

验证: aurora-core lib 549 全绿（新增双测四断言: 软删专属日清扫/活跃日重灌/同日混合活源为准/陈旧指向覆盖）;bootstrap 三面 15+6+5 全绿;fmt+clippy 零红。

**既存盲区登记（不扩卡）**: DailyNoteProjection seal 形态 rebuild 恒 no-op
（note: 密文 decode None 失败）——与旧行为一致,生产未注册该投影;
dk19 测试环境实证（seal 下索引不动,locate 双检兜底读路径安全）。

## 同类遗留卡 CI 终证补记（12-04 早收口）

- **2034f32 帧**: 13/14 绿后 `desktop-check` 僵尸 job——起跑 15:05Z 十小时
  in_progress 无输出（GitHub 基建异常,非代码问题;同帧 Test/Clippy/MSRV
  全绿,同基底上帧 52be0a6 desktop-check 七分钟绿）。
- **同帧集成终证**: Bravo F-01 尾段 5368386 帧 **14/14 全绿**（check-runs
  实证）——含本卡全部修复+双测（Bravo 帮收口 rebase 语义撞车: NoteRecord
  增 workspace 字段致本卡测试夹具 E0063,git 零文本冲突但语义破——
  auto-merge 成功≠语义无损 三例实证,已入案）。僵尸 job 被覆盖,本卡关账。
