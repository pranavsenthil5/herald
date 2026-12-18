mod apply_webview;
#[cfg(target_os = "macos")]
mod background_service;
#[cfg(target_os = "macos")]
mod menu_bar;

use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::Manager;

struct BridgeProcess(Mutex<Option<Child>>);

fn bridge_script(app: &tauri::AppHandle) -> Option<PathBuf> {
    let mut candidates = Vec::new();

    // Packaged: resources/runtime/bridge/server.mjs (see scripts/prepare-bundle.mjs)
    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("runtime/bridge/server.mjs"));
        candidates.push(resource_dir.join("resources/runtime/bridge/server.mjs"));
        candidates.push(resource_dir.join("bridge/server.mjs"));
    }

    // Dev: next to the Vite project
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("../bridge/server.mjs"));
        candidates.push(cwd.join("bridge/server.mjs"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("bridge/server.mjs"));
            candidates.push(dir.join("../bridge/server.mjs"));
            candidates.push(dir.join("../../bridge/server.mjs"));
            candidates.push(dir.join("../Resources/runtime/bridge/server.mjs"));
        }
    }

    candidates.into_iter().find(|p| p.exists())
}

fn should_spawn_bridge() -> bool {
    if let Ok(v) = std::env::var("HERALD_SPAWN_BRIDGE") {
        return v == "1";
    }
    if let Ok(v) = std::env::var("PROJECT_X_SPAWN_BRIDGE") {
        return v == "1";
    }
    // Packaged release builds spawn the bridge by default (bundled Node preferred).
    !cfg!(debug_assertions)
}

fn env_node_override() -> Option<PathBuf> {
    for key in ["HERALD_NODE_BIN", "PROJECT_X_NODE_BIN"] {
        if let Ok(value) = std::env::var(key) {
            let trimmed = value.trim();
            if !trimmed.is_empty() {
                return Some(PathBuf::from(trimmed));
            }
        }
    }
    None
}

/// Packaged: resources/runtime/node/bin/node (see scripts/prepare-bundle.mjs).
fn bundled_node_candidates(app: &tauri::AppHandle) -> Vec<PathBuf> {
    let mut candidates = Vec::new();

    if let Ok(resource_dir) = app.path().resource_dir() {
        candidates.push(resource_dir.join("runtime/node/bin/node"));
        candidates.push(resource_dir.join("resources/runtime/node/bin/node"));
        candidates.push(resource_dir.join("node/bin/node"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("../Resources/runtime/node/bin/node"));
            candidates.push(dir.join("runtime/node/bin/node"));
        }
    }

    candidates
}

/// Prefer bundled Node, then system installs. Finder-launched apps have a short
/// PATH and do not load nvm from `.zshrc`.
fn resolve_node_bin(app: &tauri::AppHandle) -> PathBuf {
    if let Some(override_path) = env_node_override() {
        return override_path;
    }

    for path in bundled_node_candidates(app) {
        if node_meets_minimum(&path) {
            return path;
        }
    }

    const ABSOLUTE: &[&str] = &[
        "/opt/homebrew/bin/node",
        "/usr/local/bin/node",
        "/usr/bin/node",
    ];
    for candidate in ABSOLUTE {
        let path = PathBuf::from(candidate);
        if node_meets_minimum(&path) {
            return path;
        }
    }

    if let Ok(path_env) = std::env::var("PATH") {
        for dir in path_env.split(':') {
            if dir.is_empty() {
                continue;
            }
            let path = Path::new(dir).join("node");
            if node_meets_minimum(&path) {
                return path;
            }
        }
    }

    if let Some(path) = node_from_version_managers() {
        return path;
    }

    if let Some(from_shell) = node_from_login_shell() {
        return from_shell;
    }

    PathBuf::from("node")
}

/// Node 22.13+ (or 23+) — matches `bridge/deps.mjs`.
fn node_meets_minimum(path: &Path) -> bool {
    if !path.is_file() {
        return false;
    }
    let Ok(output) = Command::new(path)
        .arg("-p")
        .arg("process.versions.node")
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output()
    else {
        return false;
    };
    if !output.status.success() {
        return false;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    version_at_least(text.trim(), 22, 13)
}

fn version_at_least(version: &str, min_major: u32, min_minor: u32) -> bool {
    let mut parts = version.split('.');
    let major = parts.next().and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|n| n.parse::<u32>().ok()).unwrap_or(0);
    major > min_major || (major == min_major && minor >= min_minor) || major >= 23
}

