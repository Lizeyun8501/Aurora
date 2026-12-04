# O-07 测试覆盖补强回执 · Bravo（任务书 issues/wf/dispatch-O07-测试覆盖补强-Bravo.md）

## 前置对账
基线帧链 5368386→8b6b838→cd6daa0（Leo dk02_s2-audit CI 终证）;开工帧 origin/main=39cf237。
CI 口径确认: 14/14 常态化;**本卡全程零 Test job 红**（dk02 基线红口径未复发）。

## 四段 commit 锚
- **d572f01** 段① migration 失败面（8 测: 三变体注入+回滚边界+跨版本链）
- **0b2834a** 段② desktop 六件补测+CI Test 步激活（装点测首跑）
- **0cc7b52** 段②尾 诊断通道（dtest artifact+annotation raw-tail）
- **7786797** 段③ mobile-ffi 审计补厚（4 测: 错误透传/降级边界）
- **27aa267** 段②尾2 装点测红面处置（五测挂起+快修卡登记）
- **295c46e** 段④ coverage grep 域补;**CI 14/14 全绿终态帧**

## DoD 逐项
- [x] 段① migration: Open（/proc 不可写）/Exec（垃圾文件）/Query（坏 _migrations 表）
  三变体专型 matches! 断言;record_failure 触发器注入→Exec+**DDL 幂等自愈回归**;
  v1→v6 直达链六代产物抽验+v3 起增量重记+落盘往返幂等——**12 passed+4 ignored**
- [x] 段② desktop 六件: ai/block_ref/import/attachment/collection/plugin 内联 mod
  （plugin build_policy_list 三面 #[tokio::test]+MemoryKVStore）;豁免登记:
  calendar/backup 零纯函数面（薄壳,逻辑在 core 域有测）/lib/main 进程入口/
  palette/wiki 零 helper/sync b64 单行
- [x] 段③ mobile-ffi 4 测: wifi_only KV roundtrip+降级 InitFailed 透传/
  bookmark CRUD+错误形态+降级「core 未初始化」/events create-delete 幂等+
  **upsert 语义澄清（update-or-create 仅 id 空——审计产出）**+现状锁定/
  calendar_vm+block_ref 形态+降级;**FFI 37/37 全绿**
- [x] 段④ coverage: grep 域补 migration/mobile-ffi（下周周跑 summary 自动含）;
  **取数通道如实披露**: workflow_dispatch 触发+artifact 下载均需 token
  （免认证面仅 check-runs+annotations）——数字表留 Leo 触发后 artifact 补录;
  enforce 未启用（交裁决——卡面纪律遵守）
- [x] CI **14/14 全绿**（295c46e——含 desktop-check 新 Test 步）

## 重大产出（超出测试本身的发现）

### ① desktop 测试零执行通道真相+激活
Test job exclude aurora-desktop（GTK 链）+desktop-check 只 check——
**src-tauri 全量 #[cfg(test)] 历史从未运行**（todo/tag/shortcut 等 9 文件
「装点测」）。本卡 CI desktop-check 增 Test 步激活全量;首跑红面=真实债面:
- 大面绿（share/tag/template/todo/shortcut/plugin/…+O-07 六件全绿）
- **5 红处置**: export_html 四测=真产品 bug（HTML 导出渲染断链——bold/h1/
  code/wikilink 全丢空标签;inline_wikilinks 纯函数绿佐证=md_to_html 主链断）
  →#[ignore]+quickfix-desktop-html-export-登记.md;backlink trash 图红=
  语义分歧裁决面（悬挂虚节点显示 vs 彻底隐藏——Leo/用户拍板）

### ② migration 版本跟踪失效（真产品 bug）
apply_v3/v4/v5/v6 尾漏 record_version——MAX 停 2/每次启动重走 v3-v6（DDL
存在性护栏下 no-op 幸存）/日志谎报;characterization 测锁现状+
quickfix-migration-record-version-登记.md;4 理想行为测 #[ignore] 等修复。

### ③ 测试基建
- CI dtest 证据通道（artifact+annotation raw-tail——红面免认证定位闭环）
- cfg(test) helper 惯例扩展（conn_mut_for_tests——同 apply_v1_on 先例）

## 验证矩阵
migration 12+4i · mobile-ffi 37/37 · desktop 6 新测+全装点测（CI Test 步）·
clippy 本机段①③面绿+CI 全量 · fmt 0 · **CI 14/14（295c46e）**

## 停手边界
- coverage enforce 启用——数字+评审交裁决（未启用）
- 两真产品 bug 修复——快修卡另立（migration record_version+desktop HTML export）
- backlink trash 图语义——裁决卡
- E2E UI 链/竞品实测——不在本卡

---

## Leo 整合验收+三挂账快修线收口（12-04 晚）

**验收结论**: CI 16bdd70 帧 14/14 实证（check-runs）;四段锚+DoD 全过;
「装点测真相+CI Test 步激活」为**超额产出**（src-tauri 测试历史从未执行——
激活即暴露五红,全部登记处置,无静默）。

**三挂账全收口**（Leo 快修线 6330767+f10c5c5）:
1. migration record_version: apply_v3-v6 尾补记——16/16 绿（四 ignore 解挂+characterization 回正）;
2. backlink trash 语义裁决: **维持悬挂虚节点**（与悬挂/锁定同族+trash 可恢复+源文引用真实;修测对齐,实现零改动——用户若偏好彻底隐藏为单函数改留回滚线）;
3. HTML 导出三根因: **inline_emph_links break 丢段**（主根因——无标记剩余段全灭）+heading 级数 off-by-one+href 双重转义——四 ignore 测解挂,纯函数抽取 rustc 直编 **12 断言全过**（本机语义验证,绕 GTK 链——方法沉淀: 纯函数门可脱离 crate 依赖独立证）。

**f10c5c5 帧备注**: Test(stable) success;desktop-check exit 101=**runner OOM 于三方依赖编译段**（oom 注记+内存快照 1.4Gi+tauri/x11rb 编译尾迹;ignore 只跳执行不跳编译——测试二进制与白天四绿帧同构,无编译增量可归因）。语义验证三通道在案,CI 通道以下一帧 desktop-check 绿为终证;若复现 OOM 则升级为基建回归排查项。
