//! The desktop app. The window shows the person's own dashboard (hosted or
//! self-hosted) and the app adds what a browser tab can't: pick a dashboard and come
//! back to it, and alerts as system notifications with the unseen count on the tray.
//!
//! Security: the dashboard's pages are a remote site. capabilities/default.json covers
//! only the app's own pages; once someone connects, the dashboard's origin is given the
//! commands in `dashboard.rs` and nothing else, and each checks the caller is the
//! dashboard open now.

/// The product's name, from apps/desktop/product.json (set in build.rs), so a rename
/// is one change.
pub const NAME: &str = env!("PRODUCT_NAME");

pub mod address;
pub mod awake;
pub mod backups;
pub mod browser;
pub mod closing;
pub mod cloudflare_login;
pub mod dashboard;
pub mod exports;
pub mod links;
pub mod logs;
pub mod machine;
pub mod r2;
pub mod saved;
pub mod sources;
pub mod stack;
pub mod tunnel;
pub mod updates;
pub mod uploads;
pub mod watches;

use std::sync::Mutex;

use tauri::ipc::CapabilityBuilder;
#[cfg(target_os = "macos")]
use tauri::menu::Submenu;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::webview::NewWindowResponse;
use tauri::{
    AppHandle, Manager, State, Url, UserAttentionType, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const MAIN: &str = "main";
const SWITCH: &str = "switch-server";
const RELOAD: &str = "reload";
const SHOW: &str = "show";
const KEEP_AWAKE: &str = "keep-awake";
const OPEN_AT_LOGIN: &str = "open-at-login";
const BACK_UP: &str = "back-up";
const SHOW_BACKUPS: &str = "show-backups";
const SHOW_LOG: &str = "show-log";
const UPDATE: &str = "update";
const CHECK_UPDATES: &str = "check-updates";
const KEEP_RUNNING: &str = "keep-running";
/// Opening at sign-in starts the app in the tray, without the window.
const HIDDEN: &str = "--hidden";
const TRAY: &str = "tray";

/// Where the app's own pages live (differs by platform), and the dashboard now open.
struct Places {
    home: Url,
    current: Mutex<Option<Url>>,
}

fn store(app: &AppHandle) -> Result<saved::Store, String> {
    let folder = app
        .path()
        .app_config_dir()
        .map_err(|_| format!("{NAME} couldn't find its settings folder."))?;
    Ok(saved::Store::new(&folder))
}

#[tauri::command]
fn saved_servers(app: AppHandle) -> Result<Vec<saved::Saved>, String> {
    Ok(store(&app)?.list())
}

#[tauri::command]
fn forget_server(app: AppHandle, address: String) -> Result<Vec<saved::Saved>, String> {
    store(&app)?.forget(&address)
}

/// Checks the address answers as the dashboard, remembers it and shows it in the window.
#[tauri::command]
async fn open_server(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    address: String,
) -> Result<(), String> {
    let url = address::normalize(&address)?;
    address::check(&url).await?;
    store(&app)?.opened(url.as_str(), &address::display(&url))?;
    *places.current.lock().unwrap() = Some(url.clone());
    allow_dashboard(&app, &url);
    window
        .navigate(url)
        .map_err(|_| format!("{NAME} couldn't open that page."))
}

/// Gives the dashboard's pages the two commands in `dashboard::COMMANDS`. Adding the same
/// dashboard again is refused by Tauri as a repeat, which is fine.
fn allow_dashboard(app: &AppHandle, dashboard_url: &Url) {
    let mut capability = CapabilityBuilder::new(dashboard::capability_id(dashboard_url))
        .remote(dashboard::remote_pattern(dashboard_url))
        .local(false)
        .window(MAIN);
    for permission in dashboard::COMMANDS {
        capability = capability.permission(permission);
    }
    let _ = app.add_capability(capability);
}

/// Refuses anything but the dashboard open now, even if it once had the commands.
fn from_dashboard(window: &WebviewWindow, places: &Places) -> Result<(), String> {
    let caller = window.url().map_err(|_| "Unknown page.".to_string())?;
    let current = places.current.lock().unwrap().clone();
    if dashboard::is_current(&caller, current.as_ref()) {
        Ok(())
    } else {
        Err("Only the open dashboard can do that.".into())
    }
}

/// Shows an alert as a system notification, unless the window is in front (the page
/// shows it itself then). Returns whether it was shown.
#[tauri::command]
fn notify(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    title: String,
    body: String,
) -> Result<bool, String> {
    from_dashboard(&window, &places)?;
    if window.is_focused().unwrap_or(false) && window.is_visible().unwrap_or(false) {
        return Ok(false);
    }
    // Notifications switched off for the app, or no notification service (some Linux
    // desktops): the page's own notice and the unseen count still show.
    let shown = app
        .notification()
        .builder()
        .title(dashboard::clip(&title, 80))
        .body(dashboard::clip(&body, 240))
        .show()
        .is_ok();
    let _ = window.request_user_attention(Some(UserAttentionType::Informational));
    Ok(shown)
}

/// Puts the number of unseen alerts on the tray and the Dock or taskbar.
#[tauri::command]
fn set_unseen(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    count: u32,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let _ = window.set_badge_count(dashboard::badge(count));
    if let Some(tray) = app.tray_by_id(TRAY) {
        let _ = tray.set_tooltip(Some(dashboard::tray_text(count)));
    }
    Ok(())
}

/// Where "Open in your editor" saves: a folder named after the app in the person's Videos
/// folder (or Documents, or home, on a computer without one).
fn exports_folder(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let paths = app.path();
    let base = paths
        .video_dir()
        .or_else(|_| paths.document_dir())
        .or_else(|_| paths.home_dir())
        .map_err(|_| "There is no folder to save into.".to_string())?;
    Ok(base.join(NAME))
}

/// Saves a run's files for an editor into one folder of their own, and says where.
#[tauri::command]
async fn save_export(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    folder: String,
    files: Vec<exports::TextFile>,
    downloads: Vec<exports::Download>,
) -> Result<exports::Saved, String> {
    from_dashboard(&window, &places)?;
    exports::save(&exports_folder(&app)?, &folder, &files, &downloads).await
}

/// A path the dashboard names, only when it is one the app saved.
fn saved_path(app: &AppHandle, path: &str) -> Result<std::path::PathBuf, String> {
    let path = std::path::PathBuf::from(path);
    if exports::is_inside(&exports_folder(app)?, &path) && path.exists() {
        Ok(path)
    } else {
        Err("Only files the app saved can be opened.".into())
    }
}

/// Opens a saved timeline in the editor the computer opens that kind of file with.
#[tauri::command]
fn open_export(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    path: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let path = saved_path(&app, &path)?;
    app.opener()
        .open_path(path.display().to_string(), None::<&str>)
        .map_err(|_| "No app on this computer opens that file.".into())
}

/// Shows a saved file in its folder (Finder, Explorer or the file manager).
#[tauri::command]
fn show_export(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    path: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let path = saved_path(&app, &path)?;
    app.opener()
        .reveal_item_in_dir(path)
        .map_err(|error| error.to_string())
}

fn uploads_store(app: &AppHandle) -> Result<uploads::Store, String> {
    let folder = app
        .path()
        .app_config_dir()
        .map_err(|_| format!("{NAME} couldn't find its settings folder."))?;
    Ok(uploads::Store::new(&folder))
}

/// The origin of the dashboard open now, which an upload is written down under.
fn current_dashboard(places: &Places) -> Result<String, String> {
    places
        .current
        .lock()
        .unwrap()
        .as_ref()
        .map(|url| url.origin().ascii_serialization() + "/")
        .ok_or_else(|| "No dashboard is open.".to_string())
}

/// Opens the computer's own file picker and says what was chosen. Only files chosen here
/// can be read and sent.
#[tauri::command]
async fn choose_files(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    allowed: State<'_, uploads::Allowed>,
) -> Result<Vec<uploads::Chosen>, String> {
    from_dashboard(&window, &places)?;
    let picked = app
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_files()
        .unwrap_or_default();
    Ok(picked
        .into_iter()
        .filter_map(|picked| picked.into_path().ok())
        .filter_map(|path| {
            let chosen = uploads::describe(&path)?;
            allowed.allow(&path);
            Some(chosen)
        })
        .collect())
}

/// Sends a small chosen file whole to the link the dashboard signed.
#[tauri::command]
async fn send_file(
    window: WebviewWindow,
    places: State<'_, Places>,
    allowed: State<'_, uploads::Allowed>,
    path: String,
    url: String,
    content_type: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let path = std::path::PathBuf::from(path);
    if !allowed.contains(&path) {
        return Err("Only files chosen in the app can be sent.".into());
    }
    let size = std::fs::metadata(&path)
        .map_err(|error| error.to_string())?
        .len();
    log::info!("upload start: {} ({size} bytes, one piece)", path.display());
    uploads::put_range(
        &uploads::client()?,
        &path,
        0,
        size,
        &url,
        Some(&content_type),
    )
    .await
    .map(|_| log::info!("upload sent: {}", path.display()))
    .inspect_err(|error| {
        log::error!(
            "upload failed: {} to {}: {error}",
            path.display(),
            logs::without_query(&url)
        )
    })
}

/// Writes down an upload going up in parts (or finds it again, to carry on) and says
/// which parts the bucket already has.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn begin_upload(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    allowed: State<'_, uploads::Allowed>,
    upload_id: String,
    path: String,
    plan: uploads::Plan,
) -> Result<uploads::Pending, String> {
    from_dashboard(&window, &places)?;
    let store = uploads_store(&app)?;
    let dashboard = current_dashboard(&places)?;
    if let Some(pending) = store.get(&upload_id) {
        if pending.dashboard != dashboard || pending.path != path {
            return Err("That upload belongs elsewhere.".into());
        }
        log::info!(
            "upload {upload_id} carries on: {} ({} of {} parts already in)",
            pending.path,
            pending.parts.len(),
            pending.plan.part_count
        );
        return Ok(pending);
    }
    let file = std::path::PathBuf::from(&path);
    if !allowed.contains(&file) {
        return Err("Only files chosen in the app can be sent.".into());
    }
    let chosen = uploads::describe(&file).ok_or("That file is no longer there.")?;
    let pending = uploads::Pending {
        upload_id,
        dashboard,
        path,
        name: chosen.name,
        size: chosen.size,
        content_type: chosen.content_type,
        plan,
        parts: vec![],
    };
    store.begin(pending.clone())?;
    log::info!(
        "upload {} start: {} ({} bytes, {} parts)",
        pending.upload_id,
        pending.path,
        pending.size,
        pending.plan.part_count
    );
    Ok(pending)
}