fn node_from_version_managers() -> Option<PathBuf> {
    let home = PathBuf::from(std::env::var_os("HOME")?);
    let mut candidates = Vec::new();

    // nvm: prefer the default alias, then the newest install that meets the minimum.
    let nvm = home.join(".nvm");
    if let Ok(alias) = std::fs::read_to_string(nvm.join("alias/default")) {
        let alias = alias.trim();
        if !alias.is_empty() && !alias.contains('/') {
            let name = if alias.starts_with('v') {
                alias.to_string()
            } else {
                format!("v{alias}")
            };
            candidates.push(nvm.join("versions/node").join(name).join("bin/node"));
        }
    }
    if let Ok(entries) = std::fs::read_dir(nvm.join("versions/node")) {
        let mut installs: Vec<PathBuf> = entries
            .flatten()
            .map(|entry| entry.path().join("bin/node"))
            .filter(|path| path.is_file())
            .collect();
        installs.sort();
        installs.reverse();
        candidates.extend(installs);
    }

    // fnm, Volta, asdf
    candidates.push(
        home.join(".local/share/fnm/aliases/default/bin/node"),
    );
    candidates.push(
        home.join("Library/Application Support/fnm/aliases/default/bin/node"),
    );
    candidates.push(home.join(".volta/bin/node"));
    candidates.push(home.join(".asdf/shims/node"));

    candidates.into_iter().find(|path| node_meets_minimum(path))
}

/// `.zshrc` (where nvm usually lives) loads for interactive shells only.
fn node_from_login_shell() -> Option<PathBuf> {
    let mut child = Command::new("/bin/zsh")
        .args(["-lic", "command -v node"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .ok()?;

    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                if !status.success() {
                    return None;
                }
                let mut out = String::new();
                if let Some(mut stdout) = child.stdout.take() {
                    let _ = stdout.read_to_string(&mut out);
                }
                return out.lines().rev().find_map(|line| {
                    let trimmed = line.trim();
                    let path = PathBuf::from(trimmed);
                    (trimmed.starts_with('/') && node_meets_minimum(&path)).then_some(path)
                });
            }
            Ok(None) => {
                if start.elapsed() > Duration::from_secs(4) {
                    let _ = child.kill();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(50));
            }
            Err(_) => return None,
        }
    }
}

