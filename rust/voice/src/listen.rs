//! Listens to a conversation: Silero VAD tells speech from other sounds, tinyasr writes down what was said, and the
//! rules in `core/turns.blood` decide whose turn it is.

use crate::Volume;
use serde_json::{Value, json};
use std::path::Path;
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::time::{Duration, Instant};
use tinyasr::{Event, Models, Options, Session, Vad, VadState, Word};

/// 32 ms at 16 kHz, which Silero takes at once.
const FRAME: usize = 512;
/// A sentence starts a little before the first sound that is surely speech.
const BEFORE: usize = 16 * FRAME;
/// The room goes on sounding for a moment after Stella has stopped.
const ECHO: Duration = Duration::from_millis(300);

pub enum Heard {
    /// 16,000 samples per second.
    Sound(Vec<f32>),
    /// Stella starts or ends speaking.
    Speaking(bool),
    End,
}

/// See `core/turns.blood`: an event, a value and milliseconds go in, and what to do comes out.
pub type Turn = Box<dyn FnMut(u32, f32, u32) -> u32 + Send>;

const HEAR_FRAME: u32 = 0;
const HEAR_SENTENCE_END: u32 = 1;
const HEAR_REPLY_STARTED: u32 = 2;
const HEAR_REPLY_ENDED: u32 = 3;

const LISTEN: u32 = 1;
const REPLY: u32 = 2;
const KEEP_LISTENING: u32 = 3;
const LOWER_VOLUME: u32 = 4;
const RESTORE_VOLUME: u32 = 5;
const STOP_SPEAKING: u32 = 6;

pub struct Listen<'a> {
    /// The files of the ear and of the language.
    pub vad: &'a Path,
    pub words: &'a Path,
    pub language: &'a str,
    /// Listen while Stella speaks. Without headphones, it would hear itself.
    pub interrupt: bool,
}

/// The words so far. The last ones may still change.
#[derive(Default)]
struct Text {
    sure: Vec<Word>,
    open: Vec<Word>,
}

impl Text {
    /// Returns how likely the sentence is complete, if that is known now.
    fn take(&mut self, events: Vec<Event>) -> Option<f32> {
        let mut complete = None;
        for event in events {
            match event {
                Event::Commit(words) => {
                    self.sure.extend(words);
                    self.open.clear();
                }
                Event::Replace(words) => self.sure = words,
                Event::Partial { open, tail } => self.open = open.into_iter().chain(tail).collect(),
                Event::Eou { p, .. } => complete = Some(p),
            }
        }
        complete
    }

    fn text(&self) -> String {
        let mut text = String::new();
        for word in self.sure.iter().chain(&self.open) {
            if !word.join && !text.is_empty() {
                text.push(' ');
            }
            text.push_str(&word.text);
        }
        text.trim().to_string()
    }
}

/// Runs until `Heard::End`, or until `tell` returns false. `start` opens the microphone, which stays open as long as
/// what it returns.
///
/// Tells `ready`, `listening`, `words` with a text that may change, `heard` with the final one, `more` if the user goes
/// on before Stella has answered, and `interrupted`.
pub fn listen<T>(with: Listen, mut turn: Turn, inbox: &Receiver<Heard>, start: impl FnOnce() -> Result<T, String>, mut tell: impl FnMut(Value) -> bool, volume: &Volume) -> Result<(), String> {
    let mut models = Models::load_file(with.words, with.vad).map_err(|error| format!("The files for listening can't be used: {error}"))?;
    let cores = std::thread::available_parallelism().map_or(1, usize::from);
    models.set_threads(cores.div_ceil(2).min(4));
    let ear = std::fs::read(with.vad).ok().and_then(|bytes| Vad::from_onnx(&bytes).ok()).ok_or("The files for listening can't be used.")?;
    let mut ear_state = VadState::new();
    let began = Instant::now();
    let session = || {
        let clock: Box<dyn Fn() -> f64> = Box::new(move || began.elapsed().as_secs_f64());
        Session::new(&models, with.language, Options { clock: Some(clock), low_cpu: cores <= 4, ..Options::default() })
    };
    // A wrong language should fail now, not at the first word.
    drop(session()?);

    let _microphone = start()?;
    let mut going = tell(json!({"kind": "ready"}));
    let (mut sound, mut recent): (Vec<f32>, Vec<f32>) = Default::default();
    let mut sentence: Option<(Session, Text)> = None;
    let mut speaking = false;
    let mut deaf_until = Instant::now();
    while going {
        match inbox.recv_timeout(Duration::from_secs(5)) {
            Ok(Heard::Sound(new)) => sound.extend(new),
            Ok(Heard::Speaking(starts)) => {
                speaking = starts;
                deaf_until = Instant::now() + ECHO;
                volume.set(1.0);
                if turn(if starts { HEAR_REPLY_STARTED } else { HEAR_REPLY_ENDED }, 0.0, 0) == STOP_SPEAKING {
                    going = tell(json!({"kind": "interrupted"}));
                }
                continue;
            }
            Err(RecvTimeoutError::Timeout) => return Err("No sound comes from the microphone. Check that it is connected, and that Stella may use it.".into()),
            Ok(Heard::End) | Err(RecvTimeoutError::Disconnected) => break,
        }
        let whole = sound.len() / FRAME * FRAME;
        for frame in sound.drain(..whole).collect::<Vec<_>>().chunks(FRAME) {
            if !with.interrupt && (speaking || Instant::now() < deaf_until) {
                recent.clear();
                continue;
            }
            let action = turn(HEAR_FRAME, ear.chunk(&mut ear_state, frame), 32);
            match action {
                LISTEN | KEEP_LISTENING | STOP_SPEAKING => {
                    let mut new = session()?;
                    let mut text = Text::default();
                    text.take(new.push(&recent));
                    sentence = Some((new, text));
                    let kind = match action {
                        LISTEN => "listening",
                        KEEP_LISTENING => "more",
                        _ => "interrupted",
                    };
                    going = tell(json!({"kind": kind}));
                }
                LOWER_VOLUME => volume.set(0.3),
                RESTORE_VOLUME => volume.set(1.0),
                _ => {}
            }
            if let Some((session, text)) = &mut sentence {
                let before = text.text();
                if let Some(complete) = text.take(session.push(frame)) {
                    turn(HEAR_SENTENCE_END, complete, 0);
                }
                let now = text.text();
                if now != before {
                    going = tell(json!({"kind": "words", "text": now}));
                }
            }
            if action == REPLY && let Some((mut session, mut text)) = sentence.take() {
                text.take(session.finish());
                let text = text.text();
                // A cough is not a question.
                if text.is_empty() {
                    turn(HEAR_REPLY_ENDED, 0.0, 0);
                }
                going = tell(json!({"kind": "heard", "text": text}));
            }
            recent.extend_from_slice(frame);
            let extra = recent.len().saturating_sub(BEFORE);
            recent.drain(..extra);
        }
    }
    Ok(())
}
