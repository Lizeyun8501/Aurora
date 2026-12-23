# third_party — local source replacements

当前**无 vendored crate**。

## 退役记录
- **netwatch**（2026-12-24 退役,TA 拍板「退役」）: 0.19.1 vendored 副本（放 pin windows 0.61/wmi 兼容）
  自上游 **0.20.3** 起 patch 未命中（iroh 依赖 req ^0.20——「Patch netwatch v0.19.1 was not used」）;
  实证 `cargo check --target x86_64-pc-windows-msvc -p netwatch` RC=0（wmi 0.18.4+windows 0.62.2
  当前工具链编过——原病 check 面未复现）。Windows 编译面 CI 兜底: `windows-check` job。
  回执: issues/wf/bravo-note-V30-netwatch观察项实证与Windows编译面.md（660b3fc）