/// Sends one part of an upload written down by `begin_upload`, read from its file, and
/// writes down the ETag the bucket answered with.
#[tauri::command]
async fn send_part(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    upload_id: String,
    part_number: u32,
    url: String,
) -> Result<Option<String>, String> {
    from_dashboard(&window, &places)?;
    let store = uploads_store(&app)?;
    let pending = store
        .get(&upload_id)
        .filter(|pending| Ok(&pending.dashboard) == current_dashboard(&places).as_ref())
        .ok_or("That upload isn't going up from this computer.")?;
    let (start, end) = uploads::part_range(pending.plan, pending.size, part_number)
        .ok_or("That part is outside the file.")?;
    let path = std::path::PathBuf::from(&pending.path);
    let etag = uploads::put_range(&uploads::client()?, &path, start, end, &url, None)
        .await
        .inspect_err(|error| {
            log::warn!("upload {upload_id} part {part_number} failed: {error}");
        })?;
    match &etag {
        Some(_) => log::info!("upload {upload_id} part {part_number} sent"),
        None => log::error!("upload {upload_id} part {part_number}: the bucket hid its ETag"),
    }
    if let Some(etag) = &etag {
        store.sent(
            &upload_id,
            uploads::SentPart {
                part_number,
                etag: etag.clone(),
            },
        )?;
    }
    Ok(etag)
}

