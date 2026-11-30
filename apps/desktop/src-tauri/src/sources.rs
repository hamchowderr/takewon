//! The folders other apps on this computer already save to: Zoom's local recordings, OBS,
//! Windows screen recordings, and the folders Google Drive, OneDrive, Dropbox and iCloud
//! keep in sync. The Library lists what was found; a folder the person ticks (or picks
//! inside a synced drive) is then watched like an automation's local folder (watches.rs),
//! and its new videos, sounds and pictures go into Uploads, in a folder named after where
//! they came from.
//!
//! Finding only checks that a folder is there and counts its media files. Nothing is read,
//! and nothing leaves the computer, until the person ticks a source.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

/// How a source is watched.
#[derive(Debug, Clone, Copy, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    /// One folder that holds only what the app saves, such as Zoom's recordings: ticked as is.
    Folder,
    /// A whole synced drive: the person picks which folders inside it come in.
    Drive,
}

/// A place found on this computer.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Found {
    /// Stable for the source, such as "zoom" or "onedrive-business".
    pub id: String,
    /// The app's own name, also the folder in Uploads its files go to.
    pub name: String,
    pub kind: Kind,
    pub path: String,
    /// Videos, sounds and pictures in a Folder source now (up to MOST_COUNTED).
    pub media: Option<u32>,
    /// Whether files there may be online only (a streamed drive), so new ones need downloading.
    pub online_only: bool,
}

/// At most this many media files are counted in one folder.
const MOST_COUNTED: u32 = 999;
const COUNT_DEPTH: usize = 3;

/// The folders of this computer that the search starts from. In tests, a temporary folder.
#[derive(Debug, Clone, Default)]
pub struct Places {
    pub home: PathBuf,
    pub documents: Option<PathBuf>,
    pub videos: Option<PathBuf>,
    /// The Downloads folder, where browsers and web editors such as Descript save.
    pub downloads: Option<PathBuf>,
    /// Roaming app settings (Windows %APPDATA%; Mac Application Support; Linux ~/.config).
    pub config: Option<PathBuf>,
    /// Local app data (Windows %LOCALAPPDATA%).
    pub local: Option<PathBuf>,
    /// OneDrive's folders as Windows publishes them (%OneDrive%, %OneDriveConsumer%,
    /// %OneDriveCommercial%), each with whether it is a work account.
    pub onedrive: Vec<(PathBuf, bool)>,
    /// Drive roots to look for Google Drive in, such as "G:\". Empty off Windows.
    pub drives: Vec<PathBuf>,
}

impl Places {
    /// This computer's places, from the app's own path lookups and Windows' settings.
    pub fn of_this_computer(
        home: PathBuf,
        documents: Option<PathBuf>,
        videos: Option<PathBuf>,
        downloads: Option<PathBuf>,
        config: Option<PathBuf>,
        local: Option<PathBuf>,
    ) -> Self {
        let mut onedrive = Vec::new();
        for (name, work) in [
            ("OneDriveCommercial", true),
            ("OneDriveConsumer", false),
            ("OneDrive", false),
        ] {
            if let Some(value) = std::env::var_os(name) {
                let path = PathBuf::from(value);
                if !onedrive.iter().any(|(seen, _)| seen == &path) {
                    onedrive.push((path, work));
                }
            }
        }
        let drives = if cfg!(windows) {
            // G: first: Google Drive takes it unless something else has.
            std::iter::once('G')
                .chain(('D'..='Z').filter(|letter| *letter != 'G'))
                .map(|letter| PathBuf::from(format!("{letter}:\\")))
                .collect()
        } else {
            vec![]
        };
        Self {
            home,
            documents,
            videos,
            downloads,
            config,
            local,
            onedrive,
            drives,
        }
    }
}

/// Whether a file is a video, a sound or a picture, the only files sources bring in.
pub fn is_media(name: &str) -> bool {
    let kind = crate::uploads::content_type(name);
    (kind.starts_with("video/") || kind.starts_with("audio/") || kind.starts_with("image/"))
        && kind != "image/svg+xml"
}

fn count_media(folder: &Path) -> u32 {
    let mut count = 0;
    let mut folders = vec![(folder.to_path_buf(), 0usize)];
    while let Some((folder, depth)) = folders.pop() {
        let Ok(entries) = fs::read_dir(&folder) else {
            continue;
        };
        for entry in entries.flatten() {
            let Ok(kind) = entry.file_type() else {
                continue;
            };
            if kind.is_dir() && depth + 1 < COUNT_DEPTH {
                folders.push((entry.path(), depth + 1));
            } else if kind.is_file() && is_media(&entry.file_name().to_string_lossy()) {
                count += 1;
                if count >= MOST_COUNTED {
                    return count;
                }
            }
        }
    }
    count
}

