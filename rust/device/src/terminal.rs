//! Runs a command that the user has read and agreed to. The window that asks is not part of this file: see the desktop
//! app.

use crate::Result;
use serde::Serialize;
use std::path::Path;
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

const LONGEST: usize = 6000;

#[derive(Serialize)]
pub struct Ran {
    /// Null if it was ended by the system.
    pub code: Option<i32>,
    /// The end of what it wrote.
    pub output: String,
}

pub async fn run(command: &str, folder: &Path, time: Duration) -> Result<Ran> {
    let mut shell = if cfg!(windows) {
        let mut shell = Command::new("powershell.exe");
        shell.args(["-NoProfile", "-NonInteractive", "-Command", &format!("[Console]::OutputEncoding = [Text.Encoding]::UTF8; {command}")]);
        shell
    } else {
        let mut shell = Command::new("sh");
        shell.args(["-c", command]);
        shell
    };
    #[cfg(windows)]
    shell.creation_flags(0x0800_0000); // No console window.
    shell.current_dir(folder).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true);
    let ended = tokio::time::timeout(time, shell.output()).await.map_err(|_| format!("It was stopped, because it ran for more than {} seconds.", time.as_secs()))?;
    let ended = ended.map_err(|error| format!("The command could not start: {error}"))?;
    let text = [ended.stdout, ended.stderr].map(|bytes| String::from_utf8_lossy(&bytes).trim().to_string()).join("\n");
    let start = text.char_indices().rev().nth(LONGEST).map_or(0, |(at, _)| at);
    Ok(Ran { code: ended.status.code(), output: text[start..].trim().to_string() })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_command_runs_and_ends() {
        let folder = std::env::temp_dir();
        let ran = run("echo hello; exit 3", &folder, Duration::from_secs(50)).await.unwrap();
        assert_eq!((ran.code, ran.output.as_str()), (Some(3), "hello"));
        let slow = if cfg!(windows) { "Start-Sleep 30" } else { "sleep 30" };
        assert!(run(slow, &folder, Duration::from_millis(300)).await.is_err());
    }
}
