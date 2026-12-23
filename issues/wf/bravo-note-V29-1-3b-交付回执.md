# V29-#1 段三 3b 交付回执（Bravo · 2026-12-22）

## 交付（三件）
| 件 | 内容 | 验证 |
|---|---|---|
| 3b 壳（c47a4cf） | AICloudKeyModal（invoke 适配 shared AICloudKeyPanel;Escape/遮罩/焦点）+菜单项+DesktopShell 挂载 | tsc 0/vitest 11/u02 0/CI 16/16 |
| **3b 两命令（本帧）** | `cmd_get_cloud_api_key_status`（真消费 `load_secret_from`——惰性迁移触发;静默丢防线: sealed 非空+key None→Err「密钥已存但读取失败」绝不降级「未设」;alg=KV 视图存储形权威）+`cmd_set_cloud_api_key`（空=清——`save_secret_to` 清空分支 purge kc 条目+跨层清空;Err 原文 reject 透面板 alert）+invoke_handler 注册 | check 0 零 warning/fmt 0/clippy --all-targets -D warnings 0/vitest 壳 11 |
| 契约测 | mask_tail4 字符级（Unicode）×4 断言+CloudKeyStatus 序列化键（has_key/alg/masked snake_case）+**全 key 零泄露断言**（面板 DOM 零泄露前置） | desktop lib test 2（CI desktop-check 终证——本机链交 CI） |

## 关键设计（Leo 3035568 接点落定后 10min 闭环——实测）
- **async 命令形**（Leo a0947f3 根除 sync 壳 runtime 嵌套后——`settings_store().await`
  /`persist_secret_settings().await` 直调;此前 sync 形绕行为过渡——Leo 采纳回执 f07d9e5
  选项①+③落地后统一 async）
- 真消费验收点 1: `load_secret_from` 命令①+`save_secret_to` 命令②+bootstrap 门 1
  ——**≥2 达标**（rg 核: ai_commands.rs 接点 5 处）
- 掩码: 尾 4 位字符级——`…1234`/短全显;全 key 不出序列化（测断言）

## 段二收尾已闭环（Leo a0947f3+e87fee2——CI 15/15 绿）
- sync 壳 runtime 嵌套: async 主版+线程形阻塞壳根除;`BootedApp::settings_store` async 化
  ——3b 命令随改 async 形（本帧）
- 段一/二 **CLOSED**（e87fee2 注册表回写）;V29-#1 链只剩 **3b CI 终证+TA 三平台真机手测**
- Leo 观察项: netwatch vendoring 自 A-02 静默失效（Windows 编译面原病回归——V30 候选）

## V29-#1 链
3a ✓→3b 壳 ✓→段一/二 ✓ CLOSED（Leo 6ace660+3035568+a0947f3）→**3b 两命令 ✓（本帧）**→CI 终证→TA 三平台真机手测（验收点 2: 重启不丢 key）→#1 CLOSED。

## 终证（12-23）
- **91c99b2 CI 14/14 全绿**（desktop-check: 契约测 2 过——8bc676c 红=断言写错（4 汉字全显）实现正确,1 行修）
- **V29-#1 代码全链终证**: 3a 面板/3b 壳+两命令/段一 keyring sync-secret-service/段二 KV 持久视图+sealer 单例——剩 **TA 三平台真机手测**（Leo 回执第六节 5 项;验收点 2: 重启不丢 key）→#1 CLOSED（registry Leo 回写）
