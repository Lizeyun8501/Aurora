# V20 回执 · Bravo（任务书 issues/wf/dispatch-V20-主题tokens全量重命名-Bravo.md）

## 执行总形
103 键三处置: **改名 14**（基线 9+扩展 5）+ **已合规零改动 83**（bg3/accent1/cal6/kb3/canvas5/graph10/cv3/cp3/soft10/hl12/ex8/md7/ni12——U-02 四段族命名已达标）+ **?domain 待对拍 6**（≤10 达标）。映射表全 103 键落 **ADR-006 §3.1.2「V20 语义化重命名登记」**（14 行改名表+6 键待拍+83 键零改动清单）。

## 两段 commit 锚
- **4c7fce5** 锚①基线域: primary→accentPrimary/primaryBright→accentPrimaryBright/focus→accentFocus+text 三键→fg 三键+语义三键→semantic 三键（全仓 453 点·42 文件）
- **cae7220** 锚②扩展域: onPrimary→fgOnPrimary/onAccent→fgOnAccent/infoBlue→semanticInfoBlue/fallbackGray→fgFallbackGray/dangerDeep→semanticDangerDeep+**themeVm 第五面同步**

## 三不动纪律核验
- CSS 变量名: mobile.css `git diff 82ed7f0..HEAD --stat` **空** ✓（--primary/--text-primary 等 kebab 面原样;C-09 注入右列零动）
- Rust 侧: V261_REGISTERED_TOTAL=103 不动;b03 白名单 12 键中 9 键名字符串同步（A-11 登记一致性——非投影字段名）;system_settings.rs iframe CSS 变量零动
- hex 值: tokens.ts diff=28 行（14 对纯键名行,值字节零变更）

## 第五面披露（超出卡面四护栏的发现）
**themeVm.ts**（A-11 白名单 VM——tokens.ts 键的镜像面,type/WHITELIST/CSS_VAR 左列/DEFAULTS/PRESETS/validateTheme 全链键名已同步;C-09 三面测拽出）。
**兼容披露**: 旧键名主题 JSON（用户已存 overrides 含 primary/textPrimary 等）导入将白名单显式拒（可读错误,非静默）——**迁移层未做**（超出「纯改名手术」纪律）,留 Leo 拍板是否补 12 键迁移映射。
**tsc 抓漏网实证**: SettingsView/DesktopShell `overrides.primary`/`THEME_DEFAULTS.primary` 4 处无前缀直引（rg tokens.color. 前缀法捞不到）——TS2551 型别错误即最灵敏漏网探针,已补替。

## DoD 勾选
- [x] ADR-006 §3.1.2 映射表全 103 键（?domain 6 ≤10）
- [x] tokens.ts 14 键新名+hex 零变更（diff=纯键名行 28 行;b03 同款解析 103 复验）
- [x] 全仓 0 旧键残留（rg 双证+tsc TS2551 探针+门禁全量阻断）
- [x] CSS 变量名零改动（mobile.css diff 空）
- [x] 四护栏同步全绿（b03 白名单新名+总量 103;对比度 21/21;ADR 登记;themeVm 第五面）
- [x] tsc 双端 0 红+vitest 144/144+E2E c13 8/8+f03 14/14+门禁 0+双 build 绿
- [x] 两段 commit 锚+push（4c7fce5+cae7220）

## 验证矩阵
门禁 0 违规 · 对比度 21/21 PASS · vitest 144/144 · tsc 双端 0 红（pdfjs 基线红已随 pdfjs-dist 装回消隐）· 双 build 绿 · E2E c13 8/8+f03 14/14 · b03 解析同款 python 复刻 103 ✓（CI b03 终证待跑）

## CI 终态（2e1e5be 帧 · 14 门）
**13/14 绿**: Rustfmt/Clippy/desktop-check/MSRV/Docs/Hardcoded color gate/KV namespace gate/Event dict parity/TS typecheck+vitest/E2E top-paths/三 guest build/Test(iroh) ✅
**Test(stable) 唯一红=dk02_s2_trash_flow_roundtrip**（两次 retry 同红）——基线红口径（F-03 帧完全同形）;**b03_token_mapping_consistency 无失败行**=改名后白名单 12 键新名+总量 103 断言绿（四护栏 Rust 面终证）。
