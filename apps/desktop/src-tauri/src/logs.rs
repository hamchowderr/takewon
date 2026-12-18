//! The app's own log file: each upload's start, every part, the join and why one failed,
//! so a failed upload leaves a trace on this computer that a person can attach to a support
//! request. It sits in the system's log folder for the app (Windows:
//! %LOCALAPPDATA%\<identifier>\logs, Mac: ~/Library/Logs/<identifier>, Linux:
//! ~/.local/share/<identifier>/logs) and the tray's "Show log file" opens it. It holds file
//! names, sizes and errors, never the signed links (they carry a signature) or file contents.

use log::{Level, LevelFilter};
use tauri::plugin::TauriPlugin;
use tauri::Runtime;
use tauri_plugin_log::{Builder, RotationStrategy, Target, TargetKind, TimezoneStrategy};

/// The log file's name, without `.log`.
pub const FILE_NAME: &str = "takewon";
/// A file is closed and a new one started at this size.
pub const MAX_BYTES: u128 = 5 * 1024 * 1024;
/// Older files kept beside the current one.
pub const KEEP: usize = 4;
/// The longest line the dashboard can write, so a page can't fill the disk with one call.
pub const MAX_LINE: usize = 2000;

/// The log plugin: info and up to the log file and the terminal, local time, rotated.
pub fn plugin<R: Runtime>() -> TauriPlugin<R> {
    Builder::new()
        .clear_targets()
        .target(Target::new(TargetKind::LogDir {
            file_name: Some(FILE_NAME.into()),
        }))
        .target(Target::new(TargetKind::Stdout))
        .level(LevelFilter::Info)
        // The window libraries say a lot at info that helps no one reading a support log.
        .level_for("tao", LevelFilter::Warn)
        .level_for("wry", LevelFilter::Warn)
        .max_file_size(MAX_BYTES)
        .rotation_strategy(RotationStrategy::KeepSome(KEEP))
        .timezone_strategy(TimezoneStrategy::UseLocal)
        .build()
}

/// A line the dashboard asks to write: its level (anything unknown is info) and the text
/// on one line, cut to `MAX_LINE` characters.
pub fn page_line(level: &str, message: &str) -> (Level, String) {
    let level = match level {
        "error" => Level::Error,
        "warn" => Level::Warn,
        _ => Level::Info,
    };
    let one_line: String = message
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(MAX_LINE)
        .collect();
    (level, one_line.trim().to_string())
}

/// A signed link without its query, so the log never holds a signature.
pub fn without_query(url: &str) -> &str {
    url.split(['?', '#']).next().unwrap_or(url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn page_lines_keep_their_level_and_stay_on_one_line() {
        assert_eq!(
            page_line("error", "join failed\nretrying"),
            (Level::Error, "join failed retrying".into())
        );
        assert_eq!(page_line("warn", "x").0, Level::Warn);
        assert_eq!(page_line("debug", "x").0, Level::Info);
    }

    #[test]
    fn a_long_line_is_cut() {
        let (_, line) = page_line("info", &"a".repeat(MAX_LINE + 50));
        assert_eq!(line.chars().count(), MAX_LINE);
    }

    #[test]
    fn signed_links_lose_their_signature() {
        assert_eq!(
            without_query("https://r2.example/b/key?X-Amz-Signature=abc&partNumber=2"),
            "https://r2.example/b/key"
        );
        assert_eq!(
            without_query("https://r2.example/b/key"),
            "https://r2.example/b/key"
        );
    }
}
