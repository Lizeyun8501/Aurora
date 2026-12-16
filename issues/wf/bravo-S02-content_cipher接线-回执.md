# S-02 桌面 content_cipher 接线 · 回执（Bravo · 2026-12-17）

**批复依据**: le批复-S02（方案 A 全批/B1 缓发）+ TA「继续」=开工令。
**commit**: aa37df6（7 文件 +104/-15——行级接线+测+注释）

## 一、接线面实况终局（方案书 5+3 → 实况 **6 接线+7 保留**——勘察截断如实）

| 面 | 处 | 明细 |
|---|---|---|
| **接线** | 6 | ai_commit_liquify / create_from_template / **toggle_task**（最高频现役）/ import_share / import / **daily_note_open**（ensure_daily_note 写正文——方案书漏列,开工 rg 全列补接——head 截断三犯教训再实证） |
| **保留** | 7 | move_note / rename_folder / delete_note（#4）/ purge_note / purge_expired / smartfolder_create / smartfolder_set_rule——全不触笔记正文,cipher 不需要;TODO(DK-07) 注释全清,理由注释 7 处 |
| 既有 | 4 | lib.rs save/open/trash 恢复等主路径 DK-20 已接（方案书计 2,实为 4——同次全列修正） |

WriteContext 构造终局: **desktop 17 处=10 Some+7 保留 None（全带理由注释）**——裸 None 清零（rg 核验）。

## 二、Leo 验收点五项必答

1. **锁态同口径**: 行为测②实证——cipher None 对加密笔记 save_note_content
   =Err 含 "no content cipher"（write_path::seal_content mod.rs:109 与主
   save 路径同源同文案——非新语义）;open_note_content 同形（note.rs:73）。
   接线 6 路径锁态=content_cipher_pair()→get_vault() Err（与主路径 L616
   同一函数——口径天然一致,无分支）。
2. **行为测 2**（core write_path 可链接 crate——本机真跑）:
   - ①`s02_加密笔记_save_open_往返_cipher恒配`: create→set_encryption(
     aes256gcm)→save（toggle 写面）→**落库非明文**→open 往返解密等
   - ②`s02_加密笔记_cipher_none_err_明文笔记零影响`: 明文笔记 None save
     /open 正常（早退零影响）;加密笔记 None save=Err（fail-closed,**记录
     不破坏**——Err 路径不落明文断言）
   - desktop 层端到端（cmd_toggle_task 需 AppCore+VAULT+ATTACH 三 state
     重装）本机 test profile 不可行（30G 盘——D-01 定型）→CI desktop-check
     编译面兜底+core 行为测承担语义验证——如实。
3. **性能**: 加密笔记写=HKDF+AES-GCM 单次 ~55us/条量级（S-01 bench
   d606642 同算法族引用——非 gate）;ENC_NONE 早退零开销（seal_content
   mod.rs:106 级 if——接线对明文笔记零成本）。
4. **E2CB 口径**: rg 全仓无 E2CB 命名测（披露保留）——复验=core write_path
   全量 lib 测复跑（563/563——含 dk02_trash_tests 全族）+新增行为测 2;
   CI Test job 复跑终证。
5. **零迁移声明**: None 时期加密笔记在这 6 路径=Err（建不出/写不进）——
   **无密文孤儿产生**;存量 ENC_NONE 笔记照旧明文——接线零数据修复。
   （反例排除: 移动端建加密笔记→同步→桌面**主 save 路径 DK-20 已接**
   可正常读写——此前 6 路径 Err 的笔记未被破坏,fail-closed 保数据。）

## 三、B1 缓发遵裁决
cmd_set_note_encryption 不落（无 UI 消费方=死代码激活——D-01 纪律）;
他日 UI 入口卡落地时命令+UI 同卡进（批复原义）。

## 四、验证矩阵
| 门 | 结果 |
|---|---|
| core lib test | **563/563**（35.2s——+2 新测） |
| desktop clippy --all-targets -D warnings | **RC=0**（3m28s——真 pc 树注入） |
| fmt --check | clean（&& 链纪律——四犯后首次全程链式） |
| CI 14 检 | 待终证（aa37df6） |

## 五、教训入 daily
- **rg head 截断三犯**（勘察虚标同族）: 方案书 7 处 None 来自 `rg | head -8`
  截断——实况 13 处（+daily_note_open 写正文漏接=若开工不复核=漏网）;
  **定scanner 全源扫必无管道**（`rg ... | wc -l` 先总数再列）——「全源 grep
  范围虚标」的 head 形态
- **XOR 桩多字节非对合**: byte→char 改字节流——rev 桩对合恒成立（测桩选型）
- **desktop clippy 环境法升级**: fakepc（/tmp 被清需重建 25 pc）→**apt
  解包树真 pc**（~/.local/pkg/root/usr/lib/x86_64-linux-gnu/pkgconfig 42 个
  真 .pc——PKG_CONFIG_PATH 注入——更稳不丢）

## 六、下一步
CI 终证→registry S-02 CLOSED+U-15 待批（侦察报告 a25922b）。