/// The open dashboard's uploads that stopped part way, to carry on from.
#[tauri::command]
fn stopped_uploads(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<Vec<uploads::Pending>, String> {
    from_dashboard(&window, &places)?;
    Ok(uploads_store(&app)?.stopped(&current_dashboard(&places)?))
}

/// Forgets an upload: it finished, or the person dropped it.
#[tauri::command]
fn forget_upload(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    upload_id: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let store = uploads_store(&app)?;
    let dashboard = current_dashboard(&places)?;
    match store.get(&upload_id) {
        Some(pending) if pending.dashboard != dashboard => {
            Err("That upload belongs elsewhere.".into())
        }
        _ => {
            log::info!("upload {upload_id} forgotten");
            store.forget(&upload_id)
        }
    }
}

/// Writes a line from the dashboard's own upload steps (starting, joining the parts,
/// marking it ready) into the app's log file, next to what the app did.
#[tauri::command]
fn write_log(
    window: WebviewWindow,
    places: State<'_, Places>,
    level: String,
    message: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    let (level, line) = logs::page_line(&level, &message);
    log::log!(target: "dashboard", level, "{line}");
    Ok(())
}

/// Folders chosen in the app's folder picker this session.
#[derive(Default)]
struct ChosenFolders(uploads::Allowed);

fn watches_store(app: &AppHandle) -> Result<watches::Store, String> {
    let folder = app
        .path()
        .app_config_dir()
        .map_err(|_| format!("{NAME} couldn't find its settings folder."))?;
    Ok(watches::Store::new(&folder))
}

/// A watch as the dashboard sees it: without the list of files already known.
fn shown(mut watch: watches::Watch) -> watches::Watch {
    watch.known.clear();
    watch
}

/// Opens the computer's own folder picker. Null when nothing was chosen.
#[tauri::command]
async fn choose_folder(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    chosen: State<'_, ChosenFolders>,
) -> Result<Option<String>, String> {
    from_dashboard(&window, &places)?;
    let Some(picked) = app
        .dialog()
        .file()
        .set_parent(&window)
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|error| error.to_string())?;
    chosen.0.allow(&path);
    Ok(Some(path.display().to_string()))
}

/// Has a folder on this computer feed an automation's folder in the team's storage.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn watch_folder(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    chosen: State<'_, ChosenFolders>,
    organization_id: String,
    automation_id: String,
    automation_name: String,
    prefix: String,
    folder: String,
) -> Result<watches::Watch, String> {
    from_dashboard(&window, &places)?;
    let dashboard = current_dashboard(&places)?;
    let store = watches_store(&app)?;
    let already = store
        .get(&dashboard, &automation_id)
        .is_some_and(|watch| watch.folder == folder);
    if !already && !chosen.0.contains(std::path::Path::new(&folder)) {
        return Err("Only folders chosen in the app can be watched.".into());
    }
    if !std::path::Path::new(&folder).is_dir() {
        return Err("That folder is no longer there.".into());
    }
    store
        .set(watches::Watch {
            automation_id,
            automation_name,
            organization_id,
            prefix,
            folder,
            dashboard,
            known: vec![],
            source_id: None,
            source: None,
            download_online: false,
        })
        .map(shown)
}

