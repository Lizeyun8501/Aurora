# Aurora Note

本地优先的个人知识管理工具：Markdown 编辑 × CRDT 协同 × GTD 任务 × 端到端加密，单机与 P2P 同步皆为一等公民。

> **V26 迭代进行中** — 批次一（可信度收口，9 卡）✅ 2026-11-24 全闭环（O-01~O-12 除 O-07/10/11/13——四卡属批次三）。批次二（最后一公里）待开。
> 基线数字随 `git log` 演进，以 CI 与 `docs/adr/` 为权威口径，本文件数字为 2026-11-24 快照。

## 架构总览

Rust Workspace（18 crate / 111K 行，含 3 个 wasm32-wasip2 guest）+ 4 端应用（desktop/mobile/web/extension）+ TS 34K 行：

```
┌─ apps ─────────────────────────────────────────────┐
│  desktop (Tauri)   mobile (WebView+React+Vite)     │
│  web               extension                       │
└────────────┬───────────────────────────────────────┘
             │ uniffi FFI / Tauri IPC / WASM
┌────────────▼───────────────────────────────────────┐
│  aurora-mobile-ffi   mobile JNI 边界               │
│  aurora-bootstrap    装配层（DI 组合根, 7 大端口） │
│  aurora-core         应用核心（事件总线/投影/写路径）│
│  ├─ write_path       唯一写入入口（ADR-003）       │
│  ├─ event_bus        分层事件（High/Medium/Low）   │
│  ├─ projections      搜索/任务/双链/时间机器投影   │
│  └─ l1_infrastructure SQLite/原子事务/Loro/Tantivy  │
│  aurora-security     AES-256-GCM + Argon2id + ML-KEM │
│  aurora-sync         iroh P2P 同步                 │
│  aurora-ai           Agent 上下文/GTD 提取         │
│  aurora-plugin / aurora-observability / entity     │
│  migration            版本化 Schema 迁移           │
└────────────┬───────────────────────────────────────┘
             │
      ┌──────▼──────┐
      │ aurora.db   │ SQLite（KV/事件流/blocks/组织表）
      │ tantivy/    │ 搜索索引
      └─────────────┘
```

**核心设计契约**（详见 `docs/adr/`）：

- **WritePath 唯一写入入口**（ADR-003）：load → apply → 原子保存 → 派生 → 发事件，桌面与移动端调用同一实现
- **权威源三阶段**（ADR-004）：notes 元数据为权威指针，blocks/搜索索引为派生（失败不阻断主流程，启动时自动重建），Loro 快照双写观察期后接管正文权威
- **分层事件总线**：High（实时 UI）/ Medium（持久化重放驱动投影）/ Low（后台），投影水位线对比事件流决定增量追赶或全量重建

## 设计原则

> R-01 收尾补回（V22.1 有、V25 合并中丢失）。五条判据均可在代码库验证（rg 锚点随文）。

1. **本地优先，端内闭环** —— 无网络全功能可用，同步是增强不是依赖。
   判据：`offline_queue` + `sync_gate`（wifi_only 开关持久化）；写路径 `write_path` 零网络依赖。
2. **单一写入路径** —— 所有状态变更经 `write_path` 收据语义，禁止旁路。
   判据：`note:` 前缀直写仅存在于 write_path；事件字典 41 类冻结（`event.rs` ↔ 前端镜像）。
3. **落库即加密** —— E2E 加密为默认态，明文只在内存瞬态。
   判据：`seal` 字节封装 + vault unseal 注入；`decode_record` 消费者统一 unseal（树面消费者禁裸 `from_slice`）。
4. **AI 永不静默写入** —— 两段式提交铁律（aiLiquify 提案 → aiCommit 用户勾选落库）。
   判据：`LiquifyReview` 逐 op 勾选；`OpResult` 失败不掩盖；Kill-Switch 用户可达（强杀不可撤销、理由落审计链）。
5. **投影可重建** —— 存储是事实源，投影可随时重放，派生态不落存储。
   判据：`catch_up` 投影重放；任务 `blocked` 联动 / trash 过滤均为派生计算。

## 快速开始

