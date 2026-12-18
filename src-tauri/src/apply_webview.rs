//! Embedded apply webview.
//!
//! Hosts a native child webview (WKWebView on macOS) inside the main window so
//! the ATS application page can be shown, scripted and filled from the app.
//! The frontend drives it through the `apply_*` commands below; page scripts
//! run via the host's evaluate call, so page CSP cannot block them.
//!
//! Google / Apple / Microsoft OAuth popups open as real related windows that
//! share the same browsing profile so "Sign in with Google" works and sessions
//! persist across launches (macOS >= 14).

use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::webview::{NewWindowResponse, PageLoadEvent};
use tauri::{
    AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewBuilder,
    WebviewUrl, WebviewWindowBuilder,
};

const LABEL: &str = "apply-view";
/// Prefix for OAuth popup window labels (`apply-oauth-1`, …).
const OAUTH_LABEL_PREFIX: &str = "apply-oauth-";
/// Stable id so ATS logins persist across launches (macOS >= 14).
const PROFILE_ID: [u8; 16] = *b"projectx-apply01";
const EVAL_TIMEOUT: Duration = Duration::from_secs(20);

/// Safari-like desktop UA. Google blocks default WKWebView UAs that omit
/// `Version/…` and `Safari/…` tokens ("This browser may not be secure").
const SAFARI_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) \
    AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15";

/// Id of the most recently opened apply webview. A stale panel (replaced by a
/// newer one) must not be able to close its successor's webview.
static CURRENT_VIEW: AtomicU64 = AtomicU64::new(0);
static OAUTH_SEQ: AtomicU64 = AtomicU64::new(0);

#[derive(Debug, Clone, Copy, Deserialize)]
pub struct Bounds {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Clone, Serialize)]
struct PageLoadPayload {
    url: String,
    finished: bool,
}

#[derive(Clone, Serialize)]
struct TitlePayload {
    title: String,
}

fn parse_http(url: &str) -> Result<Url, String> {
    let parsed: Url = url.parse().map_err(|e| format!("Invalid URL: {e}"))?;
    match parsed.scheme() {
        "http" | "https" => Ok(parsed),
        other => Err(format!("Unsupported URL scheme: {other}")),
    }
}

fn rect(b: Bounds) -> Rect {
    Rect {
        position: LogicalPosition::new(b.x, b.y).into(),
        size: LogicalSize::new(b.width.max(1.0), b.height.max(1.0)).into(),
    }
}

/// Hosts that must open as a real popup so OAuth can keep `window.opener`.
fn is_oauth_popup_url(url: &Url) -> bool {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    let path = url.path();
    if host == "accounts.google.com"
        || host == "account.google.com"
        || (host.ends_with(".google.com") && path.contains("oauth"))
        || host == "appleid.apple.com"
        || host == "login.microsoftonline.com"
        || host == "login.live.com"
        || host == "login.yahoo.com"
        || ((host == "www.facebook.com" || host == "facebook.com") && path.contains("login"))
    {
        return true;
    }
    // LinkedIn SSO / checkpoint flows that open as popups.
    if (host == "www.linkedin.com" || host == "linkedin.com")
        && (path.contains("/uas/") || path.contains("/checkpoint/") || path.contains("/oauth/"))
    {
        return true;
    }
    false
}

/// After OAuth, the popup often redirects back to the site that started login.
/// Closing then returns focus to the embedded apply view.
fn is_oauth_done_url(url: &Url) -> bool {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    if is_oauth_popup_url(url) {
        return false;
    }
    // about:blank during handoff — keep open.
    if url.scheme() == "about" {
        return false;
    }
    // Common return targets after Google / SSO.
    host.contains("linkedin.com")
        || host.contains("greenhouse.io")
        || host.contains("lever.co")
        || host.contains("ashbyhq.com")
        || host.contains("workable.com")
        || host.contains("smartrecruiters.com")
        || host.contains("myworkdayjobs.com")
        || host.contains("jobvite.com")
        || host.contains("icims.com")
        || host.contains("bamboohr.com")
}

