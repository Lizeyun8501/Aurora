# V29 CI 红归因注记 + #1 段三 3b 接线案（Bravo · 2026-12-20）

## 一、1b05b8a 帧红归因（Clippy/Test(stable) 两 job——非代码面）

**annotation raw-tail 实读**: 两 job 同源——`-L native=.../blake3-fe88d53a871550ed/out (exit status: 1)`
→ `build failed` ——**blake3 build script 失败**（依赖 native 编译面——非 Rust 源错）;
Test job `test-failed-list` **空**（零测试失败）+`free` 8.8Gi buff（**非 OOM**——α4
教训同型: raw-tail 的 oom 字样=标签非根因）。

**定性**: 环境型红——27e1474（我三 commit）与 1b05b8a（Leo wip）并发帧
**rust-cache 并发写竞态**致 blake3 build 目录损坏（10-26 α4 同因同型）。
**证据**: ①两 job 同一 build script 失败点 ②我方五门本地绿（clippy --all-targets
真 pc 树/fmt/vitest 181+11/tsc 双面/u02）③同帧 **TS typecheck & vitest job 绿**
（含 shared 181/181——我方 TS 面全过）④Rustfmt/MSRV/iroh/desktop-check 同帧绿
（Rust 面非全红——唯编 blake3 的两 job）。

**处置**: 重跑即绿型——Leo 后继帧（#5 补 clippy/test 承诺）自然换帧;若后继帧
仍红同点=cache 竞态复现,rust-cache save 并发锁（另议）。

## 二、我方三 commit 终证态
0836c28/a8735aa/fdc88f7——本地五门全绿;CI TS job 绿（含 vitest）;Rust 两 job
待绿帧重证（非我面——如实: 未终证前不勾 registry）。

## 三、#1 段三 3b 接线案（段二 exposed 落即 10min 接——预写死）

**挂载点侦察实况**: 桌面设置入口=工具菜单项形（`{id,title,run}` 数组——
「快捷键设置」run=setShortcutSettingsOpen(true) + 条件渲染 modal）——AI 面板同形:
1. DesktopShell: `aiKeyOpen` state + 菜单项 `{id:'ai-cloud-key', title:'云 AI 密钥（设置）',
   run:()=>setAiKeyOpen(true)}` + `{aiKeyOpen && <AICloudKeyModal invoke onClose/>}`
2. desktop 壳 `AICloudKeyModal.tsx`（ShortcutSettings modal 同款样式壳——role=dialog
   +Escape 关+焦点回）内嵌 shared `AICloudKeyPanel`,invoke 适配:
   `readStatus=()=>invoke('cmd_get_cloud_api_key_status')`、`writeKey=(k)=>invoke('cmd_set_cloud_api_key',{key:k})`
   （Err 文案经 invoke reject 透——vault 锁定/keychain 原文直显 alert ✓）
3. lib.rs: `cmd_get_cloud_api_key_status -> {has_key, alg, masked}`（masked=尾 4 位;
   load_secret_from 触发惰性迁移）+`cmd_set_cloud_api_key(key: String)`（空串=清;
   save_secret_to/purge 段一 exposed）+注册——**sealer 获取单行接点**:
   段二 exposed 名落定后填（如 `aurora_security::routed_secret_sealer(&vault)`——
   bootstrap 装配或命令内构造,依段二 seam）
4. **验收点 1「真消费成立」**: rg `load_secret_from|save_secret_to` 生产调用 ≥2
   在此落（命令层）——S-03 零调用方披露闭环
5. vitest: 壳层 invoke 参数断言（mock readStatus/writeKey 已在 3a 覆盖——壳层
   加 2: invoke 名与参数/Err 透传）+面板三态已覆盖

**段一段二未动核**: pull 后 9cf7ee4→1b05b8a 仅 docs+Leo #5 wip——Alpha 未落;
**不抢 crates 领地**;Alpha 线不可用→Leo 兜底直做（S-03 先例）——3b 依赖点唯一=exposed sealer+purge 名。

---

## Leo 注（2026-12-20）——1b05b8a 红归因补正 + 闭环实证

- **双因并存**: 除 Bravo 读到的 blake3 build script（首错,raw-tail 可见）外,**Leo wip
  1b05b8a 实有 lib-test 编译错**（`#[test]` 嵌套进 f08 测 fn + `!` 作用于 String
  三处——本地 `clippy --all-targets` 复现 4 错）——被 build script 先红**遮蔽**
  （截尾藏真错同型: 首错≠唯一错）。「非代码面」定性对 Bravo 三帧成立,对 1b05b8a
  不成立。
- **闭环实证**: 5c386d2（修真错后帧）**CI 16/16 全绿**（Test(stable) 过——mobile-ffi
  新测 v29_5 + 既有三调用点运行面;desktop-check 同绿）→ 两因同消。
- **纪律**: wip 锚定帧（504 断连先 commit）必在 commit message 标「未验证」——
  1b05b8a 已标;对账时 wip 帧红先查本机复现再归环境,勿把锚定帧红记作纯环境红。