```bash
# 全量检查（CI 同款门禁）
cargo +1.91 fmt --all -- --check
cargo +1.91 clippy --workspace --exclude aurora-desktop -- -D warnings
cargo +1.91 test --workspace --exclude aurora-desktop

# 桌面端
cd apps/desktop && npm install && npm run tauri dev

# 移动端（WebView bundle）
cd apps/mobile && npm install && npm run build
# 产物 dist/index.html 注入 Android assets/

# Android FFI（NDK aarch64）
cargo +1.91 build -p aurora-mobile-ffi --release --target aarch64-linux-android
```

**工具链**：Rust 1.91（MSRV，见 ci.yml MSRV job）/ Node 20+ / Android NDK。

## CI 门禁

`.github/workflows/ci.yml` 九 job 全绿为合并门槛（含 O-01/02/03/09 新增四闸）：

| Job | 内容 |
|---|---|
| Rustfmt | `cargo fmt --all -- --check` |
| Clippy | `-D warnings`（stable 工具链最新 lint） |
| Test | `--workspace --exclude aurora-desktop`（1663 测试函数） |
| iroh-transport | P2P 核心面独立 job（O-01 拆分——不随主 Test 失败被 skip） |
| event-dict | 事件字典逐名称对拍（O-03） |
| kv-namespace-gate | KV 直写命名空间门禁（O-02） |
| ts-gate | typecheck+vitest 全量阻断（O-09） |
| MSRV | Rust 1.91 编译验证 |
| desktop-check | Tauri 桌面端编译（含系统库安装） |

## 文档索引

| 文档 | 内容 |
|---|---|
| `docs/adr/ADR-001` | 前端框架选型 |
| `docs/adr/ADR-002` | 契约治理（事件字典/错误码单一来源） |
| `docs/adr/ADR-003` | WritePath 唯一写入入口（双端同源） |
| `docs/adr/ADR-004` | 权威源三阶段与投影自愈 |
| `docs/DK-05M-V-验证报告.md` | WebView 输入时序验证（GO 判定 + 万字 60fps） |
| `issues/v26_issue清单.md` | V26 迭代任务卡（DK/RV 编号体系） |
| `AGENTS.md` | 工作区协作规范（五条铁律） |
| `IDENTITY.md` | 仓库身份与版本约定 |
| `docs/evidence/dk17_drill_20261116.md` | 备份恢复演练最近记录（周跑通道 `.github/workflows/backup-drill.yml`） |

## 迭代进度

| 阶段 | 迭代 | 状态 |
|---|---|---|
| M0 止血收敛 | I0 CI 五绿 / I1 契约冻结 / I2 写入路径统一 | ✅ |
| M1 核心基石 | I3 存储迁移（V5/原子事务/权威源）/ I4 编辑器（Go 门+第一二轮） | ✅（验收清单 `issues/acceptance/M0-M1-验收清单.md`，O-12） |
| M2 任务安全 | DK-06 GTD / DK-07 安全 | ✅（C 池 C-01~C-10 全交付，2026-11-19） |
| V26 批次一 | 可信度收口 O-01~O-12（O-07/10/11/13 属批次三） | ✅ 9/9 闭环（2026-11-24，锚点 issues/CARD-REGISTRY.md） |
| V26 批次二 | 最后一公里：F-01~F-11 / U-02~U-06（10 卡） | ⏳ 待开（CI 连续绿确认后） |

## 安全

- 笔记正文端到端加密（AES-256-GCM，DEK 本地保险库），P2P 同步仅传密文
- ML-KEM-768 后量子密钥封装（安全通道）
- 无遥测、无云端账号依赖


## 插件数据语义（DK-14c.3 → DK-16/17 已升级,与 security-model 统一）

guest 经 `capability` 接口访问 `docs` KV——**三自由函数全部强制 namespace 前缀 `{plugin_id}:`**（DK-16 L1 隔离:token→namespace→method 三环链,越界=CapabilityDenied trap）:read-doc/write-doc（宿主保留前缀硬清单写面拦截）/query-docs（键集过滤,只见本前缀）。1 MiB guard 与审计留痕（first-call/denied）同前。**host-invoked 面为宿主特权**（无前缀闸,1 MiB guard 对齐——边界语义见安全模型「host 预置键」）。跨插件只读授权走 **L2 share 明门**（DK-17 已落地:目标 accept_share opt-in+注册校验+自禁,revoke 可撤）。返回 string 协议细节见 `docs/plugin-log-conventions.md`;**权威语义基准统一指向 `docs/plugin-security-model.md`**（分层/不变量/边界语义/已堵面台账）。
