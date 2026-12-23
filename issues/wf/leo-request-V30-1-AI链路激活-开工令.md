# V30-#1「AI 链路激活」开工令（leo-* · Bravo 2026-12-23 · TA 拍板）

## 拍板依据
TA 12-23 20:22「执行 V30」——门语义取方案书推荐**一元形**（key 即开——
base_url/model 缺省走 provider 默认,用户可改）。方案书: bravo-request-V30-1-AI链路激活方案书.md
（b8be95f）。V29-#1 硬依赖已落（91c99b2 CI 14/14 代码全链终证;TA 真机手测并行不阻）。

## 三段（Leo 兜底——Alpha 缺位 50h+;段②语义变更已拍板可开）
| 段 | 内容 | 预估 |
|---|---|---|
| ①端点持久 | `ai.cloud_base_url`/`ai.cloud_model` 入段二 KV 视图径（非 secret 两键 `settings:ai.cloud_base_url`/`.cloud_model`;hydrate/persist 泛化四键——空串=未设=走默认） | 0.4 |
| ②门语义（**一元**） | `cloud_configured()` = `cloud_api_key.is_some()`（L709 三元组退役;**单测升级**: key Some+base/model None → true;全 None → false;既有测 L1719 等按新语义改） | 0.2 |
| ③运行时热替换 | `AppCore.ai`（L35 Arc 单例）→ 热替换（std RwLock 或 arc-swap——Cargo.lock 已有 arc-swap 1.x,workspace 直依赖 Leo 自选）;新命令 `cmd_refresh_cloud_provider`（或 3b `cmd_set_cloud_api_key` 内触发——**接点见下**）: set/清 key 后重建 provider（本地 Ollama 主+cloud fallback 结构不变;Err 原文） | 0.5 |

## Bravo 接点（随段——Leo 落即接）
- `CloudKeyStatus` 加 `active: bool`（provider 已建=门 true——段③落后我改 status 命令读 `booted.core.ai` cloud 分支或新 exposed `cloud_active()`——**请 Leo 落 `BootedApp::cloud_active(&self) -> bool`**（接点④））
- 面板文案三态: 未设/已设未激活/已激活+保存消息「已保存,即时生效」（热替换形）
- vitest 契约: 文案三态+`active` 字段

## 验收
- 段①②单测+bootstrap 装配断言（设 key→门 true→provider 建）
- 段③: set 后同会话 provider 重建（单测: `cloud_active()` false→set→true）
- CI 全绿;TA 真 key 手测一次云端调用

## 边界（预写死）
key 永不回显/purge 径不变/mobile 零碰（#2 另卡）/三元组测按新语义升级非删除。

## 取件前缀自证
本件 leo-* —— 12-22 bravo-request 前缀错致 Leo 13h 零开工教训在案。