fn start_bridge(app: &tauri::AppHandle) {
    let Some(script) = bridge_script(app) else {
        eprintln!("Herald: bridge/server.mjs not found; start it with npm run bridge");
        return;
    };
    let node = resolve_node_bin(app);
    let mut cmd = Command::new(&node);
    cmd.arg(&script)
        .stdout(Stdio::inherit())
        .stderr(Stdio::inherit());
    // Ensure Node can resolve deps when running from bundled resources.
    if let Some(parent) = script.parent().and_then(|p| p.parent()) {
        // runtime/ when script is runtime/bridge/server.mjs
        cmd.current_dir(parent);
        let node_path = parent.join("node_modules");
        if node_path.exists() {
            let existing = std::env::var("NODE_PATH").unwrap_or_default();
            let merged = if existing.is_empty() {
                node_path.display().to_string()
            } else {
                format!("{}{}{}", node_path.display(), std::path::MAIN_SEPARATOR, existing)
            };
            cmd.env("NODE_PATH", merged);
        }
    }
    match cmd.spawn() {
        Ok(child) => {
            if let Ok(mut slot) = app.state::<BridgeProcess>().0.lock() {
                *slot = Some(child);
            }
            eprintln!(
                "Herald: started bridge with {} at {}",
                node.display(),
                script.display()
            );
        }
        Err(err) => {
            let hint = if bundled_node_candidates(app)
                .iter()
                .any(|p| p.exists())
            {
                "bundled Node failed to launch"
            } else {
                "set HERALD_NODE_BIN or install Node.js 22.13+"
            };
            eprintln!(
                "Herald: failed to start bridge via {} ({hint}): {err}",
                node.display()
            );
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.manage(menu_bar::PendingAction::default());

    builder
        .plugin(tauri_plugin_opener::init())
        .manage(BridgeProcess(Mutex::new(None)))
        .invoke_handler(tauri::generate_handler![
            apply_webview::apply_open,
            apply_webview::apply_set_bounds,
            apply_webview::apply_set_visible,
            apply_webview::apply_navigate,
            apply_webview::apply_url,
            apply_webview::apply_eval,
            apply_webview::apply_close,
            apply_webview::apply_clear_profile,
            #[cfg(target_os = "macos")]
            menu_bar::take_menu_bar_action,
        ])
        .setup(|app| {
            #[cfg(target_os = "macos")]
            {
                let mut background_available = None;
                if should_spawn_bridge() {
                    let runtime = bundled_node_candidates(app.handle())
                        .into_iter()
                        .filter_map(|node| node.parent()?.parent()?.parent().map(Path::to_path_buf))
                        .find(|path| {
                            path.join("node/bin/node").is_file()
                                && path.join("bridge/server.mjs").is_file()
                        });
                    if let Some(runtime) = runtime.filter(|_| !cfg!(debug_assertions)) {
                        let node_override = env_node_override();
                        background_available = Some(
                            match background_service::start(&runtime, node_override.as_deref()) {
                                Ok(()) => true,
                                Err(err) => {
                                    eprintln!("Herald: background service failed to start: {err}");
                                    false
                                }
                            },
                        );
                    }
                    if background_available != Some(true) {
                        start_bridge(app.handle());
                    }
                }
                if let Err(err) = menu_bar::setup(app.handle(), background_available) {
                    eprintln!("Herald: menu bar setup failed: {err}");
                }
            }
            #[cfg(not(target_os = "macos"))]
            if should_spawn_bridge() {
                start_bridge(app.handle());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            #[cfg(target_os = "macos")]
            if let tauri::WindowEvent::CloseRequested { api, .. } = event
                && window.label() == "main"
                && window.app_handle().tray_by_id("herald-menu").is_some()
            {
                api.prevent_close();
                let _ = window.hide();
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (window, event);
        })
        .on_menu_event(|app, event| {
            #[cfg(target_os = "macos")]
            if event.id().as_ref() == menu_bar::DESKTOP_QUIT
                && let Err(err) = menu_bar::quit_desktop(app)
            {
                eprintln!("Herald: could not quit the desktop window: {err}");
            }
            #[cfg(not(target_os = "macos"))]
            let _ = (app, event);
        })
        .build(tauri::generate_context!())
        .expect("error while building Herald")
        .run(|app, event| match event {
            #[cfg(target_os = "macos")]
            tauri::RunEvent::Reopen {
                has_visible_windows: false,
                ..
            } => {
                if let Err(err) = menu_bar::show_main(app) {
                    eprintln!("Herald: could not reopen the desktop window: {err}");
                }
            }
            #[cfg(target_os = "macos")]
            tauri::RunEvent::ExitRequested { code: None, api, .. }
                if app.tray_by_id("herald-menu").is_some() =>
            {
                // Destroying the last desktop window must leave the menu bar host alive.
                api.prevent_exit();
            }
            tauri::RunEvent::Exit => {
                if let Ok(mut slot) = app.state::<BridgeProcess>().0.lock()
                    && let Some(mut child) = slot.take()
                {
                    #[cfg(target_os = "macos")]
                    {
                        // Let the fallback bridge cancel its active scan before exiting.
                        if unsafe { libc::kill(child.id() as libc::pid_t, libc::SIGTERM) } == 0 {
                            let deadline = Instant::now() + Duration::from_secs(2);
                            while Instant::now() < deadline {
                                if matches!(child.try_wait(), Ok(Some(_))) {
                                    return;
                                }
                                std::thread::sleep(Duration::from_millis(50));
                            }
                        }
                    }
                    let _ = child.kill();
                    let _ = child.wait();
                }
            }
            _ => {}
        });
}
