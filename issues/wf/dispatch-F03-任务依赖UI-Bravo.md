# F-03 任务依赖 UI · Bravo 独立任务书

> 派单: Alpha 线 Leo · 2026-12-01 · 卡: v26-task-cards-41 L43（P1·5 人日·O-01 已交）
> 分工依据: Alpha 线占用 apps/desktop 六域文件+shared tokens 链（U-01/U-02）;本卡域=移动+桌面双端任务视图,与 Alpha 零交集。

## 现状（已备好的地基——不要重做）

- **Rust 域已交付**: `crates/mobile-ffi/src/lib.rs`
  - `task_set_dependency(task_id, depends_on)`（L1892——写边+环拒）
  - `task_remove_dependency(task_id, depends_on)`（L1913）
  - FFI 单测 `f03_task_dependency_roundtrip`（L4491——写边→读边→环拒→移除→幂等全链）
- **Java 壳已交付**: `UniffiAppCore.java` L461 `taskSetDependency`/`taskRemoveDependency`+JNI 导出
- **缺位（本卡任务）**: TS 桥方法 + 双端 UI 接线 + E2E

## 任务边界（本卡只做这些）

1. **TS 桥**: `apps/mobile/src/adapters/androidPlatform.ts`
   - 接口 `taskSetDependency?(taskId: string, dependsOn: string): string` + remove 同
   - 真桥调 `bridge().taskSetDependency`;mock 走 localStorage `aurora.taskDeps`（Record<string,string[]> 形——E2E 可造数,惯例同 marketplace）
2. **移动 UI**: `apps/mobile/src/views/TasksView.tsx`
   - 任务行展开/详情面板加「依赖」区: 已依赖列表（可移除）+ 添加依赖（任务选择 sheet）
   - 环拒错误显式 toast（Rust 域错误透传——fail-loud 不静默）
3. **桌面 UI**: `apps/desktop/src/components/TodoView.tsx`
   - 同语义（桌面 invoke 走 `cmd_task_set_dependency` 若缺则补 Rust tauri 命令壳——**查先**: 桌面命令注册面在此文件外,若 Rust 壳无通道,桌面段降级「移动先行」交付并回执注明）
4. **E2E**: `scripts/tests/f03TaskDeps.mjs`（mock 桥全链: 建依赖→列表→环拒断言→移除→幂等,8 断言起步）

## 硬纪律

- **禁区（Alpha 占用——碰即冲突回滚）**:
  - `apps/desktop/src/components/DesktopShell.tsx` + Shell 前缀六域文件
  - `apps/desktop/src/design/tokens.ts` + 全仓任何 tokens 引用
  - `shared/ui-components/src/**`（U-02 清零门禁全域——任何 hex/rgba 新增即 CI 红）
- **硬编码门禁全量阻断已生效**: 新 UI 颜色一律 `var(--*)`/`tokens.color.*`;mock 数据 hex 禁用
- commit 规范: `feat(F-03): …` 单卡单锚;push 前跑 `node scripts/check-hardcoded-colors.mjs`（必须零违规）+`cd apps/mobile && npx tsc --noEmit` 0 红
- 环拒语义以 Rust 域为准（`f03_task_dependency_roundtrip` 的错误形态）——UI 不做二次判定,透传显示

## DoD（验收——Leo 整合面）

- [ ] TS 桥真/mock 双态+契约注释
- [ ] TasksView 依赖区（列表/添加/移除/环拒 toast）
- [ ] E2E f03TaskDeps.mjs 全绿（≥8 断言）
- [ ] 门禁零违规 + tsc 0 红 + vitest 144 基线不破
- [ ] 桌面段: 接线或降级回执二选一明示

## 回执

交付后在 `issues/wf/` 建 `bravo-F03-回执.md`:commit 锚+DoD 勾选+降级说明（如有）。
