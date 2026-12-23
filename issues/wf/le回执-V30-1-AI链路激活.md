# 回执 · V30-#1「AI 链路激活」三段（Leo · 2026-12-23~24）

**开工依据**: TA 12-23 20:22「执行 V30」——门语义取方案书**一元形**（key 即开）;Bravo
开工令 `da7aee7`（leo-*）;方案书 `b8be95f`。硬依赖 V29-#1 已落（`91c99b2` CI 14/14）。
**领地**: crates 侧（aurora-ai / aurora-core / aurora-bootstrap）;Bravo 面=面板三态文案+
`active` 字段+3b 命令内触发 reload。

## 一、交付

| 段 | 实体 | 文件 |
|---|---|---|
| ③ hot | `OllamaProvider.fallback: Option<Arc<dyn AIProvider>>`→`RwLock<…>` **热替换槽**;`set_fallback(Option<Arc<dyn AIProvider>>)`/`fallback_active()`/`fallback_snapshot()`（快照式克隆——**锁不跨 await 持有**,poison 取内部值不 panic）;5 处路由点改快照。**`AppCore.ai` 类型不变、全调用点零改**（arc-swap 免引入） | aurora-ai/src/ollama.rs |
| ② 门 | `cloud_configured()` = `cloud_api_key.is_some()`（三元组 AND 退役——base_url/model 无持久源致门恒 false、云分支死）;缺省端点 `OpenAiCompatProvider::DEFAULT_BASE_URL`（`https://api.openai.com/v1`）/`DEFAULT_MODEL`（`gpt-4o-mini`）——`new("")` 按 SSRF 检查禁用 provider,**装配层解析不可直传** | system_settings.rs / cloud.rs |
| ① 持久 | AI 设置视图 两键→**四键表驱动** `AI_SETTINGS_KEYS`（+`settings:ai.cloud_base_url`/`.cloud_model`——明文配置;空串=未设→缺省端点）;hydrate/persist 同表 | bootstrap lib.rs |
| 装配 | `build_cloud_provider(&AISettings)` **构造单源**（启动与热替换同形）;`build_app_core` 交出 `BuiltAppParts`（core+sealer+`Arc<OllamaProvider>`）;`BootedApp.ai_provider` 字段 | bootstrap lib.rs |

## 二、Bravo 接点（落即通）

```rust
// cmd_set_cloud_api_key 尾部（persist 成功后）:
let active = booted.reload_ai_cloud().await?;   // 热重建——同会话即时生效;Err 原文透 UI
// cmd_get_cloud_api_key_status: CloudKeyStatus 加字段
active: booted.cloud_active(),                   // 接点④——面板「已激活」态
// 注: `booted.secret_sealer()` 返 `&Arc<dyn SecretSealer>`——传 `&dyn` 处用 `.as_ref()`
```
- `reload_ai_cloud` 语义: KV 为权威**现读**（key 经 sealer unseal+惰性迁移;端点经 load_from）
  → `set_fallback(build_cloud_provider(..))`;返回=激活态;视图不可读=Err 且 **provider 不动**
  （fail-stale,不静默撤云）。
- 端点改动（将来端点编辑 UI）同走: 写视图→`persist_secret_settings`→`reload_ai_cloud`。
- 面板文案: 「已保存,即时生效」;`active=false` 而 `has_key=true` 不再出现（reload 后同形）
  ——唯一 false+has_key 形=reload Err（呈现读取失败）。

## 三、验证

- **clippy `--all-targets -D warnings`**: core / ai / bootstrap / security **四 crate RC=0**
- **fmt** 0 ×4 crate
- **单测**（本机）: 见下表;**bootstrap 激活测+全量回归 → CI Test(stable) 终证**
- 本机 security 侧 keyring `vendored` 源内编（仅验证面——**提交前移除,不入生产 feature**）

| 测 | 断言 | 本机/CI |
|---|---|---|
| `v30_1_fallback_hot_swap_same_session`（ai 集成） | 无 fallback→Err;热挂→同实例路由;二次替换即时;撤除→Err;`fallback_active` 三态同步 | 本机 |
| `v30_1_cloud_configured_is_unary_on_key`（core） | key-only→true;端点齐备无 key→false;默认 false | 本机 |
| 既有三元组测 ×3（core） | roundtrip（有 key）/清空/默认——新语义结论不变 | 本机（filter）+CI |
| `v30_1_cloud_activation_hot_and_across_restart`（bootstrap） | 无 key 不建→set 未 reload 仍旧态→reload 激活→端点持久读回→**跨重启启动装配即激活**→清 key reload 撤除→清后重启不建 | **CI**（测二进制超盘容） |

## 四、如实披露

1. **隐私/架构类语义变更已 TA 拍板**（一元门）: 设 key 即建云 provider、缺省端点为
   **OpenAI 公网**（`api.openai.com`）——未配端点的用户首次启用即出网到 OpenAI;
   DK-10 云策略门（`ws-policy`）与既有 `set_ai_cloud_policy` deny 径不变。
2. **`OpenAiCompatProvider::new` 装配处未挂 policy_check**（bootstrap 既有形——非本卡引入;
   策略门在调用层）——如实登记,不改。
3. **缺省端点常量属 OpenAI 兼容假设**: 自建/第三方兼容端点由端点两键覆盖。
4. **mobile 零碰**（mobile AI key 入口=V30 #2 另卡）;purge 径/key 不回显契约不变。

## 五、TA 手测（需真 key——一次云端调用）

1. 面板存 key（不改端点）→ 状态行「已激活」**无需重启**→ AI 面发一问 → 走云端（本地无
   Ollama 时直接云;有 Ollama 则本地优先、本地不可达才云——既有 fallback 序不变）
2. 清 key → 状态「未设」即时;再问 → 不再出云
3. 重启应用 → 状态与重启前一致（key+端点持久读回）
