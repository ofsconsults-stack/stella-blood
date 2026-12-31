//! Finds, opens and closes the programs of a computer. Only what is in its start menu can be opened, so no text from a
//! model can start another file.

use crate::Result;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use sysinfo::System;

struct Program {
    name: String,
    path: PathBuf,
}

/// Small letters and digits, with one space between words.
fn plain(text: &str) -> String {
    let text: String = text.chars().map(|c| if c.is_alphanumeric() { c.to_ascii_lowercase() } else { ' ' }).collect();
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn home() -> PathBuf {
    std::env::home_dir().unwrap_or_default()
}

fn places() -> Vec<PathBuf> {
    if cfg!(target_os = "macos") {
        vec!["/Applications".into(), "/System/Applications".into(), home().join("Applications")]
    } else {
        let folders = ["/usr/share/applications", "/usr/local/share/applications", "/var/lib/flatpak/exports/share/applications", "/var/lib/snapd/desktop/applications"];
        folders.into_iter().map(PathBuf::from).chain([home().join(".local/share/applications")]).collect()
    }
}

/// What a file of the start menu stands for.
fn program(path: PathBuf) -> Option<Program> {
    let ending = path.extension()?.to_str()?.to_ascii_lowercase();
    let mut name = path.file_stem()?.to_str()?.to_string();
    match ending.as_str() {
        "app" => {}
        "desktop" => {
            let text = std::fs::read_to_string(&path).ok()?;
            let main = text.split_once("[Desktop Entry]")?.1.split("\n[").next()?;
            let field = |key: &str| main.lines().find_map(|line| line.strip_prefix(key)?.strip_prefix('=').map(str::to_string));
            if field("NoDisplay").is_some_and(|hidden| hidden == "true") {
                return None;
            }
            name = field("Name")?;
        }
        _ => return None,
    }
    let words = plain(&name);
    (!words.is_empty() && !words.contains("uninstall")).then_some(Program { name, path })
}

/// Windows knows its start menu best. This list also has the programs from its store, which have no file.
fn start_menu() -> Option<Vec<Program>> {
    let ask = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Get-StartApps | ForEach-Object { $_.Name + [char]9 + $_.AppID }";
    let answer = hidden(Command::new("powershell.exe").args(["-NoProfile", "-NonInteractive", "-Command", ask])).stdin(Stdio::null()).output().ok()?;
    let line = |line: &str| {
        let (name, id) = line.split_once('\t')?;
        Some(Program { name: name.trim().into(), path: format!("shell:AppsFolder\\{}", id.trim()).into() })
    };
    Some(String::from_utf8_lossy(&answer.stdout).lines().filter_map(line).filter(|program| !plain(&program.name).contains("uninstall")).collect())
}

fn installed() -> Vec<Program> {
    if cfg!(windows) {
        return start_menu().unwrap_or_default();
    }
    let mut found: Vec<Program> = Vec::new();
    let mut folders: Vec<(PathBuf, u32)> = places().into_iter().map(|folder| (folder, 0)).collect();
    while let Some((folder, depth)) = folders.pop() {
        for path in std::fs::read_dir(folder).into_iter().flatten().flatten().map(|entry| entry.path()) {
            // On a Mac, an app is a folder itself.
            if path.is_dir() && path.extension().is_none_or(|ending| ending != "app") {
                if depth < 3 {
                    folders.push((path, depth + 1));
                }
            } else if let Some(program) = program(path)
                && !found.iter().any(|other| other.name == program.name)
            {
                found.push(program);
            }
        }
    }
    found.sort_by_key(|program| program.name.to_lowercase());
    found
}

/// The names of the programs that can be opened.
pub fn list() -> Vec<String> {
    installed().into_iter().map(|program| program.name).collect()
}

/// The closest name: the same, one that starts with the words, or one that has all of them.
fn closest<'a, T>(wanted: &str, all: &'a [T], name: impl Fn(&T) -> &str) -> Option<&'a T> {
    let wanted = plain(wanted);
    if wanted.is_empty() {
        return None;
    }
    let distance = |one: &T| {
        let name = plain(name(one));
        let rank = if name == wanted {
            0
        } else if name.starts_with(&wanted) {
            1
        } else if wanted.split(' ').all(|word| name.split(' ').any(|part| part.starts_with(word))) {
            2
        } else {
            return None;
        };
        Some((rank, name.len()))
    };
    all.iter().filter_map(|one| Some((distance(one)?, one))).min_by_key(|(distance, _)| *distance).map(|(_, one)| one)
}

