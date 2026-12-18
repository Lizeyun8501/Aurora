# V28-B1 桌面笔记加密 UI 配对 · 回执（Bravo · 2026-12-19）

**commit**: 4066f53（10 文件——段一 6 文件重构+段二命令/注册/UI 件/宿主集成/测）
**开工依据**: TA 12-18 22:50 开工令（Leo 派单 e6aae80）。

## 一、验收点六项必答

| # | 验收点 | 答 |
|---|---|---|
| 1 | 移动加密→同步→桌面: 徽章「已加密」+解密读 | 链路全通: InfoPanel 打开即 queryNoteEncryption（cmd_get_note→NoteRecord.encryption）→aes256gcm 显徽章 role=status;正文读走主 save/open 路径（DK-20+S-02 六径恒配）——**真机回帖待 TA**（清单 D） |
| 2 | 桌面锁定→移动解密读 | 反向: cmd_set_note_encryption→core set_note_encryption（HKDF 每笔记密钥——双端同 key_hierarchy）→移动 open_note_content 解密——**真机回帖待 TA** |
| 3 | 锁态点「解锁」→可感非静默 | **vitest 实证**（锁态 reject→onError 原文+onLevelChange 不调=徽章不假变）+宿主 encErrBanner 分流「保管库已锁定,先解锁再改加密（原文）」role=alert 横幅手关 |
| 4 | 段一零行为变化声明 | 6 处 diff 全列（commit body）: helper 带 core 参保两源（get_core/get_booted）;ai attachments=None 覆盖保「不涉附件」;todo/share vault+blocks 前置行保留=Err 序不变;blocks Option 直传（todo 原 Some(blocks)——blocks_store 幂等同值）;core/crypto/vault 来源逐处同原 |
| 5 | u02 0+vitest+tsc 双面+CI | u02 **0**（175 文件）/vitest **176/176**（+6）/tsc desktop+shared **0**/clippy --all-targets -D warnings **0**/fmt **0**/CI 待终证（4066f53） |
| 6 | TA 冒烟 4 项 | 见下 |

**TA 冒烟清单（真机回帖口径）**: ①桌面锁定一篇（⋯→「锁定笔记」）→徽章即显
🔒 ②解锁→徽章消 ③锁定态重启后打开→正文解密读正常 ④保管库锁定/未初始化
状态点菜单→横幅「保管库已锁定…」（Err 不吞）+⑤移动端加密笔记同步到桌面→
打开勾选任务（S-02 现役修复面）/徽章显。

## 二、如实披露
- **R-β3（S-02 回归自审——段一重构时抓）**: import_ctx 容忍无 vault（seal=
  Option 形）,S-02 接的 `content_cipher_pair()?` 破之（无 vault 导入=Err）——
  cipher Option 化对齐修（has_vault 布尔——seal map 消费前存）;导入级别恒
  ENC_NONE 明文早退,None 无安全缺口。**S-02 回执「import 全接」裁决的边界
  修正**——「恒配」在 vault 可用域内保持,无 vault 容忍形按原设计保。
- **UI 形态**: 桌面此前无笔记操作菜单（任务书「现笔记操作菜单位置」预设不存在）
  ——未报受阻（形态合规可落）: 新建落 InfoPanelTabs 头部;EditorPane/DesktopShell 零 diff。
- **UI 件下沉 shared/ui-components**（任务书未指定位置）: 纯展示+宿主注入
  （ReadAttachmentFn 同型惯例）——双端复用（移动加密入口将来同件）+测落
  shared jsdom 环境（desktop 无组件测环境——fuzzy.test 纯函数先例）。
- **desktop 命令测**: 纯透传无逻辑——语义测由 core set_note_encryption
  既有族覆盖（InvalidInput/NoteNotFound/seal 成功）;desktop test profile
  不可行照旧（D-01 定型）——CI desktop-check 编译面兜底。
- **E2E 段**: 落注入写函数参数断言（n-42,aes256gcm——invoke mock 等价面）;PW 真机不替代（VIVO 第九纪律）。

## 三、教训入 daily
- **下沉决策**: desktop 组件测零环境（无 jsdom config/无先例）→UI 件归 shared
  （惯例环境+双端复用）——「件在哪」由「测在哪跑+谁复用」定,非「谁首用」
- **clippy unused vault 链**: `_vault` 改名需核后段引用（todo L203 unwrap 用
  vault——改名反致 find 失败）——**unused 判定先 rg 全函数再动手**
- **u02 fallback hex 逐行注**: 模板串 CSS 每行独立计——一行加注不覆盖全块
