# S-01 KV seal 债 ×7 清偿回执 · Bravo（任务书 dispatch-S01-KVseal债×7清偿-Bravo.md）

## 三段 commit 锚
- **de56bed** 段①: SealedKv 透明层+bootstrap 装配+债快照 7→0
- **d606642** 段②③: legacy 迁移矩阵测×2+性能观察测
- **42d1fcb** fmt 补（四犯定性——见教训）

## 路线定案（对卡面「逐 store 切换」的形态修订——如实披露）
**SealedKv 透明层**（KVStore impl 全七法）替代逐 store 读写路径改造:
- 七 store/全部调用方**零改一行**——seal/unseal/legacy 迁移全在装配层
- 「批A/批B 切换」语义=白名单命中（一次全开）;回滚粒度=装配一行摘除
  （比逐 store 分批**更原子**——不碎）;分批验收语义由迁移矩阵测承担
  （批A 三日历/批B 四小件各一测）

## 白名单前缀（按实际落库键形——与 registry 名两处不一致,如实）
| registry 名 | 实际键前缀 | 债面 |
|---|---|---|
| event | `event:` | event_store |
| task | `cal-task:` | task_store |
| cal | （无独立键——视图组合 event+task;`cal:` 保留命中语义） | calendar_vm 数据面 |
| bookmark | `bm:` | bookmark_store |
| dbview | `dbview:{id}` | collection_commands |
| liq | `liq:proposal:{id}` | aurora_ai |
| theme | `theme:user:`（theme: 下产品配置不 seal） | A-11 自定义主题 |

**sync 停手边界=前缀边界**: 白名单外全透传（note:/sync:/settings: 等零影响
——测「白名单外_全透传_零影响」四键形锁定）。

## 落库形态
`S1` 魔数（2B）+ vault DEK AES-256-GCM 密文——ai: 位 base64+alg 键的 value 级
等价（魔数即算法标记;legacy JSON 首字节 `{`/`[`/数字与 `S` 无冲突——判别无歧义）。
**keys 永不 seal**（scan_prefix 明文迭代——测锁定）。legacy 明文读回退迁移:
get/batch_get/scan_prefix 三径均「读到明文→值等→写回 sealed→下次走密文路径」。

## 装配（生产首接——如实）
VaultSecretSealer 之前**只有 aurora-security 测内消费**（DK-37 机制落了
但 bootstrap 零装配）——本卡生产首接: bootstrap kv_store 构造后包
`SealedKv::new(kv, VaultSecretSealer::new(vault, crypto))`——FFI 零改继承。

## 测面
- 透明层 8 测: 落库密文读回明文/legacy 迁移写回+二次密文路径/白名单外透传
  零影响/七前缀逐一命中+theme:active 不 seal/scan keys 明文+value 解密/
  batch_set 混合批/批A 批B 迁移矩阵
- registry: 债快照 7→0（先红后绿信号实证: 翻 registry 后快照测红→断言改绿）;
  b_class_user_content_sealed_or_debt 一致性测零压力
- 本机: core lib 559/559（29.95s）/bootstrap check/FFI check/clippy core+
  bootstrap RC=0/fmt clean

## 性能数字（observation 非 gate——如实,dev profile 保守上界）
| 面 | 100 条 | 单条 | 判定 |
|---|---|---|---|
| scan+unseal（日历列表首屏） | **5.5ms** | 55us | **远低 16ms/百条停手线** ✓ |
| seal 写（非首屏） | 304ms | 3ms | SQLite dev fsync 面——release 只快;如实记录 |

跑法: `cargo test -p aurora-security -- --ignored s01_ --nocapture`（真 sealer+
SqliteStorage 真库;软阈 160ms 防退化）。

## FFI/E2E 冒烟（如实——CI+TA 农烟兜底）
- FFI: check RC=0（装配链通——mobile-ffi 零改继承）;运行时面本机无 android.jar
- E2E: 本机无 tauri/真机——PW 断言不替代真机（VIVO 链第九纪律）
### TA 本机冒烟清单（升级迁移场景=关键）
1. **旧库升级**: 现有明文库→新版启动→日历面板事件/任务/书签/自定义主题/
   智能文件夹全量照显（legacy 读回退）;重启二次→仍照显（已迁移密文路径）
2. 落库核: db 文件内 event:/cal-task:/bm: 等 value 无明文标题（S1 前缀）
3. 新建日历事件/任务→重启→在（seal 写入路径）
4. 跨端: sync 域笔记照常同步（白名单外零影响实证）

## DoD 逐项
- [x] 七命名空间 sealed:true+debt:None,债快照锁 0（de56bed）
- [x] legacy 明文自动迁移测试覆盖每 store（迁移矩阵七键形——d606642）
- [x] keys 明文迭代语义不变（scan 测锁定）
- [x] FFI check 通;E2E=TA 冒烟清单（如实）;CI 终证见下
- [x] 性能数字入回执（5.5ms/百条——不粉饰: 写路径 3ms/条 dev 面同录）

## 停手边界（越界即停——全守）
- sync:true 域零碰（白名单边界即边界——透传测锁定） ✓
- note_cipher 不触 ✓;settings/shortcut/palette 明文维持 ✓（透传测）
- ai: 介质迁移=S-03 另卡不碰 ✓
- 无「seal 后 store 不可工作」场景（白名单键形无值级明文过滤查询——
  scan 全值解密后应用层过滤,语义不变） ✓

## 教训（四犯/二犯入 daily）
- **fmt --check 红 `;` 链不断四犯**: `check; echo; add && commit`——check 红照推;
  修法=`check && add`（&& 链红即断）——42d1fcb CI 前抢补
- **raw byte string 非 ASCII 二犯**（br#"中文"# 编译拒）: 含非 ASCII 一律
  `r#"..."#.as_bytes()`;heredoc python 引号嵌套错→.py 文件通道
- Write 工具 root 属主七犯: 新文件后 python 改写 PermissionError——rm 重建夺回

## 下一步
CI 终证轮询→S-02（桌面 content_cipher——另域待任务书）或卡池次卡 A-02 已收
（f732674）→U-15/U-16 衍生收尾。回复「继续」。