/// The open dashboard's watched folders.
#[tauri::command]
fn watched_folders(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<Vec<watches::Watch>, String> {
    from_dashboard(&window, &places)?;
    Ok(watches_store(&app)?
        .list(&current_dashboard(&places)?)
        .into_iter()
        .map(shown)
        .collect())
}

#[tauri::command]
fn unwatch_folder(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    automation_id: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    watches_store(&app)?.remove(&current_dashboard(&places)?, &automation_id)
}

/// Files that landed in an automation's watched folder and are ready to send. Each may
/// then be sent like a file chosen in the picker.
#[tauri::command]
fn landed_files(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    allowed: State<'_, uploads::Allowed>,
    automation_id: String,
) -> Result<Vec<watches::Landed>, String> {
    from_dashboard(&window, &places)?;
    let Some(watch) = watches_store(&app)?.get(&current_dashboard(&places)?, &automation_id) else {
        return Ok(vec![]);
    };
    let landed = watches::landed(&watch, std::time::SystemTime::now());
    for file in &landed {
        allowed.allow(std::path::Path::new(&file.path));
    }
    Ok(landed)
}

/// Writes down a landed file as sent, so it is never sent again.
#[tauri::command]
fn landed_sent(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    automation_id: String,
    path: String,
) -> Result<(), String> {
    from_dashboard(&window, &places)?;
    watches_store(&app)?.sent(
        &current_dashboard(&places)?,
        &automation_id,
        std::path::Path::new(&path),
    )
}

/// The folders other apps on this computer save to, as sources.rs finds them.
fn found_here(app: &AppHandle) -> Vec<sources::Found> {
    let paths = app.path();
    let Ok(home) = paths.home_dir() else {
        return vec![];
    };
    sources::find(&sources::Places::of_this_computer(
        home,
        paths.document_dir().ok(),
        paths.video_dir().ok(),
        paths.download_dir().ok(),
        paths.config_dir().ok(),
        paths.local_data_dir().ok(),
    ))
}

/// A source by its id: one found on this computer, or "other", any folder the person picks.
fn source_here(app: &AppHandle, source_id: &str) -> Option<sources::Found> {
    if source_id == sources::OTHER {
        let home = app.path().home_dir().ok()?;
        return Some(sources::other(&home));
    }
    found_here(app).into_iter().find(|one| one.id == source_id)
}

/// The key a source's watch is kept under: one per source folder, or one per folder picked
/// inside a synced drive.
fn source_key(found: &sources::Found, folder: &str) -> String {
    match found.kind {
        sources::Kind::Folder => format!("source:{}", found.id),
        sources::Kind::Drive => format!("source:{}:{folder}", found.id),
    }
}

/// What the Library lists under From This Computer.
#[tauri::command]
fn found_sources(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<Vec<sources::Found>, String> {
    from_dashboard(&window, &places)?;
    Ok(found_here(&app))
}

/// Opens the folder picker inside a synced drive (Google Drive, OneDrive, Dropbox, iCloud).
/// Null when nothing was chosen; refused when the folder is outside that drive.
#[tauri::command]
async fn choose_source_folder(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    chosen: State<'_, ChosenFolders>,
    source_id: String,
) -> Result<Option<String>, String> {
    from_dashboard(&window, &places)?;
    let Some(found) = source_here(&app, &source_id) else {
        return Err("That folder is no longer on this computer.".into());
    };
    let root = std::path::PathBuf::from(&found.path);
    let Some(picked) = app
        .dialog()
        .file()
        .set_parent(&window)
        .set_directory(&root)
        .blocking_pick_folder()
    else {
        return Ok(None);
    };
    let path = picked.into_path().map_err(|error| error.to_string())?;
    if found.id != sources::OTHER && !sources::inside(&path, &root) {
        return Err(format!("Pick a folder inside {}.", found.name));
    }
    chosen.0.allow(&path);
    Ok(Some(path.display().to_string()))
}

/// Starts bringing in a source's new files: the whole folder for a Folder source, or a
/// folder picked inside a synced drive. Files already there are left alone. Called again,
/// it changes whether online-only files are downloaded.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn watch_source(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    chosen: State<'_, ChosenFolders>,
    organization_id: String,
    source_id: String,
    folder: Option<String>,
    download_online: bool,
) -> Result<watches::Watch, String> {
    from_dashboard(&window, &places)?;
    let dashboard = current_dashboard(&places)?;
    let Some(found) = source_here(&app, &source_id) else {
        return Err("That folder is no longer on this computer.".into());
    };
    let store = watches_store(&app)?;
    let folder = match found.kind {
        sources::Kind::Folder => found.path.clone(),
        sources::Kind::Drive => {
            let Some(folder) = folder else {
                return Err(format!("Pick a folder inside {} first.", found.name));
            };
            let path = std::path::Path::new(&folder);
            let already = store
                .get(&dashboard, &source_key(&found, &folder))
                .is_some();
            if !already && !chosen.0.contains(path) {
                return Err("Only folders chosen in the app can be watched.".into());
            }
            if found.id != sources::OTHER
                && !sources::inside(path, std::path::Path::new(&found.path))
            {
                return Err(format!("Pick a folder inside {}.", found.name));
            }
            folder
        }
    };
    if !std::path::Path::new(&folder).is_dir() {
        return Err("That folder is no longer there.".into());
    }
    store
        .set(watches::Watch {
            automation_id: source_key(&found, &folder),
            automation_name: found.name.clone(),
            organization_id,
            prefix: String::new(),
            folder,
            dashboard,
            known: vec![],
            source_id: Some(found.id.clone()),
            source: Some(found.name.clone()),
            download_online,
        })
        .map(shown)
}

/// Whether opening the app again should bring its window forward. The copy started at sign-in
/// (with `--hidden`) stays in the tray, as the first one would have.
pub fn second_launch_shows(args: &[String]) -> bool {
    !args.iter().any(|arg| arg == HIDDEN)
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

/// The tray's menu. Once the stack has started on this computer it also has the two
/// switches for running it here.
fn tray_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let show = MenuItem::with_id(app, SHOW, format!("Open {NAME}"), true, None::<&str>)?;
    let switch = MenuItem::with_id(app, SWITCH, format!("Switch {NAME}…"), true, None::<&str>)?;
    let check = MenuItem::with_id(
        app,
        CHECK_UPDATES,
        format!("Check for updates (version {})", app.package_info().version),
        true,
        None::<&str>,
    )?;
    let quit = PredefinedMenuItem::quit(app, Some(&format!("Quit {NAME}")))?;
    let menu = Menu::with_items(app, &[&show, &switch])?;
    if let Some(version) = app.state::<updates::Ready>().version() {
        menu.insert(
            &MenuItem::with_id(
                app,
                UPDATE,
                updates::restart_label(&version),
                true,
                None::<&str>,
            )?,
            0,
        )?;
    }
    if let Some(prefs) = stack_folder(app)
        .ok()
        .and_then(|folder| awake::load(&folder))
    {
        menu.append(&PredefinedMenuItem::separator(app)?)?;
        menu.append(&CheckMenuItem::with_id(
            app,
            KEEP_AWAKE,
            "Keep this computer awake",
            true,
            prefs.keep_awake,
            None::<&str>,
        )?)?;
        menu.append(&CheckMenuItem::with_id(
            app,
            OPEN_AT_LOGIN,
            format!("Open {NAME} when I sign in"),
            true,
            prefs.open_at_login,
            None::<&str>,
        )?)?;
        menu.append(&MenuItem::with_id(
            app,
            BACK_UP,
            "Back up now",
            true,
            None::<&str>,
        )?)?;
        menu.append(&MenuItem::with_id(
            app,
            SHOW_BACKUPS,
            "Show backups",
            true,
            None::<&str>,
        )?)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(
        app,
        SHOW_LOG,
        "Show log file",
        true,
        None::<&str>,
    )?)?;
    menu.append(&CheckMenuItem::with_id(
        app,
        KEEP_RUNNING,
        "Keep running when the window is closed",
        true,
        closing_prefs(app).keep_running,
        None::<&str>,
    )?)?;
    menu.append(&check)?;
    menu.append(&quit)?;
    Ok(menu)
}

/// Puts the person's choices for running the stack here into effect.
fn apply(app: &AppHandle, prefs: awake::Prefs, login_too: bool) {
    use tauri_plugin_autostart::ManagerExt;
    app.state::<awake::Awake>().set(prefs.keep_awake);
    if login_too {
        let launcher = app.autolaunch();
        let _ = if prefs.open_at_login {
            launcher.enable()
        } else {
            launcher.disable()
        };
    }
    refresh_tray(app);
}

/// Points "open at sign-in" at this copy of the app. An update can change the program's
/// file name (it did when the app was renamed to Takewon), and the sign-in entry would
/// otherwise still name the old file.
fn refresh_open_at_login(app: &AppHandle) {
    use tauri_plugin_autostart::ManagerExt;
    let launcher = app.autolaunch();
    if launcher.is_enabled().unwrap_or(false) {
        let _ = launcher.enable();
    }
}

fn refresh_tray(app: &AppHandle) {
    if let (Some(tray), Ok(menu)) = (app.tray_by_id(TRAY), tray_menu(app)) {
        let _ = tray.set_menu(Some(menu));
    }
}

/// Looks for a new version of the app soon after it opens and every few hours after, and
/// says once when one is ready.
fn keep_up_to_date(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(updates::FIRST).await;
        loop {
            let result = updates::check(&app).await;
            updates::record(&app, &result);
            if let Ok(Some(version)) = &result {
                refresh_tray(&app);
                let (title, body) = updates::ready_note(NAME, version);
                let _ = app.notification().builder().title(title).body(body).show();
            }
            // A failed check (offline, feed not there yet) tries again sooner.
            let wait = if result.is_err() {
                updates::RETRY
            } else {
                updates::EVERY
            };
            tokio::time::sleep(wait).await;
        }
    });
}

