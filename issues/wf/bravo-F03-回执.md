# F-03 回执 · Bravo（任务书 issues/wf/dispatch-F03-任务依赖UI-Bravo.md）

## 工单假设对账（首节）
| 任务书「缺位」 | 实况 | 处置 |
|---|---|---|
| TS 桥方法 | **已在**（Alpha 3c130c4 同帧全落:真桥+mock localStorage aurora.taskDeps+环检测） | 对账即收 |
| TasksView 依赖区 | **已在**（前置 sheet/blocked 徽章/环拒 alert） | 对账+1 缺陷修（见下） |
| 桌面 UI 接线 | **真缺位**（TodoView/TodoBoard 零依赖面） | 本卡交付（见挂点决策） |
| E2E | **真缺位**（scripts/tests 无 f03） | 本卡交付 14/14 |

## 交付
1. **桌面**: TaskDependencyPanel.tsx（新独立组件——非 Shell 前缀零禁区）+KanbanBoard 最小接线（行卡 🔗 前置入口+blocked 真值徽章+Esc 关浮层）。**挂点决策**: 依赖域=GTD 投影行 task_id（内核 set/get/blocked 同域）;桌面唯一同域消费面=KanbanBoard（cmd_board_tasks 行）;TodoView 列表模式=BlockStore 块域（noteId/blockId）**无 GTD id 不映射**——挂点唯一正解=看板行卡（TodoView board 模式实现体）,回执明示。invoke 参数 camelCase（taskId/dependsOn——C-11 教训）。环拒 Rust 域错误透传 role=alert（fail-loud,不二次判定）。
2. **移动缺陷修**: TaskRowF04 依赖区仅 N≥1 渲染→**零依赖任务首条依赖无处可加**（闭环断点）;修=「＋ 前置」弱入口恒显（task-dep-add 样式弱化）。
3. **E2E f03TaskDeps.mjs**: 14 断言全绿（①弱入口②dialog a11y+空态③建依赖徽章④taskDeps 精确持久化⑤blocked 派生⑥同 id 合并防膨胀⑦环拒 alert⑧环拒零写入⑨移除+幂等清空⑩徽章消失⑪零 pageerror）。

## DoD 勾选
- [x] TS 桥真/mock 双态+契约注释（既有+对账）
- [x] TasksView 依赖区（列表/添加/移除/环拒 toast）+首建入口缺陷修
- [x] E2E f03TaskDeps.mjs 全绿（14 断言≥8）
- [x] 门禁零违规+tsc 0 红（本卡新增面;**基线红披露**: 双端 tsc 恒红于 AttachmentPreview pdfjs-dist TS2307——stash 对照确证既有（F-02 引入 optional 依赖未装）,本卡零新增）
- [x] 桌面段: **接线**（非降级——通道五命令已备+KanbanBoard 挂点落地）

## 领地例外披露（帮 Alpha 收口——阻断本卡 build 的存量债）
- **U-02 死引用债**: shared/ui-components/package.json `"@aurora/design-tokens": "*"` ——包不在 workspace 也不在 registry,**root npm install 恒 404**（node_modules 被清后不可恢复）;tsc/vite/vitest 走三处 alias 不走该行=死引用。修=删该行（1 行,解析零影响）。
- **F-02 optional 依赖未装**: pdfjs-dist@4.10.38 装回（--no-save——registry 真有此版本,`npm ci` 可复装）。
- 两修合计=双端 build/tsc 链复通（本卡与后续任何卡的 dist 重建前提）。

## 验证矩阵
E2E 14/14（首跑）· 门禁 0 违规 · vitest 144/144 · 双 build ✓（mobile 42s/desktop 41s）· dtsc/mtsc 本卡零新增错（基线 pdfjs 既有红 stash 确证）· 回归 C-01 21/21+top-paths 10/10+C-13 8/8 · 双端 tauri 行为面=CI 兜底（PW=browser-mock 无内核——C-11 同口径披露）

## commit 锚（终态）
- **bdcfd7d** feat(F-03): 桌面依赖面板+移动首建入口修+E2E 14 断言+帮 Alpha 收口①（U-02 死引用）+②（pdfjs 装回）
- **b4240af** fmt 收口: F-01 14 处未 fmt
- **b8af6cb** clippy 收口②: F-01 unused Instant
- **ff300f0+f2ff867** clippy 收口③: F-01 JNI 五函数 not_unsafe_ptr_arg_deref 局部 allow+fmt 对齐

## CI 终态（f2ff867 帧 · 14 门）
**13/14 绿**: Rustfmt/Clippy/desktop-check/MSRV/Docs/Hardcoded color gate/KV namespace gate/Event dict parity/TS typecheck+vitest/E2E top-paths/三 guest build/Test(iroh) ✅
**Test(stable) 唯一红=dk02_s2_trash_flow_roundtrip**——二十+卡一致基线红（A-11 案录口径）;同帧实证: f03_task_dependency_roundtrip ok/f01/f11 ok,mobile-ffi 32 passed/1 failed——**非 F-03 引入**（本卡 E2E 面零 Rust 测试改动）。
