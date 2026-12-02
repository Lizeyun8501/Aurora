# V20 主题卡 · tokens 103 键全量语义化重命名 · Bravo 独立任务书

> 派单: Leo · 2026-12-02 · 卡: V19→V20 主题卡（tokens 全量改名——池内 P1 级债卡）
> 依据锚点: `V20-THEME-PLAN.md`（工作区根落盘——污染轮止损锚,零信息损失恢复源）
> 分工: 当前 Alpha 线无在途卡,tokens 域临时开放本卡——**本卡执行期间 Alpha 不得并行开 tokens 相关卡**（派单领地保护）。

## 现状（已核事实——不要重核）

- **真源单点**: `apps/desktop/src/design/tokens.ts` color 块 **103 键**（Rust 侧 b03 对拍常量 `V261_REGISTERED_TOTAL=103` 同源锁定）
- **值域构成**: 基线 12 + 软底 10 + hl 高亮 12 + ex 导出 8 + md 亮面 7 + ni 图标 12 + 扩展域 42
- **消费面**: TS 全仓 `tokens.color.<key>` 直引（apps/desktop + shared 经 `@aurora/design-tokens` 三链 alias,约 300+ 引用点）+ mobile.css `:root` CSS 变量（C-09 单源注入链——映射表在 ADR-006 §3.1）
- **四护栏就位**（改名安全网）:
  - `scripts/check-hardcoded-colors.mjs` 全量阻断（阈值 0——改名漏网即 CI 红）
  - `scripts/check-contrast.mjs` 21 对（键名改后配对表同步）
  - b03 单测（总量 103 + 基线 12 键白名单——白名单键名须双改）
  - ADR-006 §3.1.1 登记表（改名须全表同步）

## 任务边界（本卡只做这些）

1. **命名规范落 ADR**（第一步,产物=映射表）:
   - 语义域分层命名,规则: 按键现语义归域（背景 bg /前景 fg /强调 accent /语义 semantic /软底 soft /高亮 hl /导出 ex /亮面 md /图标 ni /领域 domain）,新名=域前缀+语义 camelCase（如 `bgBase`/`bgSurface`/`fgPrimary`/`accentPrimary`）
   - 全 103 键 old→new 映射表落 ADR-006 §3.1.1（新子节「V20 重命名登记」）——逐键机械推导,不确定归域的键在表中标注 `?domain` 待 Leo 验收对拍
2. **机械改名三步**（纯改名,零值变更——hex 值一个都不动）:
   - ① `tokens.ts` 键名（103 键）
   - ② 全仓消费点: `rg "tokens\.color\.<old>"` 逐键批替换（~300+ 点,apps/desktop + shared + apps/mobile 引用面）
   - ③ C-09 映射表同步: tokens 键→CSS 变量映射表**左列**改新键名,**右列 CSS 变量名不变**（见硬纪律第一条）
3. **四护栏同步**: b03 白名单 12 基线键新名 + 总量断言 103 不变 + `check-contrast.mjs` 21 对键名对齐 + ADR-006 登记表全表刷新
4. **验证链**: `tsc --noEmit` 双端（desktop+mobile）+ 构建×2 + vitest 144 基线不破 + 门禁（hardcoded-colors 零违规）+ 对比度 21/21 + E2E（c13+f03）
5. **分段 commit**: 基线域（12 键）先锚,扩展域（91 键）后锚——回滚粒度保护

## 硬纪律

- **三不动（风险隔离——违者即破卡）**:
  - **CSS 变量名不动**: mobile.css `:root` 的 `--bg-*` kebab 面零改动——本卡风险限定 TS 面（camelCase 键名）;C-09 映射表是桥,左列新名右列旧 CSS 变量名
  - **Rust 侧不动**: DesignTokens 投影（ADR §3.2）字段名独立,`V261_REGISTERED_TOTAL=103` 常量不动（总量不变）
  - **颜色值不动**: 103 键 hex 值零变更——本卡是纯改名手术,非调色卡
- 改名前先 `git status` 确认工作区干净（当前 package-lock.json 漂移已知,不纳入本卡锚）
- 逐键替换后必跑 `node scripts/check-hardcoded-colors.mjs`（漏网键即红——最灵敏探针）
- commit 规范: `feat(V20): …` / `refactor(V20): …`;两段锚各自过验证链再推
- E2E 若有键名字面量断言（c13/f03 mock 面）同步更新

## DoD（验收——Leo 整合面）

- [ ] ADR-006 §3.1.1 V20 映射表全 103 键（`?domain` 标注≤10）
- [ ] tokens.ts 103 键新名+hex 值零变更（`git diff` 检视面=纯键名行）
- [ ] 全仓 0 处旧键名残留（rg 抽查+门禁双证）
- [ ] CSS 变量名零改动（mobile.css `:root` 段 diff 为空）
- [ ] 四护栏同步全绿: b03 白名单新名+总量 103+对比度 21/21+登记表刷新
- [ ] tsc 双端 0 红 + vitest 144 + E2E c13/f03 全绿
- [ ] 两段 commit 锚+push

## 回执

交付后在 `issues/wf/` 建 `bravo-V20-回执.md`: 两 commit 锚+DoD 勾选+逐键映射表落 ADR 行号+不确定键清单（如有）。