/// "Check for updates" from the tray: looks now and always says what it found.
fn check_updates_now(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let result = updates::check(&app).await;
        updates::record(&app, &result);
        refresh_tray(&app);
        let waiting = app.state::<updates::Ready>().version();
        let current = app.package_info().version.to_string();
        let (title, body) = updates::check_note(NAME, &current, waiting.as_deref(), &result);
        let _ = app.notification().builder().title(title).body(body).show();
    });
}

/// Flips one of the two switches from the tray.
fn toggle(app: &AppHandle, which: &str) {
    let Ok(folder) = stack_folder(app) else {
        return;
    };
    let Some(mut prefs) = awake::load(&folder) else {
        return;
    };
    if which == KEEP_AWAKE {
        prefs.keep_awake = !prefs.keep_awake;
    } else {
        prefs.open_at_login = !prefs.open_at_login;
    }
    if awake::save(&folder, prefs).is_ok() {
        apply(app, prefs, which == OPEN_AT_LOGIN);
    }
}

fn closing_folder(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok()
}

fn closing_prefs(app: &AppHandle) -> closing::Prefs {
    closing_folder(app)
        .map(|folder| closing::load(&folder))
        .unwrap_or_default()
}

fn toggle_keep_running(app: &AppHandle) {
    if let Some(folder) = closing_folder(app) {
        let mut prefs = closing::load(&folder);
        prefs.keep_running = !prefs.keep_running;
        let _ = closing::save(&folder, prefs);
    }
    refresh_tray(app);
}

/// Closing the window: hide it to the tray (saying so the first time), or quit if the
/// person turned that off in the tray menu.
fn close_window(app: &AppHandle, window: &WebviewWindow) {
    let (action, prefs) = closing::on_close(closing_prefs(app));
    match action {
        closing::Close::Quit => app.exit(0),
        closing::Close::Hide { tell } => {
            let _ = window.hide();
            if tell {
                if let Some(folder) = closing_folder(app) {
                    let _ = closing::save(&folder, prefs);
                }
                let (title, body) = closing::notice();
                let _ = app.notification().builder().title(title).body(body).show();
            }
        }
    }
}

/// The tray icon. Closing the window keeps the app here, so alerts keep coming.
fn tray(app: &AppHandle) -> tauri::Result<TrayIcon> {
    let menu = tray_menu(app)?;
    let mut builder = TrayIconBuilder::with_id(TRAY)
        .tooltip(NAME)
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_tray_icon_event(|tray, event| {
            if let tauri::tray::TrayIconEvent::Click {
                button: tauri::tray::MouseButton::Left,
                button_state: tauri::tray::MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }
    builder.build(app)
}

fn go_home(app: &AppHandle) {
    show_window(app);
    let Some(window) = app.get_webview_window(MAIN) else {
        return;
    };
    let places = app.state::<Places>();
    *places.current.lock().unwrap() = None;
    let mut home = places.home.clone();
    // Tells the page not to open the last address again by itself.
    home.set_fragment(Some("switch"));
    let _ = window.navigate(home);
}

#[cfg(target_os = "macos")]
fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let switch = MenuItem::with_id(
        app,
        SWITCH,
        format!("Switch {NAME}…"),
        true,
        Some("CmdOrCtrl+Shift+K"),
    )?;
    let reload = MenuItem::with_id(app, RELOAD, "Reload", true, Some("CmdOrCtrl+R"))?;
    let app_menu = Submenu::with_items(
        app,
        NAME,
        true,
        &[
            &switch,
            &reload,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::quit(app, Some(&format!("Quit {NAME}")))?,
        ],
    )?;
    let edit = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &PredefinedMenuItem::separator(app)?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
        ],
    )?;
    let window = Submenu::with_items(
        app,
        "Window",
        true,
        &[
            &PredefinedMenuItem::minimize(app, None)?,
            &PredefinedMenuItem::maximize(app, None)?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    Menu::with_items(app, &[&app_menu, &edit, &window])
}

fn main_window(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let handle = app.clone();
    let builder = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("index.html".into()));
    #[cfg(windows)]
    let builder = {
        let extra = std::env::var("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS").ok();
        let builder = builder.additional_browser_args(&browser::args(extra.as_deref()));
        // The Edge driver gives the web view its own folder and looks there for it.
        match std::env::var_os("WEBVIEW2_USER_DATA_FOLDER") {
            Some(folder) => builder.data_directory(folder.into()),
            None => builder,
        }
    };
    let window = builder
        .title(NAME)
        .inner_size(1440.0, 900.0)
        .min_inner_size(1024.0, 680.0)
        .center()
        // Only web pages and the app's own pages load in the window, never files or other schemes.
        .on_navigation(links::may_load)
        // Links that open a new tab: the dashboard's own pages stay in the window, the rest open
        // in the person's browser.
        .on_new_window(move |url, _features| {
            let current = handle
                .try_state::<Places>()
                .and_then(|places| places.current.lock().unwrap().clone());
            match links::new_window(&url, current.as_ref()) {
                links::NewWindow::Here => {
                    if let Some(window) = handle.get_webview_window(MAIN) {
                        let _ = window.navigate(url);
                    }
                    NewWindowResponse::Deny
                }
                links::NewWindow::Browser => {
                    let _ = handle.opener().open_url(url.as_str(), None::<&str>);
                    NewWindowResponse::Deny
                }
                links::NewWindow::Allow => NewWindowResponse::Allow,
                links::NewWindow::Refuse => NewWindowResponse::Deny,
            }
        })
        .build()?;
    Ok(window)
}

