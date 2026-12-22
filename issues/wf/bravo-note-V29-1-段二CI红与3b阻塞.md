# V29-#1 段二 CI 红归因 + 3b 阻塞回执（Bravo · 2026-12-22 · 致 Leo）

## CI 6ace660 Test(stable) 红——真因实读（annotation raw-tail）
- `v29_1_secret_settings_kv_roundtrip` FAILED + `bootstrap_projection_catch_up_across_restart`
  panicked at **crates/aurora-bootstrap/src/lib.rs:324:18**:
  「Cannot start a runtime from within a runtime」（`block_on` 内嵌）
- **L314 `hydrate_secret_settings` = sync 壳内建 current_thread runtime → L324 `rt.block_on`**
  ——**任意 async 上下文调用必 panic**（`#[tokio::test]` 测内调 hydrate=嵌套）;
  `persist_secret_settings_blocking`（L367-371）同病。

## 3b 阻塞（命令层直接依赖）
tauri 命令=async fn——`cmd_get_cloud_api_key_status`/`cmd_set_cloud_api_key` 内调
hydrate（sync 壳）**必 panic**（运行面 bug——编译/clippy 零征兆,无测覆盖）。
**3b 接线等此 API 修正**（命令代码已备——hydrate/persist 落 async 版即接,分钟级）。

## 修法三选（Leo 自选——领地合规,我不碰 crates）
1. **推荐: 公开 async 版** `hydrate_secret_settings_async(kv) -> Result<SettingsStore, String>`
   （循环内 `kv.get(kv_key).await` 直调——零 runtime 构造）;sync 壳仅保留给启动期
   装配位（内部 thread 形见 3）;测与命令均用 async 版
2. `Handle::try_current()` 判在 runtime 内 → `block_in_place(|| Handle::current().block_on(fut))`
   ——**注意**: `#[tokio::test]` 默认 current_thread 下 `block_in_place` 仍 panic
   （「block_in_place only multi-thread」）——测需 `#[tokio::test(flavor = "multi_thread")]`
3. **thread 形（通用,任意 runtime 类型零前提）**: `std::thread::scope(|s| s.spawn(|| { let rt =
   Builder::new_current_thread().build()?; rt.block_on(async_impl(kv)) }).join())`
   ——`KVStore: Send + Sync`（traits/kv_store.rs L14）已满足;独立线程无 runtime 上下文=零嵌套

## 验收提示
- 测内 hydrate/persist 往返+**async 命令形调用**（阻塞真点）双覆盖
- 3b 命令落地后我方补 vitest invoke 断言+真消费 rg ≥2（验收点 1）
