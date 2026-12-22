# V30-#1「AI 链路激活」方案书（Bravo 侦察 · 2026-12-23 · 硬依赖 V29-#1 ✓ 已落）

## 现状（侦察实读——V29-#1 落后）
- 门: `cloud_configured()`（system_settings.rs L709）= **三元组 AND**（base_url ∧ key ∧ model）
  ——key 已 secret 化（段二 KV 视图+provider 构造读真实 key）;**base_url/model 无持久源**
  （`SystemSettings::save_to` 常规键——SettingsStore 全仓无生产级持久（段二仅 secret
  两键 KV 视图））→ 门恒 false → **云 provider 永不建**（bootstrap L639 分支死）
- 运行时: provider 在 bootstrap 构造一次（`AppCore.ai` Arc 单例——L35）;3b set/清 key
  后**不热替换**（Leo 披露）——面板保存后 AI 面仍按旧 provider 跑（重启才生效）
- UI: 3a 面板保存消息「已保存」无生效时机提示

## 三段（领地预估）
| 段 | 内容 | 领地 | 预估 |
|---|---|---|---|
| ①端点持久 | base_url/model 入持久视图（复用段二 KV 视图径——非 secret 键 `settings:ai.cloud_base_url`/`.cloud_model`;hydrate/persist 泛化（两键→四键或通用 AI 设置视图）） | Alpha/Leo（bootstrap+core） | 0.4 |
| ②门语义 | `cloud_configured()` = **key ∧ (base_url ∨ 默认端点)**——即 key Some 即开（base_url/model 缺省走 provider 默认: OpenAI 兼容 `https://api.openai.com/v1`/`gpt-4o-mini`——bootstrap 已有 unwrap_or 默认链 ✓）;三元组退两元/一元 | Alpha（core）——**语义变更类: TA 拍板** | 0.2 |
| ③运行时热替换 | `AppCore.ai: Arc<RwLock/ArcSwap<dyn AIProvider>>`——set/清 key 命令后重建 cloud 分支 provider（本地 Ollama 主+cloud fallback 结构不变）;或保守形「重启生效」文案 | Alpha（core）+Bravo（文案/命令触发） | 0.5（热）/0.05（重启文案） |

## Bravo 面（随段落）
- 面板生效时机文案（热替换→「已保存,即时生效」;重启形→「已保存,重启后生效」）
- AI 聊天/liquify 面板: 云端路由态提示（可选——provider 内部 fallback 透明）
- vitest 契约: 文案三态+invoke 调用计数

## 边界（预写死）
- key 永不回显（3b 契约不变）;purge 径不变;mobile 零碰（mobile AI key 入口=V30 #2 另卡）
- 门语义变更=隐私/架构类——**段②须 TA 拍板**（不自选;推荐一元形: key 即开——
  base_url/model 默认值合理且用户可改）

## 验收
- 段①②: 设 key→重启→provider 建（`cloud_configured()` true 单测+bootstrap 装配断言）
- 段③热形: set 后同会话 `cmd_ai_commit_liquify` 走云端（provider 重建单测+集成）
- CI 全绿+三平台手测（AI 面真调云端一次——需 TA 真 key）

## 链序
V29-#1 CI 终证+TA 真机手测→CLOSED→V30 #1 三段→V30 #2 mobile AI key 入口。