fn close_oauth_popups(app: &AppHandle) {
    let labels: Vec<String> = app
        .webview_windows()
        .keys()
        .filter(|l| l.starts_with(OAUTH_LABEL_PREFIX))
        .cloned()
        .collect();
    for label in labels {
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.close();
        }
    }
}

fn close_existing(app: &AppHandle) {
    close_oauth_popups(app);
    if let Some(wv) = app.get_webview(LABEL) {
        let _ = wv.close();
    }
}

fn open_oauth_popup(
    app: &AppHandle,
    url: Url,
    features: tauri::webview::NewWindowFeatures,
) -> NewWindowResponse<tauri::Wry> {
    let seq = OAUTH_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let label = format!("{OAUTH_LABEL_PREFIX}{seq}");
    // about:blank + window_features: WKWebView loads the requested URL itself
    // and keeps opener linkage (same pattern as Tauri's built-in Allow handler).
    let blank: Url = "about:blank".parse().expect("about:blank");
    let mut builder = WebviewWindowBuilder::new(app, &label, WebviewUrl::External(blank))
        .title("Sign in")
        .inner_size(480.0, 640.0)
        .resizable(true)
        .user_agent(SAFARI_UA)
        .on_navigation(|u| matches!(u.scheme(), "http" | "https" | "about"));

    // window_features applies position/size and, on macOS, the opener's
    // WKWebViewConfiguration (required for related-webview OAuth).
    #[cfg(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    ))]
    {
        builder = builder.window_features(features);
    }
    #[cfg(not(any(
        target_os = "macos",
        windows,
        target_os = "linux",
        target_os = "dragonfly",
        target_os = "freebsd",
        target_os = "netbsd",
        target_os = "openbsd"
    )))]
    {
        let _ = features;
        let _ = url;
    }

    let close_app = app.clone();
    let close_label = label.clone();
    builder = builder.on_page_load(move |_wv, payload| {
        if !matches!(payload.event(), PageLoadEvent::Finished) {
            return;
        }
        let Ok(loaded) = Url::parse(&payload.url().to_string()) else {
            return;
        };
        if is_oauth_done_url(&loaded) {
            if let Some(w) = close_app.get_webview_window(&close_label) {
                let _ = w.close();
            }
        }
    });

    match builder.build() {
        Ok(window) => NewWindowResponse::Create { window },
        Err(err) => {
            eprintln!("Herald: OAuth popup failed ({err}); falling back to in-view navigate");
            if matches!(url.scheme(), "http" | "https") {
                if let Some(wv) = app.get_webview(LABEL) {
                    let _ = wv.navigate(url);
                }
            }
            NewWindowResponse::Deny
        }
    }
}

/// Open (or replace) the embedded apply webview at `bounds` (logical pixels,
/// relative to the main window's content area). Returns a token for
/// `apply_close`.
#[tauri::command]
pub async fn apply_open(app: AppHandle, url: String, bounds: Bounds) -> Result<u64, String> {
    let target = parse_http(&url)?;
    close_existing(&app);
    let window = app
        .get_window("main")
        .ok_or_else(|| "Main window not found".to_string())?;

    let load_app = app.clone();
    let title_app = app.clone();
    let new_window_app = app.clone();

    let builder = WebviewBuilder::new(LABEL, WebviewUrl::External(target))
        .profile_identifier(PROFILE_ID)
        .user_agent(SAFARI_UA)
        .on_navigation(|u| matches!(u.scheme(), "http" | "https" | "about"))
        .on_page_load(move |_wv, payload| {
            let _ = load_app.emit(
                "apply://page-load",
                PageLoadPayload {
                    url: payload.url().to_string(),
                    finished: matches!(payload.event(), PageLoadEvent::Finished),
                },
            );
        })
        .on_document_title_changed(move |_wv, title| {
            let _ = title_app.emit("apply://title", TitlePayload { title });
        })
        .on_new_window(move |url, features| {
            if !matches!(url.scheme(), "http" | "https") {
                return NewWindowResponse::Deny;
            }
            if is_oauth_popup_url(&url) {
                return open_oauth_popup(&new_window_app, url, features);
            }
            // ATS forms often open in a new tab — keep them in the apply pane.
            if let Some(wv) = new_window_app.get_webview(LABEL) {
                let _ = wv.navigate(url);
            }
            NewWindowResponse::Deny
        });

    window
        .add_child(
            builder,
            LogicalPosition::new(bounds.x, bounds.y),
            LogicalSize::new(bounds.width.max(1.0), bounds.height.max(1.0)),
        )
        .map_err(|e| format!("Couldn't open the embedded browser: {e}"))?;
    Ok(CURRENT_VIEW.fetch_add(1, Ordering::SeqCst) + 1)
}

