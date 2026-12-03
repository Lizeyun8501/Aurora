# F-01 尾段回执 · Bravo（任务书 issues/wf/dispatch-F01尾段-KV持久化+协作v2-Bravo.md）

## 前置对账
基线帧 **04604c4→d7e3496**（Leo dk02_s2 收口+CI 15/15 终证——回执注记基线红口径作废）;开工帧 origin/main=d7e3496。

## commit 锚（三帧）
- **8ae2d5c** 段①②: workspace 事实源+发布态 KV 持久化装配（aurora-core 域内 KvWorkspaceSource/KvPublishStateStore+kv_block+mobile-ffi build_share_persistent+registry pubstate 登记）
- **5b7a500** 段③: 桌面 publish 四命令+OnceLock 同源装配（cmd_publish_intent/commit/state/unpublish）
- **5368386** 收口: 帮 Leo 收口 dk02_s2-audit 同帧测试夹具 workspace 字段补（rebase 语义撞车——auto-merge 零文本冲突≠语义无损 二例实证;E0063 编译期抓住）

## 三段 DoD 逐项
- [x] 段一: NoteRecord.workspace 字段（serde default "private" 存量兼容 fail-closed——DK-07 encryption 手法同构）;KvWorkspaceSource 读 note: 元数据（**加密笔记 SealPair 封装反序列化必败→None→private 拒=fail-closed 双保险**——加密笔记本就禁发布）;装配替换 DenyAllWs;**降级模式保持 DenyAll** ✓
- [x] 段一存量兼容单测: f01_kv_workspace_source_legacy_default_private（无 workspace 字段 JSON→"private"）✓
- [x] 段二: KvPublishStateStore `pubstate:{user}:{note}`（per-user 键循 DK-47）;registry 登记 B 类/user_content=false/sync=false/sealed=false;check-kv-namespaces 过 ✓
- [x] KV roundtrip 单测: f01_kv_state_store_roundtrip_restart（publish→**新实例**→state 保持+per-user 隔离——跨重启顶栏红条语义）✓
- [x] A 类红线: workspace 变更走 write_path（本卡零写命令——字段+读面 only;值恒 default 至协作 v2 后续卡）✓
- [x] 段三契约: f01_guard_bypass_path_rejected（池外伪造 token/篡改 nonce/已消费重放三面全 Invalid+state 唯一写通道=publish(token) 经 guard）;桌面四命令走同一 ShareCommands 实例+同一 KV 装配=**单点 guard 零旁路**;错误 PublishError 透传 fail-loud ✓
- [x] FFI/JNI/Java/TS 桥: 零改动同构（装配换底接口不变——FFI 33/33 含 f01_publish_guard_denyall 语义保持）;fallback DenyAll 语义保持（build_share 降级路径零动）✓
- [x] 验证: 域测 11/11（6 新）+FFI 33/33+clippy 全量五跑 RC=0+fmt 0+KV 门禁过+desktop-check 本机不可达→CI 兜底终证 ✓
- [x] **CI 14/14 全绿**（5368386 帧——Test stable 全绿=dk02_s2 修复后基线口径首验）✓

## 技术要点
- **kv_block 一次性裸线程法**: Handle::block_on 嵌套 panic 面根治（桌面 tauri async 命令上下文直接调 sync trait 的 panic 面）;发布面低频,线程开销可忽略;无宿主 runtime（桌面装配期）走临时 current_thread 分支
- **mobile-ffi runtime handle 快照提取**: runtime 移入 struct 前提取（E0382 防御）
- **坑**: clippy 全量五跑教训——rebase 后新帧（Leo 测试）必须重验本机同款口径（本机绿≠含新帧绿）;annotation 无文件级信息时本机同参复现才是定谳正解（三度实证）

## 停手边界
- workspace 写命令（public 段切换 UI/命令面）——协作 v2 后续卡
- 协作者管理与评论（DK-13 L756 完整功能）——不在本卡
- 桌面 publish UI 消费面——命令面就绪,UI 接线后续卡
- 跨端发布态同步（sync）——registry 标 false,如有需要走裁决另立
