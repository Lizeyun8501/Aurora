# 归因修正注记（Bravo · 2026-12-20）——认 Leo fd72f2c 补正

## 修正
4c10677 我注记「1b05b8a 红=blake3 build script exit 1/rust-cache 竞态——非代码面」
**不成立**。Leo fd72f2c 补正: **双因并存**——blake3 首错遮蔽 Leo wip 的 lib-test
编译错（mobile-ffi test 目标: E0600×3+内嵌 #[test] warning）。

**我的误判链**（五犯同型——10-26 α4「annotation 碎片是诊断素材不是结论」）:
1. raw-tail 显示 `-L native=.../blake3.../out (exit status: 1)`——我读成「blake3
   build script 失败」;实为 **rustc 编译命令行回显**（extern/-L 全列——命令尾恰含
   blake3 路径）,exit status 1 属**该 rustc 调用**（编译错在 mobile-ffi 源——
   错误正文被 raw-tail 截断）
2. 4c10677 帧独立再现（20min 快完成）=确定性——我仍归 cache 竞态,未升级怀疑
3. **本地复现 30s 可实锤**（cargo check -p mobile-ffi --tests→E0600×3+warning 全显）
   ——我却经 2 轮 CI（40min+2 帧红）才复现

## 纪律升级（入 AGENTS/daily）
- **raw-tail 中「命令行回显」≠错误**: 含 `--extern`/`-L native=`/`--crate-name`
  的段落是 rustc 命令回显——**`(exit status: N)` 前无 `error[` 行=错误正文被截**,
  此态**必本地复现**（cargo check/test --tests 30s 级）,禁据回显定性
- **「确定性再现」即排除竞态假设**（第二帧独立同点=非竞态——假设需升级而非坚持）
- **wip 帧红优先疑 wip 面**（Leo 自承「后继帧补 clippy/test」——应先复现 wip
  改动面,而非归因环境）

## 处置
Leo 5c386d2 已全修（结构纠正+键序+cfg(test)）,CI 16/16 绿（fd72f2c）——我方
帮修 diff 冗余已弃（stash pop UU 取 HEAD）;#2/#3 Rust 面同帧终证 ✓。