/// Refuses anything but the app's own pages: running the stack is never the dashboard's
/// to ask for (it also isn't in the dashboard's capability).
fn from_home(window: &WebviewWindow, places: &Places) -> Result<(), String> {
    let caller = window.url().map_err(|_| "Unknown page.".to_string())?;
    // Or the page the window started on (the dev server while working on the app), compared
    // by parts: tauri://localhost has an opaque origin, which never equals another. On
    // Windows the window can start on about:blank, which never counts.
    let home = &places.home;
    if links::is_app_page(&caller)
        || home.scheme() != "about"
            && caller.scheme() == home.scheme()
            && caller.host_str() == home.host_str()
            && caller.port_or_known_default() == home.port_or_known_default()
    {
        Ok(())
    } else {
        Err(format!("Only {NAME}'s own pages can do that."))
    }
}

fn stack_folder(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|folder| folder.join("stack"))
        .map_err(|_| format!("{NAME} couldn't find its data folder."))
}

fn this_stack(app: &AppHandle) -> Result<stack::Stack, String> {
    let docker = machine::docker_command().ok_or_else(|| "Docker isn't installed.".to_string())?;
    Ok(stack::Stack::new(&stack_folder(app)?, docker))
}

/// Looks at this computer for running the whole stack here.
#[tauri::command]
async fn check_machine(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<machine::Check, String> {
    from_home(&window, &places)?;
    let folder = stack_folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        machine::judge(&machine::facts(&folder), std::env::consts::OS)
    })
    .await
    .map_err(|_| "The check stopped part way. Try again.".to_string())
}

/// What is saved for the stack here, without its secrets.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StackSaved {
    saved: bool,
    addresses: stack::Addresses,
    has_admin_key: bool,
    /// The newest backup's folder name, every backup there (newest first), and where
    /// backups go.
    last_backup: Option<String>,
    backups: Vec<String>,
    backups_folder: String,
    /// The Cloudflare Tunnel made for it, if any, and whether the stack uses it.
    tunnel: Option<tunnel::Saved>,
    uses_tunnel: bool,
    /// The AI gateway it has a key for.
    gateway: Option<stack::Gateway>,
    /// Its bucket, without the keys, and whether the keys are saved.
    storage: stack::Storage,
    has_storage_keys: bool,
}

#[tauri::command]
fn stack_saved(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<StackSaved, String> {
    from_home(&window, &places)?;
    let folder = stack_folder(&app)?;
    let values = stack::Stack::new(&folder, "docker".into()).values();
    let get = |name: &str| values.get(name).cloned().unwrap_or_default();
    let backups = backups_folder(&app)
        .map(|root| backups::list(&root))
        .unwrap_or_default();
    Ok(StackSaved {
        saved: !values.is_empty(),
        addresses: stack::Addresses {
            dashboard: get("SITE_URL"),
            api: get("CONVEX_URL"),
            site: get("CONVEX_SITE_URL"),
            agent: get("AGENT_URL"),
            toolkit: get("TOOLKIT_URL"),
        },
        has_admin_key: !get("CONVEX_ADMIN_KEY").is_empty(),
        storage: stack::Storage {
            endpoint: get("S3_ENDPOINT_URL"),
            bucket: get("S3_BUCKET_NAME"),
            region: get("S3_REGION"),
            public_url: get("S3_PUBLIC_URL"),
            ..Default::default()
        },
        has_storage_keys: !get("S3_ACCESS_KEY").is_empty() && !get("S3_SECRET_KEY").is_empty(),
        last_backup: backups.first().cloned(),
        backups,
        backups_folder: backups_folder(&app)
            .map(|root| root.display().to_string())
            .unwrap_or_default(),
        tunnel: tunnel::load(&folder),
        uses_tunnel: get("COMPOSE_PROFILES")
            .split(',')
            .any(|name| name == "tunnel"),
        gateway: stack::Gateway::saved(&values),
    })
}

/// Where backups of the stack go: a folder named after the app in the person's Documents.
fn backups_folder(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let paths = app.path();
    paths
        .document_dir()
        .or_else(|_| paths.home_dir())
        .map(|base| base.join(format!("{NAME} Backups")))
        .map_err(|_| "There is no folder to save backups in.".to_string())
}

/// Makes a backup now (on a blocking thread) and gives back its folder.
async fn back_up(app: &AppHandle) -> Result<std::path::PathBuf, String> {
    let stack = this_stack(app)?;
    if !stack
        .values()
        .get("CONVEX_ADMIN_KEY")
        .is_some_and(|key| !key.is_empty())
    {
        return Err(format!("Start {NAME} on this computer first."));
    }
    let root = backups_folder(app)?;
    tauri::async_runtime::spawn_blocking(move || backups::make(&stack, &root))
        .await
        .map_err(|_| "The backup stopped part way. Try again.".to_string())?
}

/// Backs up the stack on this computer now.
#[tauri::command]
async fn back_up_stack(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
) -> Result<String, String> {
    from_home(&window, &places)?;
    back_up(&app)
        .await
        .map(|folder| folder.display().to_string())
}

/// Brings back the backup called `name` (a folder in the backups folder) and gives back the
/// folder that what was there before was backed up to.
#[tauri::command]
async fn restore_stack(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    name: String,
) -> Result<String, String> {
    from_home(&window, &places)?;
    let stack = this_stack(&app)?;
    let root = backups_folder(&app)?;
    tauri::async_runtime::spawn_blocking(move || backups::restore(&stack, &root, &name))
        .await
        .map_err(|_| "Bringing it back stopped part way. Try again.".to_string())?
        .map(|folder| folder.display().to_string())
}

/// Says how a backup went in a system notification (from the tray or the daily one).
fn tell(app: &AppHandle, result: &Result<std::path::PathBuf, String>) {
    let (title, body) = match result {
        Ok(folder) => ("Backed up".to_string(), folder.display().to_string()),
        Err(why) => (format!("{NAME} couldn't back up"), why.clone()),
    };
    let _ = app.notification().builder().title(title).body(body).show();
}

/// While the app is open, backs up a stack that runs here once a day.
fn back_up_daily(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        loop {
            tokio::time::sleep(std::time::Duration::from_secs(15 * 60)).await;
            let started = stack_folder(&app)
                .ok()
                .and_then(|folder| awake::load(&folder))
                .is_some();
            let due = backups_folder(&app)
                .is_ok_and(|root| backups::due(&root, std::time::SystemTime::now()));
            if started && due {
                let result = back_up(&app).await;
                // Only a failure is worth interrupting someone for.
                if result.is_err() {
                    tell(&app, &result);
                }
            }
        }
    });
}

