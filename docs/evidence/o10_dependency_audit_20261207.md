# O-10 依赖与平台版本审计报告 · Leo 直执行（2026-12-07）

**卡**: O-10 依赖与平台版本（41 卡 L62;批次三 P2/4 人日;域 package.json/Tauri）
**执行**: ①tauri-plugin-opener 迁移（代码交付,CI 终证）②netwatch/iroh 审计决策
③Capacitor 升级决策——审计+决策+一处安全迁移的卡型兑现。

## ① tauri-plugin-shell → tauri-plugin-opener（已完成）

- **动因**: shell.open 已 deprecated（attachment_commands.rs 原地注记在案——
  「v2 登记 ledger」即本卡）;官方 v2 迁移径=tauri-plugin-opener。
- **迁移面**（最小 diff 三处）: Cargo.toml 依赖换（tauri-plugin-opener "2"→锁 2.5.5）;
  lib.rs 插件注册换（`.plugin(tauri_plugin_opener::init())`）;attachment_commands.rs
  调用换（`app.opener().open_path(&path_str, None::<&str>)`——与官方文档示例
  逐字同形;open 用点全库唯一,无 capability 配套面负担——Rust 侧调用不经
  前端权限面）。
- **顺带净面**: `#[allow(deprecated)]` 与 shell 返 () 的 clippy::let_unit_value
  注记随之消亡（opener 返 Result）。
- **验证**: 本机解析+拉取+锁落（2.5.5 registry rsproxy）;gdk-sys=本地既存墙
  （无 GTK 头,案录口径「desktop crate 不本地编译」）——**CI desktop-check
  为编译终证面**（含全依赖编译+六件内联测）。
- **shell 依赖全移除**（open 为唯一用点;插件 init 同步换名）。

## ② netwatch / iroh 审计（决策: 维持 vendoring,挂条件）

- **现状**: netwatch 0.19.1 vendored（third_party/netwatch;[patch.crates-io] 重定向）
  ——根因=上游 0.19.1 hard-pin `windows 0.62.2`+`wmi 0.18` 与 wmi 0.18.4 编译
  冲突;本地拷贝仅放松两版本 pin（最小分歧纪律,third_party/README 在案）。
- **上游动态**: netwatch 已出 **0.20.1**;iroh 已到 **1.6.0**（本仓 iroh 1.0.3）。
- **决策**: **维持 vendoring**。解 vendoring 需 iroh 升级带动 netwatch 主次版换
  （0.19→0.20 非 semver 兼容,patch 面不覆盖;iroh 1.0.3→1.6.0 为六个 minor
  的 p2p 传输行为面变更）——aurora-sync iroh-transport feature 是 DK-44 drain
  消费面,盲目升级无真机/多节点验证通道。**升级 iroh 应立独立卡**（含
  transport 行为回归面）;vendored patch 的 drop-condition 注记已在 Cargo.toml
  原位（「remove when upstream ships a fix」——条件升级为「iroh 升级卡」）。

## ③ Capacitor 升级决策（决策: 延后大版本,不盲跳）

- **现状**: @capacitor core/cli ^6.0.0 + @capacitor-community/biometric-auth ^6.0.0
  （移动壳 Capacitor 6 系）。
- **上游动态**: npm 实测（2026-12-07）@capacitor/core 最新 **9.1.0**——距当前
  **三个大版本**（6→7→8→9;卡面「Capacitor v8」为立项时点口径,现又进一级）。
- **决策**: **延后大版本升级**。理由: ①无 Android SDK/真机验证通道（本环境
  javac 桩仅覆盖 Java 层,Capacitor 壳 gradle 构建与插件兼容链不在验证面）;
  ②biometric-auth 插件版本与 Capacitor 大版本强耦合（v6 壳=v6 插件;逐大版本
  配套矩阵需逐级验证）;③三连跳的破坏性变更面（Android compileSdk/WebView
  通道/权限模型）无真机回归=盲跳。
- **升级路径预留**（未来独立卡执行）: 6→8 先跳（社区迁移指南成熟,biometric-auth
  v8 配套存在性 npm 可验）→ 8→9 视 9.1.0 稳定度;每跳配 gradle 构建+真机
  附件/生物识别/WebView 三面回归（移动端验收依赖 TA 真机——11-01 口径）。
- **本卡内不做任何 Capacitor 版本变更**（含 6.x 内 minor——壳构建不在本环境
  验证面,保守决策:零盲改）。

## 验证矩阵

- opener 迁移: 本机锁解析+拉取+API 签名逐字核验（registry 源码对照）;
  CI desktop-check=编译+测试终证（本帧）;
- 审计数字: npm view/index.crates.io 双通道实测（2026-12-07 时点快照入本档）;
- 决策一致性: ②③均为「无验证通道不盲动」口径——与案录「竞品实测带宽墙/
  附件预览真机验收」挂起面同族（升级动作待独立卡+验证通道齐备）。
