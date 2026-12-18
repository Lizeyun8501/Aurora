# 任务书 · V28-B1 桌面笔记加密 UI 配对（+段一 ctx helper）——派 Bravo

**开工令**: TA 2026-12-18 22:50 已发（Leo 派单前置毕——本帧即 Bravo 开工依据;
fetch 对账后段一→段二串行推进,回执照 U-08U13 格式如实披露）。

**池位**: V28 #1（P1 首推——S-02 批复 B1 缓发件,消费方本卡齐备）+#3（P3,
段一先行——B1 命令消费）。**领地**: apps/desktop（src-tauri+UI）独占;crates 零碰
（`aurora_core::write_path::set_note_encryption` 现成,note.rs:89——level 值域
ENC_NONE/ENC_AES256GCM 已校验）。**预估**: 1+0.3 人日。

## 段一 · desktop WriteContext helper（#3——U-16 复用债,S-02 回执披露）

- **现状**: S-02 接线后 seal/unseal 块 WriteContext 就地组装 5-6 文件重复
  （ai_commands/template/todo/share/import/daily——`content_cipher_pair()?` 每处手挂）
- **做法**: lib.rs 抽 `desktop_write_ctx() -> Result<WriteContext, String>`
  （**cipher 恒配内建**——防下次新路径漏配,S-02「恒配原则」结构化收口）;
  既有 5-6 处逐一替换为 helper 调用——**纯重构零行为变化**（diff=删重复行）
- **边界**: 仅 desktop;mobile-ffi 同型重复不在本卡（另议）;rename/move/delete
  保留面（S-02 裁决 None 合理——不触正文）**维持 None 不改**（helper 可带
  `without_cipher()` 变体或就地保留,Bravo 定——回执披露选型理由）

## 段二 · 命令+UI 同卡（B1——D-01 纪律: 每能力≥1 真实消费方）

### 命令（src-tauri）
- `cmd_set_note_encryption(note_id: String, level: String) -> Result<(), String>`
  —— desktop_write_ctx 组装+`set_note_encryption` 直调+invoke_handler 注册
- **移动参照**: mobile-ffi:1232（self.content_cipher 恒配形——DK-07 S4）
- **锁态语义**: vault 锁定 → core Err（"locked?" 文案既有）→ **Err 直透 UI 可感**
  （不吞不静默——S-03/S-04 fail-closed 同族）

### UI（desktop/src）
- **笔记菜单项「锁定笔记/解锁笔记」**（现笔记操作菜单位置——键盘可达,
  disabled 态+aria 明确;label 按当前 level 切换）
- **InfoPanel 加密徽章**（ShellInfoPanels 或笔记标题位——level=AES256GCM 显锁形
  徽章+「已加密」可读文本;四态口径: 加密态=success/status 族非 error）
- **错误路径**: 锁态 Err → 既有 toast/横幅面提示「保管库已锁定,先解锁再改加密」
  （禁静默失败）;成功后徽章即时更新（乐观或重读——Bravo 定）
- **样式**: u02 颜色门禁全过（硬编码色零——V20 令牌族）;states.md 矩阵合规

### 测试
- 命令: 行为测（desktop tests——CI desktop-check 兜底口径,本机 test profile
  30G 盘不可行如实）: level 值域错 Err 透传+vault 锁定 Err 透传+成功路径
  往返（set→meta level 读回）
- UI: vitest 徽章三态（无/已加密/锁态 Err 横幅）+菜单项 label 切换
- **E2E**: 可落则一段（菜单点击→invoke mock 断言参数）——不强求,回执披露

## 验收点（回执必答）

1. **移动加密→同步→桌面**: 笔记徽章显「已加密」+打开解密读正常
   （DK-07 双端对齐终章——S-02/S-03 链路全贯通）
2. 桌面新锁定一篇→移动端同步后打开=解密读（反向对齐）
3. 锁态（vault locked）下点「解锁」→ 可感提示非静默
4. 段一重构零行为变化声明（6 处替换 diff 全列）
5. u02 门禁 0+vitest+tsc 双面 0+CI 14/14（desktop-check 含）
6. TA 冒烟清单 4 项（桌面锁定/解锁/徽章/锁态提示——真机回帖口径）

## 停手边界（五条）

- crates 层零碰（write_path/seal_content 现成）
- mobile-ffi/mobile UI 零碰（移动侧已接——对齐=桌面补齐）
- 不改加密级别值域/密码学参数（ENC_NONE/AES256GCM 二值既定）
- 不做批量加解密/首次锁定向导（另卡）
- 布局重设计禁（U 系视觉零变口径——徽章为增量元素）
