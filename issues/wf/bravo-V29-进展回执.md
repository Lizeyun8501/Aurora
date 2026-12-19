# V29 进展回执（Bravo · 2026-12-20）——#1 段三 3a/#2/#3 三件落地

## 交付（三 commit——一次 push CI 一轮）
| # | commit | 产出 | 验证 |
|---|---|---|---|
| **#1 3a** | 0836c28 | 云 AI 密钥面板 **shared 件**（AICloudKeyPanel——宿主注入 Read/WriteCloudKeyFn,B1 同型;三态状态行 kc/vault/未设/读取失败——存储形用户可见不静默;**掩码契约**: CloudKeyStatus 仅 masked 尾 4 位,全 key 零出现在类型/DOM;保存后输入清空+显示复位/清除仅 has_key/Err 原文 alert 不吞/Enter 保存） | vitest **5/5**（掩码 DOM 断言 sk-proj 零出现/三态/保存清除/锁态 alert）;u02 0;tsc 0 |
| **#2** | a8735aa | desktop 主路径 WriteContext helper 化 ×4（create/update/delete_note+create_folder——标准形等价）**-122 行**;None 保留面 7 处不碰（S-02 裁决）;前置行按 clippy unused 精删 7（update_note vault 后段 spawn 用——保留） | clippy -D warnings **0**/fmt 0 |
| **#3** | fdc88f7 | TodoView **真降级**（R-β2 修法 b）: 刷新失败保留旧数据（同引用零重渲）+语义分流（有数据→「刷新失败（已降级）」status/无→「加载失败」alert——R-β2 准则前提「已显数据」成立） | vitest 2（纯函数抽——desktop 无 jsdom 口径）;desktop vitest 11/11 |

**全量**: shared vitest **181/181**/desktop 11/11/tsc 双面 0/u02 0/fmt 0/clippy 0;CI 待终证（三 commit 合一 push）。

## #1 段三 3b（待段一→段二 Alpha exposed）
- `cmd_get_cloud_api_key_status`（{has_key, alg, masked 尾 4}）+`cmd_set_cloud_api_key`（空串=清;走 load_secret_from/save_secret_to——**真消费成立验收点 1**: 生产调用 rg ≥2 在此落）
- 面板挂载点: AI 设置面（现无——增量面板;入口建议设置区 ShortcutSettings 旁同款模态——或依 Leo 意见）
- **依赖**: bootstrap 装配 `RoutedSecretSealer`（段二 exposed 名）——Alpha 落即 10min 接线
- 段一段二未动（pull 核: 9cf7ee4 后仅 docs）——**不抢 Alpha 领地**;若 Alpha 线不可用,建议 Leo 兜底直做（S-03 先例）

## 教训
- **unused 判定以 clippy 报行为准**（自写 60 行窗脚本误判漏/多删两向——删 vault 行致 update_note E0425——「按报行精确」非「函数内正则全删」）
- **fmt 四犯**（python 改 Rust 行——commit 前 fmt 实跑铁律）
