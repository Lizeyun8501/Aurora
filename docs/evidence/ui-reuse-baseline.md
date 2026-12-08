# U-10 组件复用率基线 · Leo 直执行（2026-12-08）

**卡**: U-10 复用率度量（41 卡 L69;P2/2 人日;依赖 U-01 ✅）——度量先行,
**不设门禁阈值**（阈值化另卡）。脚本: `scripts/measure-ui-reuse.mjs`
（纯静态扫描零依赖;`npm run ui:reuse`）;机器可读: `ui-reuse-baseline.json` 同档。

## 基线数字（2026-12-08 快照）

| 域 | 文件数 | shared 用点 | local 用点 | 复用率 |
|---|---|---|---|---|
| desktop | 48 | 25 | 47 | **0.347** |
| mobile | 32 | 35 | 37 | **0.486** |
| **合计** | 80 | 60 | 84 | **0.417** |

- 共享导出组件面: **40**（shared/ui-components）
- **重复实现嫌疑: 0**（className 签名 Jaccard≥0.6 启发式;签名 <4 类不判——
  保守口径,零嫌疑=启发式下无显著重复,非绝对无重复）

## 解读（如实,不粉饰）

- **复用率 0.417**: 桌面 0.347 低于移动 0.486——桌面壳层组件
  （ShellSidebar/DesktopShell 族）+重交互特化视图（Kanban/Canvas/Calendar）
  属应用域合理自建;移动面更多走 shared primitives。
- 该数字为**结构现状快照**——低不必然为债（特化视图本不应入 shared）,
  高不必然为优。后续卡（如 U-09 四态变体矩阵接入）会自然抬升 shared 用点;
  本基线的价值=**变化可测**。

## 方法与口径

- 组件用点= JSX `<Ident` 出现处;Ident 分类: shared（import 自 @aurora/*
  共享包或共享导出面 40 组件）vs local（应用域文件定义并集）。
- 非组件大写标签（DOM/三方库组件）不计入分母——保守。
- 嫌疑比对: 应用域组件 className 签名 vs 共享文件签名 Jaccard≥0.6 双向;
  命中列对——人工复核裁决口径,非自动门禁。

## 复跑

`npm run ui:reuse`（或 `node scripts/measure-ui-reuse.mjs --json <path>`）
——每次接入新共享组件/新增特化视图后复跑对照本档。
