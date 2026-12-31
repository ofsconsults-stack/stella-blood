//! Loudness, brightness and the keys for music, with what each system brings along.

use crate::{Result, apps::hidden};
use std::process::{Command, Stdio};

/// Runs a program of the system and waits for its end.
fn run(program: &str, words: &[&str]) -> bool {
    let mut command = Command::new(program);
    command.args(words).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    hidden(&mut command).status().is_ok_and(|status| status.success())
}

fn script(text: &str) -> bool {
    run("powershell.exe", &["-NoProfile", "-NonInteractive", "-Command", text])
}

/// `value` is a number from 0 to 100, `up`, `down` or `mute`, or for `media`: `play`, `next` or `previous`.
pub fn control(what: &str, value: &str) -> Result<()> {
    let percent = value.parse::<u8>().ok().filter(|percent| *percent <= 100);
    // Nothing else ever reaches a command.
    let known = match what {
        "volume" => percent.is_some() || matches!(value, "up" | "down" | "mute"),
        "brightness" => percent.is_some(),
        "media" => matches!(value, "play" | "next" | "previous"),
        _ => false,
    };
    if !known {
        return Err("This can't be controlled.".into());
    }
    let done = if cfg!(windows) {
        windows(what, value, percent)
    } else if cfg!(target_os = "macos") {
        mac(what, value)
    } else {
        linux(what, value)
    };
    match (done, what) {
        (true, _) => Ok(()),
        (_, "brightness") => Err("This screen doesn't let programs change its brightness. Use its own buttons.".into()),
        (_, "media") => Err("The player on this computer can't be controlled.".into()),
        _ => Err("The volume of this computer can't be changed.".into()),
    }
}

/// Windows has no command for this, but it has keys. Each press changes the volume by 2 percent.
fn windows(what: &str, value: &str, percent: Option<u8>) -> bool {
    let press = |key: u8, times: u8| format!("1..{times} | ForEach-Object {{ $k.SendKeys([char]{key}) }}; ");
    let keys = match (what, value, percent) {
        ("brightness", _, Some(percent)) => {
            return script(&format!(
                "$ErrorActionPreference = 'Stop'; Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods | Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{{ Timeout = [uint32]1; Brightness = [byte]{percent} }}"
            ));
        }
        ("volume", _, Some(percent)) if percent < 2 => press(174, 50),
        ("volume", _, Some(percent)) => press(174, 50) + &press(175, percent / 2),
        (_, "up", _) => press(175, 5),
        (_, "down", _) => press(174, 5),
        (_, "mute", _) => press(173, 1),
        (_, "next", _) => press(176, 1),
        (_, "previous", _) => press(177, 1),
        _ => press(179, 1),
    };
    script(&format!("$ErrorActionPreference = 'Stop'; $k = New-Object -ComObject WScript.Shell; {keys}"))
}

fn mac(what: &str, value: &str) -> bool {
    let now = "output volume of (get volume settings)";
    let text = match (what, value) {
        ("volume", "up") => format!("set volume output volume ({now} + 10)"),
        ("volume", "down") => format!("set volume output volume ({now} - 10)"),
        ("volume", "mute") => "set volume output muted (not (output muted of (get volume settings)))".into(),
        ("volume", percent) => format!("set volume output volume {percent}"),
        _ => return false,
    };
    run("osascript", &["-e", &text])
}

fn linux(what: &str, value: &str) -> bool {
    match (what, value) {
        ("brightness", percent) => run("brightnessctl", &["set", &format!("{percent}%")]),
        ("media", "play") => run("playerctl", &["play-pause"]),
        ("media", other) => run("playerctl", &[other]),
        (_, "mute") => run("wpctl", &["set-mute", "@DEFAULT_AUDIO_SINK@", "toggle"]) || run("pactl", &["set-sink-mute", "@DEFAULT_SINK@", "toggle"]),
        (_, value) => {
            let (new, old) = match value {
                "up" => ("10%+".into(), "+10%".into()),
                "down" => ("10%-".into(), "-10%".into()),
                percent => (format!("{percent}%"), format!("{percent}%")),
            };
            run("wpctl", &["set-volume", "-l", "1", "@DEFAULT_AUDIO_SINK@", &new]) || run("pactl", &["set-sink-volume", "@DEFAULT_SINK@", &old])
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_known_words_reach_the_system() {
        for (what, value) in [("volume", "101"), ("volume", "5; rm"), ("brightness", "up"), ("media", "stop"), ("power", "1")] {
            assert_eq!(control(what, value).unwrap_err(), "This can't be controlled.");
        }
    }
}
