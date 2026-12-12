# 派单任务书 · S-01——KV seal 债 ×7 清偿（Bravo）

**派单**: Leo · 2026-12-12 · **卡号**: S-01（V27 草案 S 系首卡;P1/4 人日）
**域**: crates/aurora-core（七 store 写读路径）+aurora-bootstrap（装配）+
kv_namespace_registry.rs（债字段翻转）——**独占域,无并行卡**（S-02 桌面
content_cipher 是另一域,不可混做）。

---

## 债面（O-02 登记原文——`kv_namespace_registry.rs` L63-81）

七命名空间 `user_content:true + sealed:false + debt:Some(...)`:
**event / cal / task / dbview / bookmark / theme / liq**
（共同点: 全部 `sync:false`——无跨端格式影响,本卡不触同步域一丝）

## 先例与机制（照抄 ai.cloud_api_key 形,DK-37）

- `SecretSealer` trait: `crates/aurora-core/src/l3_domain/system_settings.rs`
  L825-837（`seal(&[u8])->Vec<u8>` / `unseal`）
- vault 实现: `crates/aurora-security/src/secret_sealer.rs`
  （`VaultSecretSealer`——LocalDekVault AES-256-GCM,bootstrap 装配注入）
- **落库规约（照抄 ai: 位）**: 密文 base64+算法标记 `dek-v1`
  （`SEAL_ALG_DEK_V1`）+**legacy 明文读回退迁移**（读到旧明文→解析成功
  →写回 sealed 形,下次读走密文路径——ai: 位 L822-912 同形,含 seal_alg 键）

## 三段切法

### 段① 基建贯通（先合——后两段的地基）
1. 七 store 共用 seal helper（value 级: 序列化字节→seal→base64+alg 标记;
   读: 有标记走 unseal,无标记=legacy 明文→解析+**写回迁移**）
2. bootstrap 装配: SecretSealer 注入七 store 构造链（ai: 位同款注入）
3. **债快照测试改锁**: registry 七行 `sealed:true + debt:None` 翻转+
   债快照测试 7→0（O-02 锁定面正式解除——测试先红后绿为验收信号）

### 段② 逐命名空间切换（两批四+三,每批独立可回滚）
- 批A: event/cal/task（日历域三件——同域同批,日历/任务面板回归一起看）
- 批B: dbview/bookmark/theme/liq（四小件）
- 每 store: write 路径 seal+read 路径 unseal/迁移+legacy 迁移测试
  （旧明文 fixture→读→断言值等+断言已写回 sealed 形）
- **keys 永不 seal**（前缀扫描/列表迭代靠明文键——只 seal value）

### 段③ 双端回归+性能观察
- FFI 面: 移动端经 FFI 读这些 store 的冒烟（日历/任务/书签）
- E2E: 日历面板/任务面板/书签各一冒烟
- **性能如实记录**: 日历列表（cal 多值 unseal）首屏开销数字入回执
  （observation 非 gate——若 >16ms/百条量级异常,停手上报不改实现）

## DoD

- [ ] 七命名空间 `sealed:true + debt:None`,债快照测试锁 0
- [ ] legacy 明文自动迁移（读回退+写回）测试覆盖每 store
- [ ] keys 明文迭代语义不变（列表/扫描测试）
- [ ] FFI+E2E 冒烟绿;CI 全绿（含 iroh-transport 面）
- [ ] 性能数字入回执（如实,不粉饰）

## 停手边界（越界即停）

1. **sync:true 域一丝不碰**（七债全 sync:false——若勘察发现某 store 实际
   参与同步,立即停手上报,该 store 移出本卡）
2. note A 类已有 note_cipher（DK-07 S2）——不触碰
3. `settings/shortcut/palette` 等 `user_content:false` 维持明文（产品配置
   非用户创作——注册表口径不动）
4. ai: 位存储介质迁移是 **S-03 另卡**（系统钥匙串）——本卡不碰
5. 发现 seal 后某 store 无法工作（如查询需要明文值过滤）→停手登记裁决,
   该 store 可降级为「标题字段级 seal」方案另议

## 教训入卡（V26 实战沉淀,违者回执必红）

- **vitest 本地绿≠tsc 绿**——CI tsc 面 intercept,提交前 tsc 全过（本卡
  Rust 面同理: cargo test --lib 全绿再推）
- **机械批替须排除字符串字面量**——registry 七行翻转是结构化字段编辑,
  禁止文本批替
- **长 cargo 冷编期间分段给结论**（可见性红线）
- 回执如实披露（微变/保留/观察项——照 U-08U13/U-09 回执格式）
