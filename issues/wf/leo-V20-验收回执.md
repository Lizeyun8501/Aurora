# V20 验收回执 · Leo（对账 Bravo 四帧 82ed7f0→9d6cb30）

## 对账结论: **通过（含两笔验收轮 Leo 直修——破纪律修复+拍板执行）**

## 本地全链复验（2026-12-03 验收轮实测）

门禁 0 违规（全量阻断）· 对比度 PASS（21/21——1 对随拍板改名对齐）· vitest **148/148**（144 基线+4 新迁移用例）· tsc 三面 0 红（shared/mobile/desktop）· 双 build 绿（mobile 36s/desktop 39s）· E2E c13 **8/8**+f03 **14/14** · CI 13/14 采信回执口径（dk02_s2 基线红既存——F-03 帧同形+A-11 案录）

## 验收轮发现+Leo 直修两笔

### ① 破纪律发现: CSS_VAR 映射桥右列被批替波及（回执漏检面）

- **实锤**: themeVm CSS_VAR 右列 `primary:'--primary'` 被词边界批替波及成 `accentPrimary:'--accentPrimary'`（--text-primary→--text-accentPrimary 同款）——**写面与消费面分裂**（boot.tsx 注入+shared 组件消费 var(--primary) 系旧 kebab 名）→ 主题 VM 覆盖全失效
- **回执漏检根因**: 「三不动核验 mobile.css diff 空」只验了变量定义面文件——CSS_VAR 映射桥右列也是变量名面（任务书「C-09 映射表是桥,左列新名**右列旧 CSS 变量名**」明示）
- **修复**: 右列 9 键回滚旧 kebab 名（--primary/--primary-bright/--text-primary/--text-secondary/--text-disabled/--success/--warning/--danger/--focus）;bg 三键右列未波及零动
- **探针**: 新增 applyTheme 写面用例（断言 getPropertyValue('--primary')）——此分裂的专项回归防线
- **Bravo 反馈**: 批替脚本须**排除字符串字面量列**（词边界替换含引号内串值）——已入案录,后续机械改名卡须字符串面白名单

### ② 拍板执行: 6 键归域裁决+12 键 LEGACY 迁移层

- **6 键拍板**（ADR §3.1.2 已落）: 4 键改名（softDangerBg/softDangerBorder/fgNeutralBorder/fgNeutralMeta——9 处/4 文件）+badge 三键 component 域合规定案零改动
- **LEGACY_KEY_MAP 迁移层**（themeVm——9 旧键→新键无感迁移,消除「存量主题 JSON 改名后静默失效/显式拒」坑）: 三入口全挂（validateTheme 校验面+applyTheme 写面 merge 前+importThemeJSON 过滤前——导入端「静默丢」坑根治）;显式新键优先,旧键仅补位;纯函数入参不变
- **单测 +4**（a11ThemeVm.test.ts 新 describe 组: 归一纯函数/校验面无感迁移/写面达标变量名/导入面不丢）

## 总账

- 103 键终态: 改名 **18**（Bravo 14+Leo 拍板 4）+合规零改动 **85**（83+badge 定案 3）+b03 对拍常量 103 不动 ✓
- 三不动终验: CSS 变量名三面统一旧 kebab（定义面/映射桥右列/boot 注入面同源）· Rust 侧零动 · hex 值零变更（tokens.ts diff 全键名行）
- V20 全卡收口: 语义化命名基线达成（bg/fg/accent/semantic/soft/component 六域+合规组件前缀族）

## commit 锚

- 本验收轮单锚: `feat(V20): 验收轮拍板执行+破纪律修复`（tokens 4 键+映射桥回滚+LEGACY 迁移层+ADR 拍板段+回执本文件）
