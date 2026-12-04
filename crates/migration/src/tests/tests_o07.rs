//! O-07 段①: migration 失败面——失败注入/回滚边界/跨版本链。
//!
//! 覆盖缺口（派单 §3 段①）:
//! - 三变体注入: Open（不可写路径）/Exec（坏库文件）/Query（坏 _migrations 表）
//! - 回滚边界: record_version 失败的半应用态+DDL 幂等自愈回归
//! - v1→v6 直达全程产物链+v3 起增量重记路径+落盘往返幂等

use super::super::*;

/// std 原语临时目录（零 dev-dep 新增——tests_v2 无 tempfile 惯例）。
fn temp_dir_std() -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!(
        "o07-migration-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .subsec_nanos()
    ));
    std::fs::create_dir_all(&d).unwrap();
    d
}

/// Open 变体: 不可写路径（/proc 内核接口——open 即拒）错误传播专型断言。
#[test]
fn o07_open_failure_propagates() {
    let r = MigrationManager::new("/proc/self/mem");
    assert!(r.is_err(), "不可写路径必须失败");
    assert!(
        matches!(r.err(), Some(MigrationError::Open(_))),
        "失败变体必须是 Open"
    );
}

/// Exec 变体: 非 SQLite 字节垃圾文件——new() 的 _migrations 建表即报
/// 「file is not a database」（lazy open 后首个 DDL 失败=Exec 传播）。
#[test]
fn o07_corrupt_db_exec_failure_propagates() {
    let dir = temp_dir_std();
    let bad = dir.join("bad.db");
    std::fs::write(&bad, b"this is not a sqlite database at all").unwrap();
    let r = MigrationManager::new(&bad);
    assert!(r.is_err(), "垃圾文件必须失败");
    assert!(
        matches!(r.err(), Some(MigrationError::Exec(_))),
        "失败变体必须是 Exec"
    );
}

/// Query 变体: 预建坏 _migrations 表（缺 version 列）——CREATE IF NOT EXISTS
/// 静默跳过,migrate 的 current_version SELECT MAX(version) 查列不存在 → Query。
#[test]
fn o07_query_failure_propagates() {
    let mgr = MigrationManager::new_in_memory().unwrap();
    // 污染: _migrations 表结构错误（无 version 列）
    {
        let conn = mgr.conn_mut_for_tests();
        conn.execute("DROP TABLE _migrations", []).unwrap();
        conn.execute("CREATE TABLE _migrations (garbage TEXT NOT NULL)", [])
            .unwrap();
    }
    let r = mgr.migrate();
    assert!(r.is_err(), "坏 _migrations 表必须失败");
    assert!(
        matches!(r.err(), Some(MigrationError::Query(_))),
        "失败变体必须是 Query"
    );
}

/// 回滚边界: record_version 失败（触发器拒 INSERT）→ Exec;**半应用态**（DDL
/// 已落+版本未记）后 DDL 幂等自愈——去触发器再 migrate 应恢复直达 6。
#[test]
#[ignore = "O-07 登记真产品 bug: apply_v3/v4/v5/v6 尾漏 record_version——版本跟踪失效（MAX 停 2,每次启动重走 v3-v6 DDL no-op;快修卡另立——修复后移除本 ignore 启用本测）"]
fn o07_record_failure_exec_and_self_heal() {
    let mgr = MigrationManager::new_in_memory().unwrap();
    // 注入: 触发器拦截一切 _migrations INSERT（模拟版本记录失败）
    {
        let conn = mgr.conn_mut_for_tests();
        conn.execute(
            "CREATE TRIGGER deny_migration_record BEFORE INSERT ON _migrations
             BEGIN SELECT RAISE(ABORT, 'record denied'); END",
            [],
        )
        .unwrap();
    }
    let r = mgr.migrate();
    assert!(r.is_err(), "版本记录被拒必须失败");
    assert!(
        matches!(r.err(), Some(MigrationError::Exec(_))),
        "失败变体必须是 Exec（record INSERT）"
    );
    // 半应用态: v1 DDL 已应用（幂等 IF NOT EXISTS）但 _migrations 空
    {
        let conn = mgr.conn_mut_for_tests();
        conn.execute("DROP TRIGGER deny_migration_record", [])
            .unwrap();
    }
    // 自愈回归: DDL 幂等+版本重记 → 直达 6
    mgr.migrate().unwrap();
    let conn = mgr.into_inner().unwrap();
    let max: i64 = conn
        .query_row("SELECT MAX(version) FROM _migrations", [], |row| row.get(0))
        .unwrap();
    assert_eq!(max, 6, "自愈后版本直达 6（DDL 幂等+版本重记容错）");
}

/// v1→v6 直达全程: 六代产物链抽验（版本记录+各代标志性表/列存在）。
#[test]
#[ignore = "O-07 登记真产品 bug: apply_v3/v4/v5/v6 尾漏 record_version——版本跟踪失效（MAX 停 2,每次启动重走 v3-v6 DDL no-op;快修卡另立——修复后移除本 ignore 启用本测）"]
fn o07_v1_to_v6_full_chain() {
    let mgr = MigrationManager::new_in_memory().unwrap();
    mgr.migrate().unwrap();
    let conn = mgr.into_inner().unwrap();
    let max: i64 = conn
        .query_row("SELECT MAX(version) FROM _migrations", [], |row| row.get(0))
        .unwrap();
    assert_eq!(max, CURRENT_SCHEMA_VERSION);
    // 各代标志产物（v1 基础表+v2 notes 扩展列+v3 audit 哈希链+v4 blocks
    // +v5 树/配套表+v6 pomodoro_sessions）
    let tables: Vec<String> = conn
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .unwrap()
        .query_map([], |row| row.get(0))
        .unwrap()
        .filter_map(|r| r.ok())
        .collect();
    for t in [
        "notes",
        "audit_log",
        "blocks",
        "tags",
        "trash",
        "attachments",
        "pomodoro_sessions",
    ] {
        assert!(
            tables.iter().any(|x| x == t),
            "v1→v6 直达链产物缺表 {t}（实际: {tables:?}）"
        );
    }
    // v2 列抽验（file_hash——V19 §11）
    let cols: Vec<String> = conn
        .prepare("PRAGMA table_info(notes)")
        .unwrap()
        .query_map([], |row| row.get::<_, String>(1))
        .unwrap()
        .flatten()
        .collect();
    assert!(cols.iter().any(|c| c == "file_hash"), "v2 列缺失");
}

