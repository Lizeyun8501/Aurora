#!/usr/bin/env python3
# D-01③ patch: set_tray 真接+validate 纯函数+消费方
import io

p = 'apps/desktop/src-tauri/src/lib.rs'
s = io.open(p, encoding='utf-8').read()

old = '''    fn set_tray(&self, icon_path: &str, menu_items: Vec<TrayMenuItem>) {
        // TODO: 接入 tauri::tray::TrayIconBuilder（需 bundle icon 资源就绪后启用）
        info!(icon_path, ?menu_items, "set_tray requested");
    }'''
new = '''    fn set_tray(&self, icon_path: &str, menu_items: Vec<TrayMenuItem>) {
        // D-01③: TrayIconBuilder 真接——icon_path 空串=bundle default_window_icon
        // （消费方推荐——bundle 路径全平台稳）;非空=from_path 显式（失败
        // error! 不吞）。TrayIcon 必须 manage 保活（drop=托盘消失）。
        use tauri::menu::{Menu, MenuItem};
        use tauri::tray::TrayIconBuilder;
        if let Err(e) = validate_tray_items(&menu_items) {
            error!(err = %e, "set_tray: menu_items 校验失败");
            return;
        }
        let icon: tauri::image::Image = if icon_path.is_empty() {
            match self.app.default_window_icon() {
                Some(i) => i.clone(),
                None => {
                    error!("set_tray: default_window_icon 缺失（bundle 未嵌图标）");
                    return;
                }
            }
        } else {
            match tauri::image::Image::from_path(icon_path) {
                Ok(i) => i,
                Err(e) => {
                    error!(icon_path, err = %e.to_string(), "set_tray: icon 加载失败");
                    return;
                }
            }
        };
        let menu = match Menu::with_items(&self.app, &[]) {
            Ok(m) => m,
            Err(e) => {
                error!(err = %e.to_string(), "set_tray: 托盘菜单构建失败");
                return;
            }
        };
        for it in &menu_items {
            match MenuItem::with_id(
                &self.app,
                &it.id,
                &it.label,
                true,
                it.accelerator.as_deref(),
            ) {
                Ok(mi) => {
                    if let Err(e) = menu.append(&mi) {
                        error!(id = %it.id, err = %e.to_string(), "set_tray: 菜单项追加失败");
                    }
                }
                Err(e) => error!(id = %it.id, err = %e.to_string(), "set_tray: 菜单项构建失败"),
            }
        }
        match TrayIconBuilder::new()
            .icon(icon)
            .menu(&menu)
            .show_menu_on_left_click(true)
            .on_menu_event(|app, event| {
                // D-01③ 托盘语义项——Rust 端直处理（显窗/退出是壳层动作）;
                // 其余 id 落通用桥 emit 前端（与菜单 on_menu_event 桥同语义）
                match event.id().as_ref() {
                    "show-window" => {
                        if let Some(w) = app.webview_windows().values().next() {
                            let _ = w.unminimize();
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "quit-app" => app.exit(0),
                    other => {
                        let _ = tauri::Emitter::emit(app, other, ());
                    }
                }
            })
            .build(&self.app)
        {
            Ok(t) => {
                // 保活入 state（重复 set_tray=旧托盘被 manage 替换回收——幂等）
                self.app.manage(t);
            }
            Err(e) => error!(err = %e.to_string(), "set_tray: 托盘构建失败（Linux 守护进程/环境）"),
        }
    }'''
assert old in s, 'T1'
s = s.replace(old, new, 1)

old2 = '// ── DesktopPlatform Trait（§30） ───────────────────────'
assert old2 in s, 'T2'
s = s.replace(old2, '''/// 托盘菜单项校验（纯函数面——D-01③）: 空列表显式拒;id 重复显式拒
/// （on_menu_event 按 id 分派——重复=语义歧义）;id 空白显式拒。
pub fn validate_tray_items(items: &[TrayMenuItem]) -> Result<(), String> {
    if items.is_empty() {
        return Err("tray menu_items 为空——空托盘菜单无意义（显式拒）".into());
    }
    let mut seen = std::collections::HashSet::new();
    for it in items {
        if it.id.trim().is_empty() {
            return Err(format!("tray item id 为空——label={:?}", it.label));
        }
        if !seen.insert(it.id.as_str()) {
            return Err(format!("tray item id 重复: {:?}", it.id));
        }
    }
    Ok(())
}

// ── DesktopPlatform Trait（§30） ───────────────────────''', 1)

old3 = '                platform.set_menu(DEFAULT_MENU_SPEC);'
assert old3 in s, 'T3'
s = s.replace(old3, old3 + '''
                // D-01③消费方: 托盘启动挂载（显示/退出两项起步——空 icon=
                // bundle default;失败 error! 在 trait 内,启动不阻断）
                platform.set_tray(
                    "",
                    vec![
                        TrayMenuItem {
                            id: "show-window".into(),
                            label: "显示窗口".into(),
                            accelerator: None,
                        },
                        TrayMenuItem {
                            id: "quit-app".into(),
                            label: "退出".into(),
                            accelerator: Some("CmdOrCtrl+Q".into()),
                        },
                    ],
                );''', 1)

io.open(p, 'w', encoding='utf-8').write(s)
print('T1/T2/T3 OK')