/// The token from "Connect Cloudflare", kept in memory for this run of the app only.
#[derive(Default)]
struct CloudflareLogin(std::sync::Mutex<Option<String>>);

impl CloudflareLogin {
    /// A token the person pasted wins; else the one from signing in.
    fn token(&self, pasted: &str) -> String {
        if !pasted.trim().is_empty() {
            return pasted.trim().to_string();
        }
        self.0.lock().unwrap().clone().unwrap_or_default()
    }
}

/// Opens Cloudflare's sign-in in the browser and waits for the person to click Allow.
#[tauri::command]
async fn connect_cloudflare(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    login: State<'_, CloudflareLogin>,
) -> Result<(), String> {
    from_home(&window, &places)?;
    let token = cloudflare_login::sign_in(|url| {
        app.opener().open_url(url, None::<&str>).map_err(|_| {
            format!("{NAME} couldn't open your browser. Enter the keys yourself instead.")
        })
    })
    .await?;
    *login.0.lock().unwrap() = Some(token);
    Ok(())
}

/// Makes the bucket and its keys on the connected Cloudflare account.
#[tauri::command]
async fn cloudflare_bucket(
    window: WebviewWindow,
    places: State<'_, Places>,
    login: State<'_, CloudflareLogin>,
    name: String,
    existing: String,
) -> Result<stack::Storage, String> {
    from_home(&window, &places)?;
    let cloudflare = connected(&login)?;
    let account = r2::account(&cloudflare).await?;
    r2::make(&cloudflare, &account, &name, Some(&existing)).await
}

/// The buckets already in the connected Cloudflare account.
#[tauri::command]
async fn cloudflare_buckets(
    window: WebviewWindow,
    places: State<'_, Places>,
    login: State<'_, CloudflareLogin>,
) -> Result<Vec<String>, String> {
    from_home(&window, &places)?;
    let cloudflare = connected(&login)?;
    let account = r2::account(&cloudflare).await?;
    r2::buckets(&cloudflare, &account).await
}

fn connected(login: &CloudflareLogin) -> Result<tunnel::Cloudflare, String> {
    let token = login.token("");
    if token.is_empty() {
        return Err("Connect Cloudflare first.".into());
    }
    tunnel::Cloudflare::new(tunnel::API, &token)
}

/// The domains a Cloudflare token can give addresses on.
#[tauri::command]
async fn cloudflare_domains(
    window: WebviewWindow,
    places: State<'_, Places>,
    login: State<'_, CloudflareLogin>,
    token: String,
) -> Result<Vec<tunnel::Domain>, String> {
    from_home(&window, &places)?;
    tunnel::Cloudflare::new(tunnel::API, &login.token(&token))?
        .domains()
        .await
}

/// Makes the Cloudflare Tunnel and the names for this copy, keeps its token in the stack's
/// settings, and gives back the addresses it made.
#[tauri::command]
async fn make_tunnel(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    login: State<'_, CloudflareLogin>,
    token: String,
    domain: tunnel::Domain,
    name: String,
) -> Result<stack::Addresses, String> {
    from_home(&window, &places)?;
    let folder = stack_folder(&app)?;
    let cloudflare = tunnel::Cloudflare::new(tunnel::API, &login.token(&token))?;
    let before = tunnel::load(&folder);
    let (saved, run_token) = tunnel::make(&cloudflare, &domain, &name, before.as_ref()).await?;
    stack::Stack::new(&folder, "docker".into()).keep_tunnel_token(&run_token)?;
    tunnel::keep(&folder, &saved)?;
    Ok(tunnel::addresses(&saved.name, &saved.domain.name))
}

/// Writes the stack's settings, sizing the toolkit to this machine.
#[tauri::command]
async fn save_stack(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    settings: stack::Settings,
) -> Result<(), String> {
    from_home(&window, &places)?;
    let stack = this_stack(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let facts = machine::facts(&stack.folder);
        let docker_memory = match facts.docker {
            machine::Docker::Ready { memory, .. } => memory,
            _ => None,
        };
        stack.save(&settings, stack::share(facts.cores, docker_memory))
    })
    .await
    .map_err(|_| "Saving stopped part way. Try again.".to_string())?
}

/// The last lines a failed command printed, for the person and for support.
fn tail(text: &str) -> String {
    let lines: Vec<&str> = text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    lines[lines.len().saturating_sub(6)..].join("\n")
}

