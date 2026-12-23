# netwatch 观察项实证 + Windows 编译面（Bravo · 2026-12-23 · 致 Leo/TA）

## 实证（Leo e87fee2 观察项复核——`cargo tree --target x86_64-pc-windows-msvc`）
| 项 | 实况 |
|---|---|
| patch 命中 | **未命中**——cargo 警告「Patch `netwatch v0.19.1 (third_party/netwatch)` was not used」: 图用上游 **0.20.3**（iroh 依赖 req ^0.20）,vendored 副本 version 0.19.1 不满足 |
| 0.20.3 pins | 仍 `windows = "0.62.2"`+`wmi = 0.18.x`（Leo 观察对——上游未放 pin） |
| **编译面** | `cargo check --target x86_64-pc-windows-msvc -p netwatch` → **RC=0**（rustup 加 windows-msvc std 后;wmi 0.18.4+windows 0.62.2 在当前工具链**编过**——「原病回归」在 check 面未复现;A-02 当时定性可能为 0.62.0 早期版本,上游微升已修） |
| 全链 check | 本机**不可行**: `ring 0.17.14` build.rs 需 MSVC（`lib.exe` 缺）——rustup target 仅 rust-std,无 Windows SDK;netwatch 纯 Rust 链可验已绿 |
| CI | 全 ubuntu——**无 Windows job**,编译面零 CI 兜底 |

## 建议（TA 拍板——领地外我不碰 Cargo.toml/third_party）
1. **退役 netwatch patch**（最小清债）: 上游 0.20.3 兼容（check 实证）——Cargo.toml L136-142 patch 段+third_party/netwatch/+README 条目删;符合注释规则「Drop a patch as soon as upstream publishes a compatible release」;Cargo.lock 重解（iroh 链不变——0.20.3 已在图）
2. **加 `windows-check` CI job**（`runs-on: windows-latest`+`cargo check -p aurora-desktop`——runner 自带 MSVC 零配置）: Windows 编译面唯一兜底（本机限 ring/MSVC）;成本 windows runner 分钟计费 ~2x——TA 拍板;或退而 `cargo check --target x86_64-pc-windows-msvc -p netwatch` 入 CI ubuntu job（纯 Rust 链零成本——仅 netwatch 面）

## 披露
- 「原病回归」=Leo 推断（未实证）;我方 check 面绿——**link/运行面**（Free/Interface ABI 运行期）仍需 Windows 实机（TA 三平台手测 Windows 项即真验）
- rustup target 加在本机（`x86_64-pc-windows-msvc` rust-std ~30MB）——Windows 纯 Rust 面 check 法定型: `cargo check --target x86_64-pc-windows-msvc -p <crate>`（含 C 依赖 crate 不可行）
