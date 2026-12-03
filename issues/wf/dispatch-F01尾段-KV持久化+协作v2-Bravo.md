# 派单任务书 · F-01 尾段——PublishState KV 持久化+协作 v2 接口（Bravo）

**派单**: Leo（dk02_s2 专项并行线） · 2026-12-03
**卡号**: F-01 尾段（41 卡总表 L41「公开发布四重防护+协作 v2」下半;上半 8fb4e83 已收）
**优先级**: P1 · 预估 8-12 人日 · 批次二尾段

---

## 1. 前置对账（开工令第一步——必做）

1. `git fetch origin && git log --oneline HEAD..origin/main`——本卡基于 origin/main 最新帧;
   **Leo dk02_s2 修复（04604c4 系列）在途**: trash_flow 基线红收口,Test 面 33/33 本地绿。
   若 origin/main 尚未含该帧,**等 CI 转绿再开工**（避免基线含红归因混淆）;
   若已含,对账后在回执注明基线帧 hash。
2. CI 现状口径: Test 面预期**全绿**（dk02_s2 已修）;Clippy/fmt 面零债。

## 2. 现状与断点（源码注释明示的三处「后续段」）

F-01 四重防护主体已交付（8fb4e83）: 防护域 `share_commands.rs`
（PublishError 三型 fail-closed/intent 两段式 30s TTL 单次 token/
PublishWorkspaceSource+PublishStateStore 依赖注入）+ FFI 四命令
（`publish_intent_json`/`publish_commit_json`/`publish_state_json`/`publish_unpublish`）
+ JNI 四导出+Java 壳+移动 UI（发布入口/二次确认/顶栏红条/撤销）+TS 桥。

**装配断点**（mobile-ffi `build_share()` L337-378,三处源注释明示）:

- `DenyAllWs`（L341「KV 接线前缺省——can_publish/intent 全拒」）——workspace 查询恒返 private;
- `MemState`（L348「PublishState——顶栏标识源;KV 持久化后续段」）——发布态内存态,**重启即丢**;
- L284「KV workspace 持久化随协作 v2 后续段」。

**桌面侧现状**: desktop `share_commands` 模块（mod share_commands:
cmd_create_share/cmd_import_share/cmd_share_send/cmd_inbox_list）是**分享链接链路**,
与公开发布（publish）不同域;桌面 publish 路径未接——属协作 v2 接口面。

## 3. 任务范围（三段,段序即 commit 序）

### 段一 · PublishWorkspaceSource 真实接线（workspace 事实源裁决）

- 裁决并落地 workspace 事实源。**建议方案**（循 DK-07 encryption 字段先例）:
  `NoteRecord` 增加 `workspace` 字段——`#[serde(default = "default_workspace")]`
  返回 `"private"`（**fail-closed: 存量数据全 private=全拒发布**,防护 3 语义保持;
  与 encryption 字段的存量兼容手法同构）。
- 实现 KV 版 `PublishWorkspaceSource`: 读 note 元数据取 workspace 段;
  未知笔记/读取失败 → None → 域内已定 private 兜底拒（勿改域语义）。
- `build_share()` 装配替换 `DenyAllWs`;**降级模式（fallback）保持 DenyAllWs**
  （无 core 无 KV——fail-closed 起步语义不破）。

### 段二 · PublishStateStore KV 持久化（跨重启顶栏红条）

- 实现 KV 版 `PublishStateStore`: 发布态落 KV,`build_share()` 装配替换 `MemState`;
  重启后 `publish_state_json` 返回准确（Published 保持——顶栏红条持久语义）。
- **KV 命名空间必须登记** `kv_namespace_registry.rs`（O-02 门禁:
  新前缀未登记,CI `check-kv-namespaces` 直接红）。登记口径建议:
  B 类/user_content=false（仅 note_id+bool 态,无正文）/sync=false（发布态先本地,
  跨端同步语义如有需要走裁决另立）/sealed=false。key 形态循 DK-47 per-user 段
  （如 `pubstate:{user_id}:{note_id}`）——与 notesnap/task 等 per-user 键惯例对齐。
- **A 类红线**: note: 域写入必须走 write_path——workspace 字段变更经 write_path
  record 更新,**不得直写 note: 键**（kv_namespace_registry A 类门禁会拦）。