/// Reposition / resize the webview to follow its placeholder in the UI.
#[tauri::command]
pub async fn apply_set_bounds(app: AppHandle, bounds: Bounds) -> Result<(), String> {
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    wv.set_bounds(rect(bounds)).map_err(|e| e.to_string())
}

/// Show or hide the webview (a native overlay cannot sit under React modals).
#[tauri::command]
pub async fn apply_set_visible(app: AppHandle, visible: bool) -> Result<(), String> {
    let Some(wv) = app.get_webview(LABEL) else {
        return Ok(());
    };
    if visible {
        wv.show().map_err(|e| e.to_string())
    } else {
        wv.hide().map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub async fn apply_navigate(app: AppHandle, url: String) -> Result<(), String> {
    let target = parse_http(&url)?;
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    wv.navigate(target).map_err(|e| e.to_string())
}

/// Current URL of the webview, if open.
#[tauri::command]
pub async fn apply_url(app: AppHandle) -> Result<Option<String>, String> {
    match app.get_webview(LABEL) {
        Some(wv) => wv.url().map(|u| Some(u.to_string())).map_err(|e| e.to_string()),
        None => Ok(None),
    }
}

/// Evaluate `script` in the page and return the JSON-serialized result.
///
/// The script must complete synchronously (a returned Promise is not awaited).
/// An empty string means the evaluation produced no value (error or mid-
/// navigation); callers wrap scripts so failures are reported explicitly.
#[tauri::command]
pub async fn apply_eval(app: AppHandle, script: String) -> Result<String, String> {
    let wv = app
        .get_webview(LABEL)
        .ok_or_else(|| "No apply webview".to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let (tx, rx) = mpsc::channel();
        wv.eval_with_callback(script, move |result| {
            let _ = tx.send(result);
        })
        .map_err(|e| e.to_string())?;
        rx.recv_timeout(EVAL_TIMEOUT).map_err(|e| match e {
            // WKWebView drops scripts (and their callbacks) queued before the first
            // navigation commits; callers retry once the page has loaded.
            mpsc::RecvTimeoutError::Disconnected => "The page isn't ready yet".to_string(),
            mpsc::RecvTimeoutError::Timeout => "Timed out waiting for the page".to_string(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Close the apply webview. With a `token`, only closes it if that token still
/// identifies the current webview (a newer one may have replaced it).
#[tauri::command]
pub async fn apply_close(app: AppHandle, token: Option<u64>) -> Result<(), String> {
    if let Some(t) = token {
        if t != CURRENT_VIEW.load(Ordering::SeqCst) {
            return Ok(());
        }
    }
    close_existing(&app);
    Ok(())
}

/// Wipe the persistent Apply browsing profile (cookies / localStorage).
/// Closes the apply webview and OAuth popups first so the store can be removed.
#[tauri::command]
pub async fn apply_clear_profile(app: AppHandle) -> Result<(), String> {
    close_existing(&app);
    // Give WKWebView a beat to release the data store before deletion.
    tauri::async_runtime::spawn_blocking(|| {
        std::thread::sleep(Duration::from_millis(200));
    })
    .await
    .map_err(|e| e.to_string())?;
    #[cfg(any(target_os = "macos", target_os = "ios", windows))]
    {
        app.remove_profile(PROFILE_ID)
            .await
            .map_err(|e| format!("Couldn't clear apply browser data: {e}"))?;
    }
    Ok(())
}