fn folder_source(id: &str, name: &str, path: PathBuf) -> Option<Found> {
    path.is_dir().then(|| Found {
        id: id.into(),
        name: name.into(),
        kind: Kind::Folder,
        media: Some(count_media(&path)),
        path: path.display().to_string(),
        online_only: false,
    })
}

fn drive_source(id: &str, name: &str, path: PathBuf, online_only: bool) -> Option<Found> {
    path.is_dir().then(|| Found {
        id: id.into(),
        name: name.into(),
        kind: Kind::Drive,
        media: None,
        path: path.display().to_string(),
        online_only,
    })
}

/// Where OBS saves recordings, from each of its profiles (RecFilePath, or FilePath for the
/// simple output mode). Empty when OBS was never set up.
fn obs_folders(config: &Path) -> Vec<PathBuf> {
    let profiles = config.join("obs-studio").join("basic").join("profiles");
    let Ok(entries) = fs::read_dir(&profiles) else {
        return vec![];
    };
    let mut found: Vec<PathBuf> = Vec::new();
    for entry in entries.flatten() {
        let Ok(text) = fs::read_to_string(entry.path().join("basic.ini")) else {
            continue;
        };
        for line in text.lines() {
            let Some((key, value)) = line.split_once('=') else {
                continue;
            };
            if key.trim() == "RecFilePath" || key.trim() == "FilePath" {
                // The file keeps Windows paths with doubled backslashes.
                let path = PathBuf::from(value.trim().replace("\\\\", "\\"));
                if !path.as_os_str().is_empty() && !found.contains(&path) {
                    found.push(path);
                }
            }
        }
    }
    found
}

/// The Dropbox folders Dropbox itself lists in info.json, as its help pages say to.
fn dropbox_folders(places: &Places) -> Vec<(PathBuf, bool)> {
    let mut files = Vec::new();
    if let Some(local) = &places.local {
        files.push(local.join("Dropbox").join("info.json"));
    }
    if let Some(config) = &places.config {
        files.push(config.join("Dropbox").join("info.json"));
    }
    files.push(places.home.join(".dropbox").join("info.json"));
    let mut found: Vec<(PathBuf, bool)> = Vec::new();
    for file in files {
        let Ok(bytes) = fs::read(&file) else {
            continue;
        };
        let Ok(info) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
            continue;
        };
        for (account, business) in [("personal", false), ("business", true)] {
            if let Some(path) = info.get(account).and_then(|one| one.get("path")?.as_str()) {
                let path = PathBuf::from(path);
                if !found.iter().any(|(seen, _)| seen == &path) {
                    found.push((path, business));
                }
            }
        }
    }
    found
}