### 段三 · 协作 v2 接口（guard 单点防御接口化——非完整协作者功能）

原 issue 清单 L756（DK-13 域）:「协作者管理与评论」=协作 v2 完整功能,**不在本卡**。
本卡只交付**接口契约**（share_commands.rs L13 域 doc 已明示:
「所有发布路径（桌面/移动/协作 v2 后续接口）必须经本域 guard,单点执行不允许绕过」）:

- 契约: 协作 v2 后续接口的发布路径消费面——意图/提交/撤销/状态查询四命令
  对协作域暴露的稳定接口（trait 或领域函数面）+单测锁「绕过 guard 的发布路径必拒」;
- 桌面 publish 命令面: 如接线,新增 cmd_publish_* 走同一 ShareCommands 实例
  （桌面装配同源——不允许桌面绕过移动侧已定的四重防护语义）;
- fail-loud: 契约违反场景显式 error（错误域 error-domain-map.md Share/Publish 系列登记）。

## 4. 域边界（多 agent 并行分工——Leo dk02_s2 专项并行走 trash/write_path 面）

**Bravo 可动**:
- `crates/aurora-core/src/l3_domain/share_commands.rs`（域内+新接口段）
- `crates/aurora-core/src/write_path/mod.rs` **仅限 NoteRecord.workspace 字段行**
  （serde default 存量兼容——⚠ 共用文件窄面,Leo dk02_s2 线 04604c4 已收口不触碰该文件,冲突面趋零;
  若 fetch 后发现该区域有变,rebase 先行）
- `crates/mobile-ffi/src/lib.rs` build_share 装配区（L337-378）+FFI publish 命令区
  （L1763-1790）+JNI/Java 壳/TS 桥 publish 面
- `crates/aurora-core/src/kv_namespace_registry.rs`（新前缀登记行）
- desktop `share_commands.rs` 如需 publish 接线（段三第二点）

**禁区（零改动——违规即返工）**:
- trash 域全链（write_path/note.rs 软删/restore/purge/purge_expired+trash: 键语义）——Leo 专项域
- bootstrap 装配闭包区（task/tags 播种——Leo 04604c4 刚动过,串行锁定）
- 事件字典 41 冻结面——零新事件（协作域事件走 Alpha 裁决另立,本卡不新增）
- DesktopShell 六域/tokens 全链（U-02 零违规门禁）/shared 组件/npm install 冻结
- `dk02_s2_trash_flow_roundtrip` 及 trash 相关测试——不动

## 5. 护栏纪律（V20/U-02 教训入卡）

1. **机械改动批替须排除字符串字面量列**（V20 CSS_VAR 映射桥实锤——批替波及串值致写面/消费面分裂）;
2. **每段即 commit**（504 断连/环境重置吞未提交注入——check 过≠安全）;
3. 硬编码颜色零新增（须 tokens 化——U-02 全量阻断门禁）;
4. 对比度 21/21 保持（新增文字面过 check-contrast）;
5. 磁盘满: `tools-freespace.sh`（30G 盘 workspace debug 链周期性 100% 前科）;长编译分段给结论。

## 6. 验收 DoD（回执 `issues/wf/bravo-F01尾段-回执.md` 逐项对账）

- [ ] 域单测: workspace 真实源放行/拒双面+fail-closed 兜底保持+KV roundtrip
      （publish→新实例→state 保持）+token TTL/单次消费语义回归（既有四测全绿）
- [ ] 段一存量兼容: 无 workspace 字段的存量 KV JSON 反序列化为 private（serde default 单测）
- [ ] kv_namespace_registry 登记行+check-kv-namespaces 过
- [ ] 协作 v2 接口契约单测: 绕过 guard 的发布路径必拒（单点防御锁死）
- [ ] FFI/JNI/Java 壳/TS 桥四层同构+fallback 模式 DenyAll 语义保持
- [ ] tsc 三面 0 红+vitest 全绿+E2E c13 8/8+f03 14/14+门禁 0+对比度 PASS
- [ ] CI **14/14 全绿**（dk02_s2 收口后 Test 面应全绿;若 Test 红,先对账是否本卡引入——
      trash 面红非本卡引入时按基线口径引用 Leo 专项回执）
- [ ] 回执落盘+CARD-REGISTRY F-01 行状态回写（锚点 commit hash）+41 卡总表勾选
