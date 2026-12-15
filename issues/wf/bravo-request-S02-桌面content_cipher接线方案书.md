# 方案书 · S-02 桌面 content_cipher 接线（Bravo 侦察 · 2026-12-16）

**缘起**: S-02 阻在「方案书先行」（卡池推进序 S-01→D-01→**S-02**）——等派单
窗口期出方案书供 Leo/Alpha 批复,批复即派单零等待（窗口期侦察惯例）。

## 一、卡面漂移修正（起草时 ×3 → 实况 7 处 None——rg 全扫实证）

卡面写「lib.rs:132/1727+ai_commands.rs:123 三占位」——起草后已漂移:

| # | 位置 | 函数 | 操作 | 定性 |
|---|---|---|---|---|
| 1 | lib.rs:132 | `content_cipher_pair()` | — | **已实现**（DK-20 落地——L616/L750 主 save 路径已装配 Some——卡面过时项） |
| 2 | lib.rs:1645 | WriteContext（rename_folder 前） | 重命名 | **None 合理保留**——不触正文 |
| 3 | lib.rs:1684 | WriteContext（move/trash 路径） | 移动 | **None 合理保留**——不触正文 |
| 4 | lib.rs:1756 | WriteContext（delete 同口径） | 删除 | **None 合理保留**（TODO 注释可清） |
| 5 | **ai_commands.rs:123** | `cmd_ai_commit_liquify` | **写正文** | **接线**（真断链） |
| 6 | **template_commands.rs:150** | `cmd_create_from_template` | **写正文** | **接线**（真断链） |
| 7 | **todo_commands.rs:249** | `cmd_toggle_task` | **写正文**（block 态变） | **接线**（真断链——最高频路径） |
| 8 | **share_commands.rs:185** | `cmd_import_share` | **写正文** | **接线**（统一口径） |
| 9 | import_commands.rs:61 | import | 写正文 | **接线+注释保语义**（「导入为明文写入（ENC_NONE）」=**笔记级别**语义非 cipher 语义——cipher 恒配早退不影响;消除 None 特例） |

**接线面=5 处**（#5-9）;**保留面=3 处**（#2-4——rename/move/delete 不触正文,接了也无用——如实保留并清 TODO 注释）。

## 二、机制定性（write_path 已 fail-closed——非数据破坏）

`write_path::seal_content`（mod.rs:100-113）: `level != ENC_AES256GCM → 明文早退`;
`level == ENC_AES256GCM && cipher None → 显式 Err（"no content cipher available (locked?)"）`。
**故 5 处 None 的后果=加密笔记在这些路径操作 Err（功能断链）——非静默明文、非数据破坏**。

**现役场景（非纯预备）**: 桌面无加密级别设置面（`set_note_encryption` 仅
mobile-ffi:1232）——但**双端用户在移动端加密笔记→同步到桌面→桌面打开**
（主路径 L616 有 cipher 可解密读 ✓）→**勾任务（#7）/模板/AI 落同类笔记=Err**。
DK-07 双端对齐的缺口实锤。

## 三、三面分析（卡面要求）

### 锁态面
`content_cipher_pair()` 依赖 `get_vault()`——vault 未初始化/锁态时 Err。
接线后 5 路径锁态行为=显式 Err（与主 save 路径 L616 同口径——**一致性天然对齐**,
无新增锁态语义）。cmd 层既有 Err 通道直透（不吞）。

### 性能面
ENC_NONE 笔记 `seal_content` 早退=**零开销**;加密笔记每次写=HKDF+AES-GCM
单次（S-01 bench 同量级 ~55us/条——toggle_task 高频亦无感）。**无性能顾虑**。

### 迁移面
零存量迁移: None 时期建不出加密笔记（无密文孤儿）;ENC_NONE 笔记照旧明文。
唯一历史影响=「加密笔记在 5 路径 Err」的功能债——接线即修（无需数据修复）。

## 四、方案

**A（主体·建议全批）**: 5 处 `content_cipher: None → Some(content_cipher_pair()?)`
（复用 lib.rs:133 既有函数——每处 1 行级 diff）+3 处保留面清 TODO 注释+import
注释改写（级别语义保留）。**WriteContext 恒配 cipher 原则**（消除 None 特例——
防未来加密笔记新路径漏配同型债）。

**B1（可选·对齐补全）**: 桌面 `cmd_set_note_encryption`（对齐 mobile-ffi:1232
——调 `aurora_core::write_path::set_note_encryption`——Rust 一命令+invoke_handler
注册;UI 入口另卡不在本卡）。

## 五、边界预写死（裁决点先行）

- 领地: apps/desktop/src-tauri（Bravo ✓）;write_path/mobile-ffi **零碰**（cipher
  语义已正确,移动已接——对齐=桌面侧补齐）
- **import 争议预写死**: 全接（#9）——「明文导入」语义在 note.encryption=
  ENC_NONE 字段,不在 cipher 有无;None 特例留着=未来同型债温床
- rename/move/delete 三处（#2-4）**不接**（不触正文——接=无意义噪音 diff）
- 测试: 行为测「加密笔记 toggle_task 成功+明文笔记零影响」（desktop tests——
  本机 test profile 不可行(30G 盘)→CI desktop-check 兜底,如实）
- E2CB 既有测试面: rg 无 E2CB 命名测——按卡面「复验」义=write_path 全量
  lib 测复跑（ci 已覆盖）+新增行为测

## 六、预估

A=**0.5 人日**（5 行级 diff+注释+行为测 2+CI 轮询）;B1=+0.5 人日（命令+注册+测）。
卡面估 5 人日——实况远低（DK-20 已落主路径——剩余=薄接线层）。

## 七、请求

Leo/Alpha 批复方案（A 或 A+B1）→以 `bravo-*` 前缀重发派单——零等待开工。
