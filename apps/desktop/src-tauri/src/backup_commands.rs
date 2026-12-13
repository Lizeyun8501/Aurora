//! DK-17 S1：备份 command 层（手动触发 + 状态查询；UI 入口 S2）。

use aurora_bootstrap::BackupStatus;
use tauri::Manager;

use crate::sync_commands::get_booted;

/// 立即执行一次备份（不受 boot 水位限制）。
#[tauri::command]
pub async fn cmd_backup_now(
    app: tauri::AppHandle,
) -> Result<Option<aurora_core::backup::BackupReport>, String> {
    let r = get_booted()?.run_backup_now().map_err(|e| e.to_string())?;
    // D-01② 消费方: 备份完成原生通知（低频不打扰——手动备份成功才通知;
    // 失败走 Err 不通知）;通知失败不反向影响备份结果
    if let Some(report) = &r {
        use crate::DesktopPlatform;
        app.state::<crate::TauriDesktopPlatform>().notify(
            "备份完成",
            &format!(
                "已备份 {}（{} 字节）",
                report
                    .path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                report.size_bytes
            ),
        );
    }
    Ok(r)
}

/// 备份状态（水位 / SHA / 错误）。
#[tauri::command]
pub async fn cmd_backup_status() -> Result<BackupStatus, String> {
    get_booted()?.backup_status().map_err(|e| e.to_string())
}