/// Runs one step of starting the stack: "pull", "start", "adminKey", "setup" or "stop".
#[tauri::command]
async fn run_stack_step(
    app: AppHandle,
    window: WebviewWindow,
    places: State<'_, Places>,
    step: String,
) -> Result<(), String> {
    from_home(&window, &places)?;
    let stack = this_stack(&app)?;
    let args = match step.as_str() {
        "pull" => stack::PULL,
        "start" => stack::START,
        "adminKey" => stack::ADMIN_KEY,
        "setup" => stack::SETUP,
        "stop" => stack::STOP,
        _ => return Err("Unknown step.".into()),
    };
    if step == "adminKey"
        && stack
            .values()
            .get("CONVEX_ADMIN_KEY")
            .is_some_and(|key| !key.is_empty())
    {
        return Ok(());
    }
    let finishing = step == "setup";
    tauri::async_runtime::spawn_blocking(move || {
        let output = stack
            .compose(args)
            .output()
            .map_err(|_| "Docker couldn't be started.".to_string())?;
        let said = String::from_utf8_lossy(&output.stdout).into_owned();
        if !output.status.success() {
            let problem = String::from_utf8_lossy(&output.stderr);
            return Err(format!(
                "Docker stopped with: {}",
                tail(&format!("{said}\n{problem}"))
            ));
        }
        if step == "adminKey" {
            let key =
                stack::admin_key_from(&said).ok_or("Convex didn't give back an admin key.")?;
            stack.keep_admin_key(&key)?;
        }
        Ok(())
    })
    .await
    .map_err(|_| "That step stopped part way. Try again.".to_string())??;
    // Running here from now on: keep the computer awake and open at sign-in, unless the
    // person turned those off before.
    if finishing {
        let (prefs, new) = awake::after_start(&stack_folder(&app)?)?;
        apply(&app, prefs, new);
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // Registered first, as the plugin's docs ask: a second copy hands its arguments to the
    // running one and quits, so there is one tray icon and one stack.
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
        if second_launch_shows(&args) {
            show_window(app);
        }
    }));
    builder
        .plugin(logs::plugin())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![HIDDEN]),
        ))
        .manage(uploads::Allowed::default())
        .manage(ChosenFolders::default())
        .manage(CloudflareLogin::default())
        .manage(updates::Ready::default())
        .invoke_handler(tauri::generate_handler![
            saved_servers,
            forget_server,
            open_server,
            notify,
            set_unseen,
            save_export,
            open_export,
            show_export,
            choose_files,
            send_file,
            begin_upload,
            send_part,
            stopped_uploads,
            forget_upload,
            write_log,
            choose_folder,
            watch_folder,
            watched_folders,
            unwatch_folder,
            landed_files,
            landed_sent,
            found_sources,
            choose_source_folder,
            watch_source,
            check_machine,
            stack_saved,
            connect_cloudflare,
            cloudflare_bucket,
            cloudflare_buckets,
            cloudflare_domains,
            make_tunnel,
            back_up_stack,
            restore_stack,
            save_stack,
            run_stack_step
        ])
        .setup(|app| {
            let handle = app.handle().clone();
            refresh_open_at_login(&handle);
            // A menu bar is a Mac convention, and the Mac needs one for Quit, copy and
            // paste. Windows and Linux apps like Slack, Discord and Linear have none: the
            // tray menu has Switch and Quit, and copy, paste and reload keys work anyway.
            #[cfg(target_os = "macos")]
            app.set_menu(menu(&handle)?)?;
            app.on_menu_event(|app, event| match event.id().as_ref() {
                SWITCH => go_home(app),
                SHOW => show_window(app),
                KEEP_AWAKE | OPEN_AT_LOGIN => toggle(app, event.id().as_ref()),
                KEEP_RUNNING => toggle_keep_running(app),
                CHECK_UPDATES => check_updates_now(app),
                UPDATE => {
                    if let Err(why) = updates::install(app) {
                        let _ = app
                            .notification()
                            .builder()
                            .title(format!("{NAME} couldn't update"))
                            .body(why)
                            .show();
                        refresh_tray(app);
                    }
                }
                BACK_UP => {
                    let app = app.clone();
                    tauri::async_runtime::spawn(async move {
                        let result = back_up(&app).await;
                        tell(&app, &result);
                    });
                }
                SHOW_BACKUPS => {
                    if let Ok(root) = backups_folder(app) {
                        let _ = std::fs::create_dir_all(&root);
                        let _ = app
                            .opener()
                            .open_path(root.display().to_string(), None::<&str>);
                    }
                }
                SHOW_LOG => {
                    if let Ok(folder) = app.path().app_log_dir() {
                        let file = folder.join(format!("{}.log", logs::FILE_NAME));
                        let _ = if file.exists() {
                            app.opener().reveal_item_in_dir(file)
                        } else {
                            app.opener()
                                .open_path(folder.display().to_string(), None::<&str>)
                        };
                    }
                }
                RELOAD => {
                    if let Some(window) = app.get_webview_window(MAIN) {
                        let _ = window.eval("location.reload()");
                    }
                }
                _ => {}
            });
            let window = main_window(&handle)?;
            // Closing the window hides it; the app stays in the tray and alerts keep coming,
            // unless the person turned that off in the tray menu (see closing.rs).
            let closed = window.clone();
            let closer = handle.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    close_window(&closer, &closed);
                }
            });
            app.manage(awake::Awake::start());
            let prefs = stack_folder(&handle)
                .ok()
                .and_then(|folder| awake::load(&folder));
            if let Some(prefs) = prefs {
                handle.state::<awake::Awake>().set(prefs.keep_awake);
            }
            // Opened at sign-in: stay in the tray until the person opens the window.
            if prefs.is_some() && std::env::args().any(|arg| arg == HIDDEN) {
                let _ = window.hide();
            }
            tray(&handle)?;
            back_up_daily(handle.clone());
            keep_up_to_date(handle.clone());
            let mut home = window.url()?;
            home.set_fragment(None);
            app.manage(Places {
                home,
                current: Mutex::new(None),
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the desktop app couldn't start")
        .run(|app, event| {
            // Clicking the app in the Dock (or opening it again) brings the window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                show_window(app);
            }
            let _ = (app, event);
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opening_the_app_again_brings_its_window_forward() {
        let args = vec!["takewon".to_string()];
        assert!(second_launch_shows(&args));
    }

    #[test]
    fn the_copy_started_at_sign_in_stays_in_the_tray() {
        let args = vec!["takewon".to_string(), HIDDEN.to_string()];
        assert!(!second_launch_shows(&args));
    }
}
