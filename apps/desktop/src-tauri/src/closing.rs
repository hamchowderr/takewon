//! What closing the window does. By default the app keeps running in the tray (the
//! notification area on Windows), so alerts, watched folders and uploads carry on, the way
//! Slack and Discord behave. The first time it happens a notification says so, once. The
//! tray menu turns it off, and then closing the window quits the app.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::NAME;

/// The person's choice and whether they have been told, kept in the app's settings folder
/// (closing.json).
#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    pub keep_running: bool,
    pub told: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            keep_running: true,
            told: false,
        }
    }
}

fn path(folder: &Path) -> PathBuf {
    folder.join("closing.json")
}

/// A missing or damaged file reads as the defaults, so it never stops the app.
pub fn load(folder: &Path) -> Prefs {
    fs::read_to_string(path(folder))
        .ok()
        .and_then(|text| serde_json::from_str(&text).ok())
        .unwrap_or_default()
}

pub fn save(folder: &Path, prefs: Prefs) -> Result<(), String> {
    let problem = |_| format!("{NAME} couldn't write to {}.", folder.display());
    fs::create_dir_all(folder).map_err(problem)?;
    let text = serde_json::to_string_pretty(&prefs).expect("plain values");
    fs::write(path(folder), text).map_err(problem)
}

#[derive(Debug, PartialEq, Eq)]
pub enum Close {
    /// Hide the window; `tell` says to show the one-time notification.
    Hide {
        tell: bool,
    },
    Quit,
}

/// What a close does, and the choices to keep afterwards.
pub fn on_close(prefs: Prefs) -> (Close, Prefs) {
    if !prefs.keep_running {
        return (Close::Quit, prefs);
    }
    let tell = !prefs.told;
    (
        Close::Hide { tell },
        Prefs {
            told: true,
            ..prefs
        },
    )
}

/// The one-time notification's title and words.
pub fn notice() -> (String, String) {
    (
        format!("{NAME} is still running"),
        format!(
            "Alerts and watched folders keep working. Open or quit {NAME} from its icon by the clock."
        ),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder() -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "closing-test-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn keeps_running_by_default_and_says_so_once() {
        let (first, prefs) = on_close(Prefs::default());
        assert_eq!(first, Close::Hide { tell: true });
        let (second, _) = on_close(prefs);
        assert_eq!(second, Close::Hide { tell: false });
    }

    #[test]
    fn quits_when_turned_off() {
        let prefs = Prefs {
            keep_running: false,
            told: false,
        };
        assert_eq!(on_close(prefs).0, Close::Quit);
    }

    #[test]
    fn a_missing_or_damaged_file_reads_as_the_defaults() {
        let dir = folder();
        assert_eq!(load(&dir), Prefs::default());
        fs::create_dir_all(&dir).unwrap();
        fs::write(path(&dir), "not json").unwrap();
        assert_eq!(load(&dir), Prefs::default());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn remembers_the_choice() {
        let dir = folder();
        let prefs = Prefs {
            keep_running: false,
            told: true,
        };
        save(&dir, prefs).unwrap();
        assert_eq!(load(&dir), prefs);
        let _ = fs::remove_dir_all(&dir);
    }
}
