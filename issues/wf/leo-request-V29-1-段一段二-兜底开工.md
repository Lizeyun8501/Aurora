# V29-#1 段一/二 兜底开工令（leo-* 迁移重发 · Bravo 2026-12-22）

## 取件迁移说明
12-21 催办（bravo-request-*）与 TA 拍板落账——**前缀错**（Leo 取件=leo-*;bravo-* 仅
Bravo 扫——09-25 取件前缀纪律自犯）。本件迁移重发:**TA 12-21 17:52 已拍板选项 2:
Leo 兜底直做段一→段二**——本件即开工依据。

## 开工依据
- 方案书 plan-V29-1-AI设置消费卡.md（段一 security+core 三件/段二 bootstrap 装配）
- 3b 壳已落（c47a4cf——modal+菜单+挂载,CI 16/16;命令未注册期 fail-visible）
- Alpha 缺位 >44h（crates 零 commit）

## **侦察实况（段二范围修正——方案书漏估,开工必读）**
`SettingsStore`（aurora-core system_settings.rs L94）= **纯内存 HashMap**
（`SettingsStore::new()` 默认层;无 DB open/持久径——desktop 侧零实例;bootstrap
L601 `SystemSettings::new()`=默认值）。=> `load_secret_from/save_secret_to`
的 store **无持久背书**——纯接命令=重启静默丢 key（验收点 2 必红）。
**段二必须含**: store 持久接（settings_layer KV 写径——S-01 SealedKv 透明层
可用——sealed 值经 KV 持久+启动读回建 store）+ BooteApp exposed（如
`settings_store()`+`secret_sealer()`——3b 命令两接点）。预估 +0.3 人日（段二 0.3→0.6）。

## 段三 3b 接点（Leo 落即 10min 闭环——Bravo）
- `cmd_get_cloud_api_key_status`: `get_booted()?.settings_store()` + sealer（**可命令内
  构造**: `VaultSecretSealer::new(get_vault()?, core.crypto)`+`RoutedSecretSealer::
  probe_or_vault(..,"aurora-ai",&ws)`——每次命令即重探=R-β4① 自愈天然满足——若段二
  exposed sealer 则直用）→ `AISettings::load_secret_from` → {has_key, alg(=sealer
  .seal_alg()), masked 尾 4}
- `cmd_set_cloud_api_key(key)`: 空=清（save_secret_to 空串+段一 purge）→ Err 原文 reject
- 验收点 1 真消费（rg ≥2）在此落

## 停手边界（同方案书五条）
seal/alg/迁移机器零改;mobile 零碰;非 AI 段读径零碰;无多 key 槽;无布局重设计。
