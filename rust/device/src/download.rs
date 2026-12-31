//! Large files, such as models. A download that was interrupted goes on where it ended.

use crate::{Result, client};
use reqwest::{StatusCode, Url, redirect::Policy};
use sha2::{Digest, Sha256};
use std::fs::{File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use std::time::{Duration, Instant};

fn problem(error: std::io::Error) -> String {
    format!("The download could not be saved: {error}")
}

fn digest(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let mut hash = Sha256::new();
    let mut part = vec![0; 1 << 20];
    loop {
        match file.read(&mut part)? {
            0 => return Ok(hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect()),
            length => hash.update(&part[..length]),
        }
    }
}

/// Moves the finished part to its place, if it is exactly the file that was promised.
fn finish(part: &Path, to: &Path, sha256: &str) -> Result<()> {
    if digest(part).map_err(problem)? != sha256.to_lowercase() {
        std::fs::remove_file(part).map_err(problem)?;
        return Err("The downloaded file is damaged or was changed. Download it again.".into());
    }
    std::fs::rename(part, to).map_err(problem)
}

/// `progress` gets the bytes that are done and the size of the file. It returns false to stop. Returns whether the file is complete.
pub async fn file(url: &str, sha256: &str, to: &Path, progress: impl Fn(u64, u64) -> bool + Send) -> Result<bool> {
    let url = Url::parse(url).ok().filter(|url| url.scheme() == "https").ok_or("Models are only downloaded from https addresses.")?;
    let host = url.host_str().unwrap_or_default().to_string();
    let lost = |error: reqwest::Error| format!("The connection to {host} was lost: {}. Try again to go on from here.", error.without_url());
    let part = to.with_extension("part");
    let mut done = part.metadata().map_or(0, |data| data.len());

    let client = client().https_only(true).redirect(Policy::limited(5)).connect_timeout(Duration::from_secs(20)).read_timeout(Duration::from_secs(60));
    let mut request = client.build().map_err(|error| error.to_string())?.get(url.clone());
    if done > 0 {
        request = request.header("range", format!("bytes={done}-"));
    }
    let mut response = request.send().await.map_err(lost)?;
    match response.status() {
        StatusCode::PARTIAL_CONTENT => {}
        // Nothing was left to load.
        StatusCode::RANGE_NOT_SATISFIABLE if done > 0 => {}
        StatusCode::OK => done = 0,
        status => return Err(format!("{host} answered with error {}.", status.as_u16())),
    }
    if response.status() != StatusCode::RANGE_NOT_SATISFIABLE {
        let total = done + response.content_length().unwrap_or(0);
        let mut file = OpenOptions::new().create(true).write(true).append(done > 0).truncate(done == 0).open(&part).map_err(problem)?;
        let mut told = Instant::now();
        while let Some(bytes) = response.chunk().await.map_err(lost)? {
            file.write_all(&bytes).map_err(problem)?;
            done += bytes.len() as u64;
            if told.elapsed() > Duration::from_millis(250) {
                told = Instant::now();
                if !progress(done, total) {
                    return Ok(false);
                }
            }
        }
        progress(done, total);
    }
    let (to, sha256) = (to.to_owned(), sha256.to_owned());
    tokio::task::spawn_blocking(move || finish(&part, &to, &sha256)).await.map_err(|error| error.to_string())??;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_changed_file_is_thrown_away() {
        let folder = std::env::temp_dir().join(format!("stella-download-{}", std::process::id()));
        std::fs::create_dir_all(&folder).unwrap();
        let (part, to) = (folder.join("m.part"), folder.join("m.gguf"));
        std::fs::write(&part, "abc").unwrap();
        assert!(finish(&part, &to, "00").is_err());
        assert!(!part.exists() && !to.exists());
        std::fs::write(&part, "abc").unwrap();
        finish(&part, &to, "BA7816BF8F01CFEA414140DE5DAE2223B00361A396177A9CB410FF61F20015AD").unwrap();
        assert!(!part.exists() && to.exists());
        assert!(file("http://example.com/x", "", &to, |_, _| true).await.is_err());
        std::fs::remove_dir_all(&folder).unwrap();
    }
}
