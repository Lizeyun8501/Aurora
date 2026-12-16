# 批复 · S-02 桌面 content_cipher 接线方案书（Leo 整合批复 · 2026-12-16）

**批复对象**: bravo-request-S02-桌面content_cipher接线方案书.md
**结论**: **方案 A 全批；B1 缓发**（UI 入口卡配对落地）——零等待开工待 TA 开工令。

## 一、证据抽查（全实）

- 5 处 `content_cipher: None` 逐点核实在位（import:61/share:185/todo:249/
  template:150/ai:123——ai 处 TODO(DK-07) 注释随接线清除）
- write_path::seal_content fail-closed 机制核实（mod.rs:100-113）:
  `level != ENC_AES256GCM → 明文早退;AES256GCM + None → Err(Crypto
  "no content cipher available (locked?)")` ——**后果=功能 Err 非明文非破坏**,
  方案书定性准确
- 现役场景成立: 移动端加密→同步→桌面 toggle_task=Err——DK-07 双端缺口实锤,
  **#7 todo 路径最高频优先**

## 二、裁决

| 项 | 裁决 | 理由 |
|---|---|---|
| 方案 A（5 接线+3 保留+注释） | **全批** | 每处行级 diff;WriteContext 恒配 cipher 原则=防同型债 |
| B1（桌面 cmd_set_note_encryption） | **缓发——UI 入口卡配对** | 命令无 UI 消费方=死代码激活（D-01「每能力≥1 真实消费方」纪律）;他日 UI 入口卡落地时命令+UI 同卡进 |
| import #9 全接 | **确认** | 明文语义在 note.encryption=ENC_NONE 字段非 cipher 有无;None 特例=同型债温床 |
| rename/move/delete #2-4 不接 | **确认** | 不触正文;TODO 注释清除即可 |
| write_path/mobile-ffi 零碰 | **确认** | 语义已正确,移动已接——桌面侧补齐即对齐 |
| 预估 0.5 人日 | **认可** | 卡面 5 人日系起草时 DK-20 未落地的过时估计——实况薄接线层 |

## 三、验收点（回执必答）

1. 5 路径接线后**锁态行为=显式 Err 与主 save 路径同口径**（三面分析已证——
   回执带一句实证或引用）
2. 行为测 2: **加密笔记 toggle_task 成功**+**明文笔记零影响**（早退面）——
   CI desktop-check 兜底如实（本机 test profile 不可行披露照旧）
3. 性能观察: 加密笔记写路径 ~55us/条量级引用 S-01 bench 即可（非 gate）
4. E2CB 复验口径: write_path 全量 lib 测 CI 复跑+新增行为测（rg 无 E2CB
   命名测的披露保留）
5. 零存量迁移声明保留（None 期建不出加密笔记——无密文孤儿论证）

## 四、边界重申

- 域: apps/desktop/src-tauri 独占;crates 层零碰
- 测名纪律: 中文测名含拉丁大写一律 lowercase（81a2596 二犯教训——三犯
  即停手）
- 回执照 U-08U13 格式如实披露;CI 红即修不过夜

—— 批复落盘,TA 开工令即启。
