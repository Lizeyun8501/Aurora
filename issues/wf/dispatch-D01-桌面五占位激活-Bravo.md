# 派单任务书 · D-01——桌面系统能力五占位激活（Bravo）

**派单**: Leo · 2026-12-12 · **卡号**: D-01（V27 卡池 D 系;P1/5 人日）
**域**: apps/desktop/src-tauri（lib.rs DesktopPlatform trait 六方法+装配+
tauri.conf.json 权限面）——**独占域**（S-01 在 crates/ 层,零重叠可并行）。

---

## 现状（lib.rs:2412-2480 勘察定案）

`DesktopPlatform` trait 六方法全为日志占位;**调用方为零**（纯能力 seam——
本卡激活实现+每能力至少接一个真实消费方,拒绝死代码激活）:

| 方法 | 现状 | 接入路径 | 前置 |
|---|---|---|---|
| register_shortcut | info! 占位 | **tauri-plugin-global-shortcut（已在 Cargo.toml L41——只差接线）** | capabilities 权限 |
| clipboard_read/write | Ok(空)/info! | tauri-plugin-clipboard-manager（加依赖） | capabilities 权限 |
| notify | info! | tauri-plugin-notification（加依赖） | capabilities 权限 |
| set_menu | info! | tauri::menu::Menu（menu_spec JSON→真实菜单） | 无 |
| set_tray | info! | tauri::tray::TrayIconBuilder | **icons/icon.png 已在**（TODO 所称资源就绪已满足） |

## 三段切法（依赖升序: 已有依赖先接,新依赖分批）

### 段① 快捷键+剪贴板（零新依赖优势段——先合）
- register_shortcut → global-shortcut 插件真接（accelerator 解析失败
  显式 Err 日志;callback 跨线程 F: Send 语义保持 trait 形不变）
- clipboard 两法 → clipboard-manager（加依赖+capabilities 权限行）
- **消费方接线（每能力≥1 真实用点,拒绝死代码）**: 剪贴板写=编辑器
  复制位或分享链接复制;快捷键=既有 shortcut 域（settings:shortcuts
  键位绑定——与 palette/shortcut 命令层对齐,不新造键位表）
- 测: accelerator 合法性纯函数面+clipboard fallback 语义单测

### 段② 通知+菜单
- notify → notification 插件（权限行;通知触发点=同步完成/备份完成
  既有事件位选一,低频不打扰）
- set_menu → menu_spec JSON 解析（解析器纯函数抽测）→tauri::menu
  真菜单（macOS 需AppMenu 骨架差异处理——平台矩阵入回执）
- 测: menu_spec 解析纯函数全分支

### 段③ 托盘（收尾段——平台差异最大放最后）
- set_tray → TrayIconBuilder（icon.png 就绪）+TrayMenuItem vec→托盘菜单
  （显示/退出两项起步;accelerator 字段保留）
- 平台矩阵: Win 托盘/macos 状态栏（NSStatusItem 需 activate 才显示）/
  Linux 依赖托盘守护进程——**矩阵如实入回执,CI 无法运行时验证的面
  标注「TA 本机冒烟」清单**
- 测: menu_items→托盘菜单项映射纯函数

## DoD

- [ ] 六方法 TODO 全消（info! 占位→真实现;失败的显式 Err 不吞）
- [ ] 每能力≥1 真实消费方（或回执说明为何暂无消费方+后续卡位）
- [ ] capabilities 权限行齐;tauri.conf.json 差异最小化
- [ ] 纯函数面测试全绿;cargo build（desktop-check 面）绿;CI 全绿
- [ ] 平台矩阵+TA 本机冒烟清单入回执（如实——CI 跑不了托盘/通知运行时）

## 停手边界

1. **不新造键位表/通知策略**——消费方接既有事件位与 shortcut 域
2. 权限面只加本卡必需行（最小授权;不顺手放宽）
3. 托盘若 Linux 守护进程缺失导致无法验证——实现照落,验证缺口如实
   披露,不伪造运行时结论
4. 菜单 spec 若与既有 events/commands 命名冲突——停手对齐命名再来
5. S-01/S-02 的 crates 层一律不碰（并行安全边界）

## 教训入卡

- vitest 绿≠tsc 绿（本卡 Rust 面: cargo test --lib 全绿再推）
- Write 工具产物 root 属主坑——文档类更新走 Edit 通道
- 长冷编分段给结论;回执照 U-08U13 格式如实披露
