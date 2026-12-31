//! Listening and speaking. Everything runs on this device, with files that the user downloads once.

#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod english;
mod listen;
mod parts;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod sound;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod sounds;
#[cfg(not(any(target_os = "android", target_os = "ios")))]
mod speak;

pub use listen::{Heard, Turn};
use listen::Listen;
pub use parts::Part;
use parts::{EAR, LANGUAGES, LISTENERS};
use serde_json::{Value, json};
#[cfg(not(any(target_os = "android", target_os = "ios")))]
pub use speak::{RATE, Speaker};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex, MutexGuard};

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// How loud Stella speaks, from 0 to 1.
#[derive(Clone)]
pub struct Volume(Arc<AtomicU32>);

impl Default for Volume {
    fn default() -> Volume {
        Volume(Arc::new(AtomicU32::new(1f32.to_bits())))
    }
}

impl Volume {
    pub fn set(&self, volume: f32) {
        self.0.store(volume.to_bits(), Ordering::Relaxed);
    }
    pub fn get(&self) -> f32 {
        f32::from_bits(self.0.load(Ordering::Relaxed))
    }
}

pub struct Voice {
    folder: PathBuf,
    /// Where the sound goes, while Stella listens.
    inbox: Mutex<Option<Sender<Heard>>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    speaker: Mutex<Option<Speaker>>,
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    loudspeaker: sound::Loudspeaker,
    #[cfg(any(target_os = "android", target_os = "ios"))]
    volume: Volume,
}

fn listener(language: &str) -> Result<&'static Part, String> {
    let known = LANGUAGES.iter().find(|(code, ..)| *code == language).ok_or("Stella doesn't understand this language when it is spoken.")?;
    Ok(&LISTENERS[known.2])
}

/// All files that a conversation in this language needs.
fn parts(language: &str) -> Result<Vec<&'static Part>, String> {
    let mut all = vec![listener(language)?, &EAR];
    if language == "en" && cfg!(not(any(target_os = "android", target_os = "ios"))) {
        all.extend(&parts::MOUTH);
    }
    Ok(all)
}

impl Voice {
    pub fn new(folder: PathBuf) -> Voice {
        Voice {
            folder,
            inbox: Mutex::default(),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            speaker: Mutex::default(),
            #[cfg(not(any(target_os = "android", target_os = "ios")))]
            loudspeaker: sound::Loudspeaker::default(),
            #[cfg(any(target_os = "android", target_os = "ios"))]
            volume: Volume::default(),
        }
    }

    fn here(&self, part: &Part) -> bool {
        self.folder.join(part.name).exists()
    }

    /// `size` is what is still to be downloaded for a language, and 0 if it is ready.
    pub fn languages(&self) -> Vec<Value> {
        let size = |code| parts(code).map_or(0, |all| all.iter().filter(|part| !self.here(part)).map(|part| part.size).sum::<u64>());
        LANGUAGES.iter().map(|(code, name, _)| json!({"code": code, "name": name, "size": size(code)})).collect()
    }

    /// What is still missing, and where each download goes. `unpack` it after that.
    pub fn missing(&self, language: &str) -> Result<Vec<(&'static Part, PathBuf)>, String> {
        std::fs::create_dir_all(&self.folder).map_err(|error| format!("Stella could not create the folder for voice: {error}"))?;
        let place = |part: &Part| self.folder.join(if part.url.ends_with(".gz") { format!("{}.gz", part.name) } else { part.name.to_string() });
        Ok(parts(language)?.into_iter().filter(|part| !self.here(part)).map(|part| (part, place(part))).collect())
    }

    pub fn unpack(&self, part: &Part, from: &Path) -> Result<(), String> {
        let to = self.folder.join(part.name);
        if from == to {
            return Ok(());
        }
        let half = self.folder.join(format!("{}.half", part.name));
        let unpacked = File::open(from).and_then(|packed| std::io::copy(&mut flate2::read::GzDecoder::new(packed), &mut File::create(&half)?));
        // Only a whole file gets its name.
        unpacked.and_then(|_| std::fs::rename(&half, &to)).and_then(|()| std::fs::remove_file(from)).map_err(|error| format!("The voice could not be saved: {error}"))
    }