/// 增量路径: 全量库删 3..6 版本记录 → migrate 只走 v4/v5/v6 重记
/// （DDL 幂等 no-op+record 4/5/6）——半程起点回归。
#[test]
#[ignore = "O-07 登记真产品 bug: apply_v3/v4/v5/v6 尾漏 record_version——版本跟踪失效（MAX 停 2,每次启动重走 v3-v6 DDL no-op;快修卡另立——修复后移除本 ignore 启用本测）"]
fn o07_incremental_from_v3() {
    let mgr = MigrationManager::new_in_memory().unwrap();
    mgr.migrate().unwrap();
    // 构造 v3 终态: 撤销 4..6 记录（DDL 保留——幂等面）
    {
        let conn = mgr.conn_mut_for_tests();
        conn.execute("DELETE FROM _migrations WHERE version >= 4", [])
            .unwrap();
    }
    mgr.migrate().unwrap();
    let conn = mgr.into_inner().unwrap();
    let max: i64 = conn
        .query_row("SELECT MAX(version) FROM _migrations", [], |row| row.get(0))
        .unwrap();
    assert_eq!(max, 6, "v3 起点增量重记必须到 6（幂等 DDL+版本补记）");
    // 记录行数: v1..v6 各一（无重复记录——重记不产生 version 4 的两行）
    let cnt: i64 = conn
        .query_row("SELECT COUNT(DISTINCT version) FROM _migrations", [], |r| {
            r.get(0)
        })
        .unwrap();
    assert_eq!(cnt, 6, "版本记录应恰 6 个不重复（实际 {cnt}）");
}

/// 落盘往返+幂等: 文件库 migrate→重开→再 migrate 无操作无错
/// （跨进程重启语义——真实落盘面,内存测覆盖不到）。
#[test]
#[ignore = "O-07 登记真产品 bug: apply_v3/v4/v5/v6 尾漏 record_version——版本跟踪失效（MAX 停 2,每次启动重走 v3-v6 DDL no-op;快修卡另立——修复后移除本 ignore 启用本测）"]
fn o07_file_persistence_and_idempotent_rerun() {
    let dir = temp_dir_std();
    let db = dir.join("roundtrip.db");
    {
        let mgr = MigrationManager::new(&db).unwrap();
        mgr.migrate().unwrap();
        // 同连接幂等: 二次 no-op
        mgr.migrate().unwrap();
        let conn = mgr.into_inner().unwrap();
        let max: i64 = conn
            .query_row("SELECT MAX(version) FROM _migrations", [], |r| r.get(0))
            .unwrap();
        assert_eq!(max, 6);
    }
    // 重开幂等（新连接——进程重启模拟）
    let mgr2 = MigrationManager::new(&db).unwrap();
    mgr2.migrate().unwrap();
    let conn2 = mgr2.into_inner().unwrap();
    let max2: i64 = conn2
        .query_row("SELECT MAX(version) FROM _migrations", [], |r| r.get(0))
        .unwrap();
    assert_eq!(max2, 6, "重开后 migrate 幂等——版本保持 6");
    // 幂等不重复记录
    let cnt: i64 = conn2
        .query_row("SELECT COUNT(*) FROM _migrations", [], |r| r.get(0))
        .unwrap();
    assert_eq!(cnt, 6, "幂等重跑不产生重复记录（实际 {cnt}）");
}

/// O-07 characterization: 版本跟踪缺口现状锁定（真产品 bug 登记——
/// apply_v3/v4/v5/v6 尾漏 record_version: 直达后 MAX(version)=2 而非 6;
/// 影响=每次启动重走 v3-v6 DDL（存在性判断+IF NOT EXISTS 护栏下 no-op 幸存）
/// +「migration completed」日志版本谎报。**快修卡修复后本断言翻红——
/// 改回 == 6 并启用上方四 ignore 测**。
#[test]
fn o07_char_migration_version_tracking_gap() {
    let mgr = MigrationManager::new_in_memory().unwrap();
    mgr.migrate().unwrap();
    let conn = mgr.into_inner().unwrap();
    let max: i64 = conn
        .query_row("SELECT MAX(version) FROM _migrations", [], |r| r.get(0))
        .unwrap();
    assert_eq!(max, 2, "现状锁定: v3..v6 版本漏记（bug 登记——应为 6）");
    // 幂等幸存实证: 二次 migrate 无错（DDL 存在性护栏有效——无数据破坏）
    let mgr2 = MigrationManager::new_in_memory().unwrap();
    mgr2.migrate().unwrap();
    mgr2.migrate().unwrap();
    let conn2 = mgr2.into_inner().unwrap();
    let max2: i64 = conn2
        .query_row("SELECT MAX(version) FROM _migrations", [], |r| r.get(0))
        .unwrap();
    assert_eq!(
        max2, 2,
        "二次 migrate 幂等幸存（版本仍 2——重走 no-op 无害）"
    );
}
