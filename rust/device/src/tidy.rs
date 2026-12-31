//! Sorts the files of a full folder into folders by their kind. It never deletes or renames anything.

use crate::Result;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;

const KINDS: [(&str, &str); 6] = [
    ("Pictures", "jpg jpeg png gif webp bmp svg heic tif tiff avif"),
    ("Videos", "mp4 mkv mov avi webm m4v"),
    ("Music", "mp3 wav flac m4a ogg aac opus"),
    ("Documents", "pdf doc docx odt rtf txt md xls xlsx ods csv ppt pptx odp epub"),
    ("Archives", "zip rar 7z tar gz xz bz2"),
    ("Installers", "exe msi dmg pkg deb rpm appimage apk msix"),
];

/// A file that has moved, or would.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Move {
    pub name: String,
    pub kind: String,
}

/// What would move. Files of other kinds, and those that a program has just written, stay.
pub fn plan(folder: &Path) -> Result<Vec<Move>> {
    let entries = fs::read_dir(folder).map_err(|error| format!("The folder can't be read: {error}"))?;
    let mut moves: Vec<Move> = entries
        .flatten()
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .filter(|entry| entry.metadata().and_then(|about| about.modified()).is_ok_and(|time| time.elapsed().is_ok_and(|age| age.as_secs() > 60)))
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let ending = Path::new(&name).extension()?.to_str()?.to_lowercase();
            let (kind, _) = KINDS.iter().find(|(_, endings)| endings.split(' ').any(|one| one == ending))?;
            (!name.starts_with('.')).then(|| Move { name, kind: kind.to_string() })
        })
        .collect();
    moves.sort_by(|a, b| (&a.kind, &a.name).cmp(&(&b.kind, &b.name)));
    Ok(moves)
}

/// Moves files into their folders, or `back` from there. Returns those that moved. A file never replaces another.
pub fn apply(folder: &Path, moves: Vec<Move>, back: bool) -> Vec<Move> {
    let good = |one: &Move| KINDS.iter().any(|(kind, _)| *kind == one.kind) && !one.name.is_empty() && !one.name.contains(['/', '\\', ':', '\0']) && one.name != "..";
    let done = |one: &Move| {
        let (outside, inside) = (folder.join(&one.name), folder.join(&one.kind).join(&one.name));
        let (from, to) = if back { (inside, outside) } else { (outside, inside) };
        if to.exists() || !from.is_file() || fs::create_dir_all(folder.join(&one.kind)).is_err() || fs::rename(from, to).is_err() {
            return false;
        }
        // Only an empty folder can be removed like this.
        let _ = if back { fs::remove_dir(folder.join(&one.kind)) } else { Ok(()) };
        true
    };
    moves.into_iter().filter(|one| good(one) && done(one)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{Duration, SystemTime};

    #[test]
    fn a_folder_is_sorted_and_put_back() {
        let folder = std::env::temp_dir().join(format!("stella-tidy-{}", std::process::id()));
        fs::create_dir_all(folder.join("Pictures")).unwrap();
        for name in ["a.JPG", "b.pdf", "c.unknown", "new.zip", "twin.png"] {
            fs::write(folder.join(name), name).unwrap();
            if name != "new.zip" {
                let file = fs::File::options().write(true).open(folder.join(name)).unwrap();
                file.set_modified(SystemTime::now() - Duration::from_secs(600)).unwrap();
            }
        }
        fs::write(folder.join("Pictures/twin.png"), "another").unwrap();
        let moves = plan(&folder).unwrap();
        assert_eq!(moves.iter().map(|one| one.name.as_str()).collect::<Vec<_>>(), ["b.pdf", "a.JPG", "twin.png"]);
        let moved = apply(&folder, moves, false);
        assert_eq!(moved.len(), 2);
        assert!(folder.join("Pictures/a.JPG").exists() && folder.join("twin.png").exists());
        assert_eq!(fs::read_to_string(folder.join("Pictures/twin.png")).unwrap(), "another");
        assert_eq!(apply(&folder, moved, true).len(), 2);
        assert!(folder.join("a.JPG").exists() && !folder.join("Documents").exists());
        let bad = Move { name: "../x.png".into(), kind: "Pictures".into() };
        assert!(apply(&folder, vec![bad, Move { name: "a.JPG".into(), kind: "..".into() }], false).is_empty());
        fs::remove_dir_all(folder).unwrap();
    }
}