/// Every source found on this computer, in the order the Library lists them.
pub fn find(places: &Places) -> Vec<Found> {
    let mut found = Vec::new();
    let home = &places.home;
    let cloud_storage = home.join("Library").join("CloudStorage");

    // Zoom's local recordings: Documents/Zoom unless moved in Zoom's settings.
    if let Some(documents) = &places.documents {
        found.extend(folder_source("zoom", "Zoom", documents.join("Zoom")));
    }

    // OBS Studio, where its profiles record to.
    if let Some(config) = &places.config {
        let folders = obs_folders(config);
        for (at, folder) in folders.iter().enumerate() {
            let id = if at == 0 {
                "obs".to_string()
            } else {
                format!("obs-{}", at + 1)
            };
            found.extend(folder_source(&id, "OBS", folder.clone()));
        }
    }

    // Windows' own screen recordings: Game Bar and Snipping Tool.
    if cfg!(windows) {
        if let Some(videos) = &places.videos {
            found.extend(folder_source(
                "captures",
                "Screen Recordings",
                videos.join("Captures"),
            ));
            found.extend(folder_source(
                "screen-recordings",
                "Screen Recordings",
                videos.join("Screen Recordings"),
            ));
        }
    }

    // CapCut's exports: Videos/CapCut (Movies/CapCut on a Mac) unless another folder is
    // picked when exporting; that one can be added under Another folder.
    if let Some(videos) = &places.videos {
        found.extend(folder_source("capcut", "CapCut", videos.join("CapCut")));
    }

    // Downloads: what browsers save, and editors that export through the browser, such as
    // Descript.
    if let Some(downloads) = &places.downloads {
        found.extend(folder_source("downloads", "Downloads", downloads.clone()));
    }

    // Google Drive for desktop: a drive letter with My Drive in it (streamed), a mirrored My
    // Drive in the user folder, or on a Mac its File Provider folder. Only looked for when
    // Drive for desktop has its settings on this computer, so other drives are left alone.
    let drive_fs = places
        .local
        .as_ref()
        .map(|local| local.join("Google").join("DriveFS"))
        .is_some_and(|folder| folder.is_dir());
    if drive_fs {
        let streamed = places
            .drives
            .iter()
            .map(|root| root.join("My Drive"))
            .find(|path| path.is_dir());
        if let Some(path) = streamed {
            found.extend(drive_source("google-drive", "Google Drive", path, true));
        } else {
            found.extend(drive_source(
                "google-drive",
                "Google Drive",
                home.join("My Drive"),
                false,
            ));
        }
    }
    if let Ok(entries) = fs::read_dir(&cloud_storage) {
        let mut names: Vec<String> = entries
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .collect();
        names.sort();
        for name in names.iter().filter(|name| name.starts_with("GoogleDrive-")) {
            if !found.iter().any(|one| one.id == "google-drive") {
                found.extend(drive_source(
                    "google-drive",
                    "Google Drive",
                    cloud_storage.join(name).join("My Drive"),
                    true,
                ));
            }
        }
        for name in names.iter().filter(|name| name.starts_with("OneDrive-")) {
            let work = name != "OneDrive-Personal";
            let id = if work {
                "onedrive-business"
            } else {
                "onedrive"
            };
            if !found.iter().any(|one| one.id == id) {
                found.extend(drive_source(id, "OneDrive", cloud_storage.join(name), true));
            }
        }
    }

    // OneDrive on Windows, personal and work, as Windows names them.
    for (path, work) in &places.onedrive {
        let id = if *work {
            "onedrive-business"
        } else {
            "onedrive"
        };
        if !found
            .iter()
            .any(|one| one.id == id || one.path == path.display().to_string())
        {
            found.extend(drive_source(id, "OneDrive", path.clone(), true));
        }
    }

    for (path, business) in dropbox_folders(places) {
        let id = if business {
            "dropbox-business"
        } else {
            "dropbox"
        };
        if !found.iter().any(|one| one.id == id) {
            found.extend(drive_source(id, "Dropbox", path, false));
        }
    }

    // iCloud Drive.
    let icloud = if cfg!(target_os = "macos") {
        home.join("Library")
            .join("Mobile Documents")
            .join("com~apple~CloudDocs")
    } else {
        home.join("iCloudDrive")
    };
    found.extend(drive_source("icloud", "iCloud Drive", icloud, true));

    found
}

/// The id of "any folder the person picks", for what was not found by itself.
pub const OTHER: &str = "other";

/// Any folder on this computer the person picks; its files go to Uploads/This Computer.
pub fn other(home: &Path) -> Found {
    Found {
        id: OTHER.into(),
        name: "This Computer".into(),
        kind: Kind::Drive,
        path: home.display().to_string(),
        media: None,
        online_only: false,
    }
}

