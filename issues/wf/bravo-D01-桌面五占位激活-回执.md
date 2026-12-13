# D-01 桌面系统能力五占位激活回执 · Bravo（任务书 dispatch-D01-桌面五占位激活-Bravo.md）

## 前置对账
V26 41 卡 Bravo 线全清（30c5b0f——CI 14/14）;V27 卡池 drafted（3396bbe）。
**推进序披露**: 卡池序 S-01→D-01——两卡同批派单（ls -t D-01 最新）且域
独立（D-01 独占 apps/desktop/src-tauri;S-01 在 crates/ 层零重叠可并行）——
先做 D-01 不阻塞 S-01,如实注明。

## 三段 commit 锚
- **5bead6d** 段①: 快捷键+剪贴板真接（零新键位/最小授权）
- **05d3a0b** 段②: 通知+菜单真接（menu_spec 纯函数+事件桥幂等）
- **1b3bd92** 段③: 托盘真接（空 icon=bundle default+语义项壳层直处理）

## 六方法激活矩阵（TODO 全消——rg 核验 0）
| 方法 | 实现 | 消费方（拒绝死代码） | 失败语义 |
|---|---|---|---|
| register_shortcut | global-shortcut on_shortcut 直收 &str | DK-3.3 quick-capture（Alt+Shift+N 既有键位——注册径归一走 trait） | error! 显式（解析/键占/环境同 Err 面） |
| clipboard_read/write | clipboard-manager ClipboardExt | 前端 tauriPlatform writeClipboard/readClipboard 桥 plugin:clipboard\|* fallback 路径（装配即通） | 显式 Err |
| notify | notification NotificationExt | cmd_backup_now 成功→备份完成通知（低频不打扰——手动备份成功才通知,失败走 Err 不通知） | error! 显式 |
| set_menu | parse_menu_spec 纯函数→tauri::menu（Aurora 子菜单常驻——macOS 骨架差异处理） | 启动挂 DEFAULT_MENU_SPEC（quick-capture=DK-3.3 前端已监听/open-search=palette 同语义——不新造命名） | 五点 error! 不吞 |
| set_tray | TrayIconBuilder+manage 保活 | 启动挂（显示/退出两项起步,CmdOrCtrl+Q accelerator 保留） | error! 显式（Linux 守护进程缺失=build Err） |

## 技术定案（如实）
- **Mutex 包装**: trait 形冻结 Box<dyn Fn()+Send>（无 Sync）——handler 需 Send+Sync+'static——Mutex<T: Send> 即 Send+Sync（trait 形零改）
- **capabilities/default.json 新建**: 仅 clipboard 两权限行（core 不顺手放宽;自有 command 不受 capabilities 管——现状已证）
- **Cargo features**: tray-icon+image-png（default-features=false 面上只开两 feature——最小必要）
- **TrayIcon 保活**: drop=托盘消失——manage 入 state 跟应用生命周期;重复 set_tray=manage 替换回收幂等
- **on_menu_event 双桥**: 菜单=通用 emit 桥（item id→同名前端事件）;托盘=语义项壳层直处理（显窗/退出）+其余落通用桥

## 平台矩阵（CI 无法运行时验证——如实披露,不伪造结论）
| 面 | Win | macOS | Linux |
|---|---|---|---|
| 托盘 | 系统托盘 ✓（TA 冒烟） | NSStatusItem ✓（TrayIconBuilder 内处理 activate——TA 冒烟） | 依赖托盘守护进程（缺失=build Err error! 显式——实现照落） |
| 菜单 | 顶栏 ✓ | app submenu 骨架（Aurora 常驻 About/Quit——TA 冒烟） | 顶栏 ✓（GTK app menu——TA 冒烟） |
| 快捷键 | ✓ | ✓（需辅助功能权限——TA 冒烟确认） | ✓（WM 键位冲突=注册 Err error!） |
| 通知 | ✓ | ✓（需授权首弹——TA 冒烟） | ✓（portal 守护进程） |
| 剪贴板 | ✓ | ✓ | ✓ |

### TA 本机冒烟清单
1. 启动: 托盘图标现（Win/macOS/Linux 状态区）——点显菜单（显示窗口/退出）
2. Alt+Shift+N: 全局触发 quick-capture（palette 内快速捕获弹）——窗前/窗后各一
3. 备份: 设置→立即备份→原生通知「备份完成」现
4. 菜单: 顶栏 Aurora 子菜单（关于/退出）+快速捕获项点击=同 2 效果
5. 退出项: 托盘 CmdOrCtrl+Q/菜单退出——应用退净（无残留进程）

## 测面（CI 终证——本机 test profile 全链 >30G 磁盘实证不可行）
- parse_menu_spec 7 分支+validate_tray_items 5 分支（含分派常量对齐断言）
- 本机四门: desktop check RC=0 ×3 段 / DESK_CLIPPY RC=0 ×3 段 / fmt clean
  / vite build 0 红（段①）;cargo test --lib 转 CI desktop-check 兜底

## DoD 逐项
- [x] 六方法 TODO 全消（rg 0）;失败显式 error!/Err 不吞
- [x] 每能力≥1 真实消费方（五方法全有——矩阵表）
- [x] capabilities 权限行最小（clipboard 两行;不顺手放宽）
- [x] 纯函数测落（12 分支——CI 终证）;build/check/clippy 绿
- [x] 平台矩阵+TA 冒烟清单入回执（如实——不伪造运行时结论）

## 停手边界
- 权限面只加必需行 ✓（零 core 放宽）;不新造键位/通知策略 ✓（接既有面）
- S-01/S-02 crates 层零碰 ✓（并行安全边界）

## 下一步
S-01 KV seal 债×7 清偿（dispatch 已到——推进序首卡）——回复「继续」接卡。
