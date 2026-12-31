//! Files in Stella's own folder, and nowhere else.

use crate::Result;
use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::{Component, Path, PathBuf};
use std::time::UNIX_EPOCH;

const LARGEST: u64 = 20 * 1024 * 1024;
const MOST_FILES: usize = 1000;

pub struct Folder(PathBuf);

#[derive(Serialize, Debug, PartialEq)]
pub struct File {
    /// Relative to the folder, with forward slashes.
    pub path: String,
    pub size: u64,
    /// Milliseconds since 1970.
    pub changed: u64,
}

fn problem(path: &str, error: std::io::Error) -> String {
    match error.kind() {
        std::io::ErrorKind::NotFound => format!("There is no file \"{path}\"."),
        _ => format!("\"{path}\" could not be used: {error}"),
    }
}

impl Folder {
    pub fn open(path: PathBuf) -> Result<Folder> {
        fs::create_dir_all(&path).map_err(|error| format!("The folder {} could not be created: {error}", path.display()))?;
        // The real path, so that links can be recognised by comparing with it.
        Ok(Folder(path.canonicalize().map_err(|error| error.to_string())?))
    }

    /// Refuses everything that leads out of the folder, also through a link.
    fn find(&self, path: &str) -> Result<PathBuf> {
        let relative = Path::new(path);
        let plain = relative.components().all(|part| matches!(part, Component::Normal(_)));
        // On Windows, "a.txt:b" is a hidden stream of a.txt.
        if path.trim().is_empty() || !plain || path.contains([':', '\0']) {
            return Err(format!("\"{path}\" is not a file in Stella's folder."));
        }
        let full = self.0.join(relative);
        let real = full.ancestors().find_map(|part| part.canonicalize().ok());
        if !real.is_some_and(|real| real.starts_with(&self.0)) {
            return Err(format!("\"{path}\" leads out of Stella's folder."));
        }
        if full.is_symlink() {
            return Err(format!("\"{path}\" is a link to another file."));
        }
        Ok(full)
    }

    /// The last changed first.
    pub fn list(&self) -> Result<Vec<File>> {
        let mut files = Vec::new();
        let mut folders = vec![self.0.clone()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(&folder).map_err(|error| error.to_string())?.flatten() {
                // Links are neither here, so they are left out.
                let Ok(kind) = entry.file_type() else { continue };
                if kind.is_dir() {
                    folders.push(entry.path());
                } else if kind.is_file() && files.len() < MOST_FILES {
                    let (Ok(about), Ok(path)) = (entry.metadata(), entry.path().strip_prefix(&self.0).map(Path::to_path_buf)) else { continue };
                    let changed = about.modified().ok().and_then(|time| time.duration_since(UNIX_EPOCH).ok());
                    files.push(File {
                        path: path.to_string_lossy().replace('\\', "/"),
                        size: about.len(),
                        changed: changed.map_or(0, |time| time.as_millis() as u64),
                    });
                }
            }
        }
        files.sort_by_key(|file| std::cmp::Reverse(file.changed));
        Ok(files)
    }

    pub fn read(&self, path: &str) -> Result<Vec<u8>> {
        let file = fs::File::open(self.find(path)?).map_err(|error| problem(path, error))?;
        let mut bytes = Vec::new();
        file.take(LARGEST + 1).read_to_end(&mut bytes).map_err(|error| problem(path, error))?;
        if bytes.len() as u64 > LARGEST {
            return Err(format!("\"{path}\" is larger than 20 MB."));
        }
        Ok(bytes)
    }

    pub fn write(&self, path: &str, bytes: &[u8]) -> Result<()> {
        if bytes.len() as u64 > LARGEST {
            return Err("Stella saves files of up to 20 MB.".into());
        }
        let full = self.find(path)?;
        if let Some(folder) = full.parent() {
            fs::create_dir_all(folder).map_err(|error| problem(path, error))?;
        }
        // The old file stays whole if this fails halfway.
        let part = full.with_added_extension("part");
        fs::write(&part, bytes).and_then(|()| fs::rename(&part, &full)).map_err(|error| problem(path, error))
    }

    pub fn delete(&self, path: &str) -> Result<()> {
        fs::remove_file(self.find(path)?).map_err(|error| problem(path, error))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_stay_in_the_folder() {
        let base = std::env::temp_dir().join(format!("stella-files-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let folder = Folder::open(base.join("in")).unwrap();
        fs::write(base.join("secret.txt"), "secret").unwrap();

        folder.write("notes/today.txt", b"one").unwrap();
        folder.write("notes/today.txt", b"two").unwrap();
        assert_eq!(folder.read("notes/today.txt").unwrap(), b"two");
        assert_eq!(folder.list().unwrap().iter().map(|file| (file.path.as_str(), file.size)).collect::<Vec<_>>(), [("notes/today.txt", 3)]);

        let outside = base.join("secret.txt").display().to_string();
        for path in ["../secret.txt", "notes/../../secret.txt", outside.as_str(), "", ".", "a.txt:b"] {
            assert!(folder.read(path).is_err(), "{path}");
            assert!(folder.write(path, b"x").is_err(), "{path}");
            assert!(folder.delete(path).is_err(), "{path}");
        }
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&base, base.join("in/out")).unwrap();
            std::os::unix::fs::symlink(base.join("secret.txt"), base.join("in/link.txt")).unwrap();
            assert!(folder.read("out/secret.txt").is_err());
            assert!(folder.write("out/new.txt", b"x").is_err());
            assert!(folder.read("link.txt").is_err());
            assert_eq!(folder.list().unwrap().len(), 1);
        }
        folder.delete("notes/today.txt").unwrap();
        assert!(folder.read("notes/today.txt").unwrap_err().contains("There is no file"));
        fs::remove_dir_all(&base).unwrap();
    }
}