/// Returns the full name of what was opened.
pub fn open(wanted: &str) -> Result<String> {
    let all = installed();
    let program = closest(wanted, &all, |program| &program.name).ok_or_else(|| format!("No program called \"{wanted}\" was found on this computer."))?;
    let mut start = if cfg!(windows) {
        let mut start = Command::new("explorer.exe");
        start.arg(&program.path);
        start
    } else if cfg!(target_os = "macos") {
        let mut start = Command::new("open");
        start.arg(&program.path);
        start
    } else {
        let mut start = Command::new("gtk-launch");
        start.arg(program.path.file_stem().unwrap_or_default());
        start
    };
    start.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut started = start.spawn().map_err(|error| format!("{} could not be opened: {error}", program.name))?;
    // Nobody waits for it, but its end must be noticed, or it would stay in the list of processes.
    std::thread::spawn(move || started.wait());
    Ok(program.name.clone())
}

/// Without these, the computer doesn't work.
const NEEDED: [&str; 17] = [
    "csrss", "dwm", "explorer", "finder", "gnome shell", "init", "kernel task", "launchd", "lsass", "plasmashell", "services", "smss", "stella", "svchost", "system", "systemd",
    "windowserver",
];

/// Programs whose file has another name than people use.
fn file_of(wanted: &str) -> &str {
    match wanted {
        "word" | "microsoft word" => "winword",
        "powerpoint" | "microsoft powerpoint" => "powerpnt",
        "edge" | "microsoft edge" => "msedge",
        other => other,
    }
}

/// Asks a program to close, as its close button does. Unsaved work makes it ask the user.
pub fn close(wanted: &str) -> Result<String> {
    let words = plain(wanted);
    let words = file_of(&words);
    let system = System::new_all().map_err(|error| format!("The programs of this computer can't be read: {error}"))?;
    let matches = |file: &str| file == words || (file.len() > 3 && words.split(' ').any(|word| word == file));
    let mut closed = None;
    for process in system.processes().values() {
        let file = process.name().to_string_lossy().to_string();
        let short = plain(file.strip_suffix(".exe").unwrap_or(&file));
        if !matches(&short) {
            continue;
        }
        if NEEDED.contains(&short.as_str()) {
            return Err(format!("{file} belongs to the system, so I leave it open."));
        }
        if cfg!(windows) {
            if closed.is_none() {
                let _ = hidden(Command::new("taskkill").args(["/IM", &file])).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).status();
            }
        } else {
            let _ = process.kill_with(sysinfo::Signal::Term);
        }
        closed = Some(file);
    }
    closed.ok_or_else(|| format!("No open program is called \"{wanted}\"."))
}

/// Without a console window.
pub(crate) fn hidden(command: &mut Command) -> &mut Command {
    #[cfg(windows)]
    std::os::windows::process::CommandExt::creation_flags(command, 0x0800_0000);
    command
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn people_need_not_know_the_exact_name() {
        let all = ["Visual Studio Code", "Visual Studio Installer", "Google Chrome", "Paint", "Paint 3D"];
        let find = |wanted| closest(wanted, &all, |name| name).copied();
        assert_eq!(find("paint"), Some("Paint"));
        assert_eq!(find("chrome"), Some("Google Chrome"));
        assert_eq!(find("VS"), None);
        assert_eq!(find("visual code"), Some("Visual Studio Code"));
        assert_eq!(find("../evil"), None);
        assert_eq!(find(""), None);
    }

    #[test]
    fn the_system_stays_open() {
        assert!(open("no such program 4711").is_err());
        assert!(close("no such program 4711").is_err());
        assert!(close("").is_err());
        let _ = list();
    }
}