    /// Deletes all files of voice.
    pub fn delete(&self) -> Result<(), String> {
        self.end();
        self.rest();
        match std::fs::remove_dir_all(&self.folder) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(format!("The files of voice could not be deleted: {error}")),
            _ => Ok(()),
        }
    }

    /// Listens until `end`. See `listen::listen` for what it tells.
    pub fn listen(&self, language: &str, interrupt: bool, turn: Turn, tell: impl FnMut(Value) -> bool) -> Result<(), String> {
        let words = self.folder.join(listener(language)?.name);
        let (sender, inbox) = channel();
        {
            let mut open = lock(&self.inbox);
            if open.is_some() {
                return Err("Stella is already listening.".into());
            }
            *open = Some(sender.clone());
        }
        let with = Listen { vad: &self.folder.join(EAR.name), words: &words, language, interrupt };
        #[cfg(not(any(target_os = "android", target_os = "ios")))]
        let result = {
            let start = || sound::microphone(move |sound| drop(sender.send(Heard::Sound(sound))));
            listen::listen(with, turn, &inbox, start, tell, &self.loudspeaker.volume)
        };
        // The phone starts its microphone when it is told `ready`, and calls `hear`.
        #[cfg(any(target_os = "android", target_os = "ios"))]
        let result = listen::listen(with, turn, &inbox, || Ok(drop(sender)), tell, &self.volume);
        *lock(&self.inbox) = None;
        self.rest();
        result
    }

    /// Sound from the microphone of a phone, with 16,000 samples per second.
    pub fn hear(&self, sound: Vec<f32>) {
        self.send(Heard::Sound(sound));
    }

    pub fn speaking(&self, starts: bool) {
        self.send(Heard::Speaking(starts));
    }

    pub fn end(&self) {
        self.send(Heard::End);
    }

    fn send(&self, heard: Heard) {
        if let Some(inbox) = &*lock(&self.inbox) {
            let _ = inbox.send(heard);
        }
    }
}

#[cfg(not(any(target_os = "android", target_os = "ios")))]
impl Voice {
    /// Says a sentence in English. `ready` is called when the next one may follow, and this returns when it was heard.
    pub fn say(&self, text: &str, ready: impl FnOnce()) -> Result<(), String> {
        let samples = {
            let mut speaker = lock(&self.speaker);
            if speaker.is_none() {
                *speaker = Some(Speaker::open(&self.folder)?);
            }
            match &*speaker {
                Some(speaker) => speaker.speak(text)?,
                None => Vec::new(),
            }
        };
        ready();
        self.loudspeaker.play(samples)
    }

    pub fn hush(&self) {
        self.loudspeaker.hush();
    }

    /// Frees the memory of the voice.
    fn rest(&self) {
        self.hush();
        *lock(&self.speaker) = None;
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
impl Voice {
    pub fn say(&self, _text: &str, _ready: impl FnOnce()) -> Result<(), String> {
        Err("Phones speak with their own voice.".into())
    }
    pub fn hush(&self) {}
    fn rest(&self) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_language_has_its_file() {
        for (code, name, place) in LANGUAGES {
            assert!(LISTENERS[*place].name.trim_end_matches(".tzf").split('-').any(|language| language == *code), "{name}");
        }
        assert!(listener("xx").is_err());
    }

    /// Stella says a sentence, and must understand itself. Needs the files, see `tools/ci/voice.sh`.
    #[test]
    fn stella_understands_itself() {
        let Some(folder) = std::env::var_os("STELLA_VOICE").map(PathBuf::from) else { return };
        let speaker = Speaker::open(&folder).unwrap();
        let began = std::time::Instant::now();
        let speech = speaker.speak("Good morning. The weather is nice today, and I feel very relaxed.").unwrap();
        let (took, seconds) = (began.elapsed().as_secs_f32(), speech.len() as f32 / RATE as f32);
        assert!((2.0..12.0).contains(&seconds), "{seconds} s");

        let mut mono = sound::ToMono::new(RATE);
        let mut heard = vec![0.0; 16_000];
        speech.iter().for_each(|sample| mono.add(*sample, &mut heard));
        heard.extend(vec![0.0; 48_000]);
        let (sender, inbox) = channel();
        heard.chunks(480).for_each(|sound| sender.send(Heard::Sound(sound.to_vec())).unwrap());
        sender.send(Heard::End).unwrap();

        // The rules of the core in short: speech starts a turn, and a second of silence ends it.
        let (mut talking, mut silence) = (false, 0);
        let turn: Turn = Box::new(move |event, value, ms| {
            if event != 0 {
                return 0;
            }
            silence = if value > 0.5 { 0 } else { silence + ms };
            match (talking, value > 0.5) {
                (false, true) => {
                    talking = true;
                    1
                }
                (true, false) if silence > 1000 => {
                    talking = false;
                    2
                }
                _ => 0,
            }
        });
        let mut told = Vec::new();
        let with = Listen { vad: &folder.join(EAR.name), words: &folder.join(listener("en").unwrap().name), language: "en", interrupt: true };
        let began = std::time::Instant::now();
        listen::listen(with, turn, &inbox, || Ok(()), |event| { told.push(event); true }, &Volume::default()).unwrap();
        let listened = began.elapsed().as_secs_f32();
        let text = told.iter().filter(|event| event["kind"] == "heard").filter_map(|event| event["text"].as_str()).collect::<Vec<_>>().join(" ");
        println!("::notice title=Voice::{seconds:.1} s of speech were made in {took:.2} s and understood in {listened:.2} s: {text}");
        for word in ["morning", "weather", "today", "relaxed"] {
            assert!(text.to_lowercase().contains(word), "{text}");
        }
    }
}