/// Whether `folder` is `root` or inside it.
pub fn inside(folder: &Path, root: &Path) -> bool {
    folder.starts_with(root)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn places(root: &Path) -> Places {
        Places {
            home: root.to_path_buf(),
            documents: Some(root.join("Documents")),
            videos: Some(root.join("Videos")),
            downloads: Some(root.join("Downloads")),
            config: Some(root.join("AppData/Roaming")),
            local: Some(root.join("AppData/Local")),
            onedrive: vec![],
            drives: vec![root.join("G"), root.join("H")],
        }
    }

    fn ids(found: &[Found]) -> Vec<&str> {
        found.iter().map(|one| one.id.as_str()).collect()
    }

    #[test]
    fn finds_nothing_on_a_computer_without_these_apps() {
        let root = tempfile::tempdir().unwrap();
        assert!(find(&places(root.path())).is_empty());
    }

    #[test]
    fn finds_zoom_and_counts_only_its_videos_sounds_and_pictures() {
        let root = tempfile::tempdir().unwrap();
        let meeting = root
            .path()
            .join("Documents/Zoom/2026-11-28 10.00.00 Weekly call");
        fs::create_dir_all(&meeting).unwrap();
        fs::write(meeting.join("video1.mp4"), b"v").unwrap();
        fs::write(meeting.join("audio1.m4a"), b"a").unwrap();
        fs::write(meeting.join("chat.txt"), b"c").unwrap();
        fs::write(meeting.join("recording.conf"), b"c").unwrap();
        let found = find(&places(root.path()));
        assert_eq!(ids(&found), vec!["zoom"]);
        assert_eq!(found[0].kind, Kind::Folder);
        assert_eq!(found[0].media, Some(2));
        assert_eq!(found[0].name, "Zoom");
    }

    #[test]
    fn finds_capcut_exports_and_downloads() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("Videos/CapCut")).unwrap();
        fs::write(root.path().join("Videos/CapCut/0101.mp4"), b"v").unwrap();
        fs::create_dir_all(root.path().join("Downloads")).unwrap();
        fs::write(root.path().join("Downloads/Episode 4.mp4"), b"v").unwrap();
        fs::write(root.path().join("Downloads/invoice.pdf"), b"p").unwrap();
        let found = find(&places(root.path()));
        assert_eq!(ids(&found), vec!["capcut", "downloads"]);
        assert!(found.iter().all(|one| one.kind == Kind::Folder));
        assert_eq!(found[1].media, Some(1));
    }

    #[test]
    fn finds_where_obs_records_from_its_profiles() {
        let root = tempfile::tempdir().unwrap();
        let videos = root.path().join("Recordings");
        fs::create_dir_all(&videos).unwrap();
        let profile = root
            .path()
            .join("AppData/Roaming/obs-studio/basic/profiles/Untitled");
        fs::create_dir_all(&profile).unwrap();
        fs::write(
            profile.join("basic.ini"),
            format!(
                "[SimpleOutput]\nFilePath={0}\n[AdvOut]\nRecFilePath={0}\nFFFilePath=x\n",
                videos.display()
            ),
        )
        .unwrap();
        let found = find(&places(root.path()));
        assert_eq!(ids(&found), vec!["obs"]);
        assert_eq!(found[0].path, videos.display().to_string());
    }

    #[test]
    fn finds_dropbox_from_its_info_file() {
        let root = tempfile::tempdir().unwrap();
        let personal = root.path().join("Dropbox");
        let work = root.path().join("Dropbox (Example Studio)");
        fs::create_dir_all(&personal).unwrap();
        fs::create_dir_all(&work).unwrap();
        let info = root.path().join("AppData/Local/Dropbox");
        fs::create_dir_all(&info).unwrap();
        fs::write(
            info.join("info.json"),
            serde_json::json!({
                "personal": {"path": personal, "host": 1, "is_team": false},
                "business": {"path": work, "host": 2, "is_team": true},
            })
            .to_string(),
        )
        .unwrap();
        let found = find(&places(root.path()));
        assert_eq!(ids(&found), vec!["dropbox", "dropbox-business"]);
        assert!(found
            .iter()
            .all(|one| one.kind == Kind::Drive && !one.online_only));
    }

    #[test]
    fn finds_google_drive_on_its_drive_letter_only_when_drive_for_desktop_is_set_up() {
        let root = tempfile::tempdir().unwrap();
        fs::create_dir_all(root.path().join("H/My Drive")).unwrap();
        assert!(find(&places(root.path())).is_empty());
        fs::create_dir_all(root.path().join("AppData/Local/Google/DriveFS")).unwrap();
        let found = find(&places(root.path()));
        assert_eq!(ids(&found), vec!["google-drive"]);
        assert_eq!(
            found[0].path,
            root.path().join("H/My Drive").display().to_string()
        );
        assert!(found[0].online_only);
    }

    #[test]
    fn finds_onedrive_personal_and_work_once_each() {
        let root = tempfile::tempdir().unwrap();
        let personal = root.path().join("OneDrive");
        let work = root.path().join("OneDrive - Example Studio");
        fs::create_dir_all(&personal).unwrap();
        fs::create_dir_all(&work).unwrap();
        let mut here = places(root.path());
        here.onedrive = vec![
            (work.clone(), true),
            (personal.clone(), false),
            (personal, false),
        ];
        let found = find(&here);
        assert_eq!(ids(&found), vec!["onedrive-business", "onedrive"]);
    }

    #[test]
    fn finds_mac_cloud_folders() {
        let root = tempfile::tempdir().unwrap();
        let cloud = root.path().join("Library/CloudStorage");
        fs::create_dir_all(cloud.join("GoogleDrive-maya@example.com/My Drive")).unwrap();
        fs::create_dir_all(cloud.join("OneDrive-Personal")).unwrap();
        fs::create_dir_all(cloud.join("OneDrive-ExampleStudio")).unwrap();
        let found = find(&places(root.path()));
        assert_eq!(
            ids(&found),
            vec!["google-drive", "onedrive-business", "onedrive"]
        );
    }

    #[test]
    fn media_means_videos_sounds_and_pictures() {
        assert!(is_media("talk.MP4"));
        assert!(is_media("call.m4a"));
        assert!(is_media("thumb.jpg"));
        assert!(!is_media("notes.pdf"));
        assert!(!is_media("logo.svg"));
        assert!(!is_media("double_click_to_convert_01.zoom"));
    }
}
