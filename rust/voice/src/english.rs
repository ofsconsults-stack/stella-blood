//! From English text to the sounds that tiny-tts speaks. It follows the project's own `npm-package/index.js`, and
//! writes numbers, money, times and short forms out in words first.

use crate::sounds::{EDGE, MARKS, SOUNDS, UNKNOWN};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use serde_json::Value;
use std::path::Path;

pub struct English {
    /// The CMU dictionary: `WORD  W ER1 D`, with ` - ` between syllables.
    dictionary: String,
    guess: Guess,
}

/// What the model takes: the sounds, and how strongly each is said.
#[derive(Debug, PartialEq)]
pub struct Spoken {
    pub sounds: Vec<i32>,
    pub tones: Vec<i32>,
}

impl English {
    pub fn open(folder: &Path) -> Result<English, String> {
        let read = |name: &str| std::fs::read_to_string(folder.join(name)).map_err(|error| format!("The voice can't be read: {error}"));
        Ok(English { dictionary: read("cmudict.rep")?, guess: Guess::new(&read("g2p_model.json")?).ok_or("The voice is damaged. Delete it and download it again.")? })
    }

    fn look_up(&self, word: &str) -> Option<Vec<&str>> {
        let start = format!("\n{}  ", word.to_uppercase());
        let line = &self.dictionary[self.dictionary.find(&start)? + start.len()..];
        Some(line.lines().next()?.split(' ').filter(|sound| !matches!(*sound, "" | "-")).collect())
    }

    pub fn sounds(&self, text: &str) -> Spoken {
        // An empty place goes between all sounds.
        let mut spoken = Spoken { sounds: vec![0], tones: vec![0] };
        let mut add = |sound: i32, tone: i32| {
            spoken.sounds.extend([sound, 0]);
            // 7 is where the tones of English start.
            spoken.tones.extend([tone + 7, 0]);
        };
        add(EDGE, 0);
        for piece in pieces(&in_words(text)) {
            match piece {
                Piece::Mark(mark) => add(mark_number(mark), 0),
                Piece::Word(word) => {
                    // The voice learned "don't" as "don", "'" and "t".
                    for (i, part) in word.split('\'').enumerate() {
                        if i > 0 {
                            add(mark_number('\''), 0);
                        }
                        let short_form = part.len() < 6 && part.chars().all(|letter| letter.is_ascii_uppercase());
                        let mut say = |sounds: Vec<&str>| {
                            for sound in sounds {
                                let (name, tone) = match sound.as_bytes().last() {
                                    Some(digit @ b'0'..=b'2') => (&sound[..sound.len() - 1], i32::from(digit - b'0') + 1),
                                    _ => (sound, 0),
                                };
                                let name = if name == "V" { "V".to_string() } else { name.to_lowercase() };
                                add(SOUNDS.iter().find(|(known, _)| *known == name).map_or(UNKNOWN, |(_, number)| *number), tone);
                            }
                        };
                        if part.is_empty() {
                        } else if let Some(sounds) = self.look_up(part) {
                            say(sounds);
                        } else if short_form {
                            part.split_inclusive(|_: char| true).filter_map(|letter| self.look_up(letter)).for_each(say);
                        } else {
                            say(self.guess.sounds(&part.to_lowercase()));
                        }
                    }
                }
            }
        }
        add(EDGE, 0);
        spoken
    }
}

fn mark_number(mark: char) -> i32 {
    MARKS.iter().find(|(known, _)| *known == mark).map_or(UNKNOWN, |(_, number)| *number)
}

enum Piece {
    Word(String),
    Mark(char),
}

fn pieces(text: &str) -> Vec<Piece> {
    let mut all = Vec::new();
    let mut word = String::new();
    let letters: Vec<char> = text.chars().map(plain).chain([' ']).collect();
    for (i, &letter) in letters.iter().enumerate() {
        let inside = letter == '\'' && !word.is_empty() && letters.get(i + 1).is_some_and(char::is_ascii_alphabetic);
        if letter.is_ascii_alphabetic() || inside {
            word.push(letter);
            continue;
        }
        if !word.is_empty() {
            all.push(Piece::Word(std::mem::take(&mut word)));
        }
        let mark = match letter {
            '.' | '!' | '?' | ',' | '…' => letter,
            ';' | ':' | '(' | ')' | '—' | '–' => ',',
            '\n' => '.',
            _ => continue,
        };
        if !matches!(all.last(), None | Some(Piece::Mark(_))) {
            all.push(Piece::Mark(mark));
        }
    }
    all
}

/// The letter without its accent.
fn plain(letter: char) -> char {
    const ACCENTS: [(&str, char); 14] = [
        ("áàâäãåā", 'a'), ("éèêëē", 'e'), ("íìîïī", 'i'), ("óòôöõøō", 'o'), ("úùûüū", 'u'), ("ñ", 'n'), ("ç", 'c'),
        ("ÁÀÂÄÃÅ", 'A'), ("ÉÈÊË", 'E'), ("ÍÌÎÏ", 'I'), ("ÓÒÔÖÕØ", 'O'), ("ÚÙÛÜ", 'U'), ("Ñ", 'N'), ("’‘", '\''),
    ];
    if letter.is_ascii() { letter } else { ACCENTS.iter().find(|(from, _)| from.contains(letter)).map_or(letter, |(_, to)| *to) }
}

const ONES: [&str; 20] = [
    "zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve", "thirteen", "fourteen",
    "fifteen", "sixteen", "seventeen", "eighteen", "nineteen",
];
const TENS: [&str; 10] = ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];

pub fn number(n: u64) -> String {
    let with_rest = |start: String, rest: u64| if rest == 0 { start } else { format!("{start} {}", number(rest)) };
    match n {
        0..20 => ONES[n as usize].into(),
        20..100 => with_rest(TENS[n as usize / 10].into(), n % 10),
        100..1000 => with_rest(format!("{} hundred", number(n / 100)), n % 100),
        _ => {
            let (size, name) = [(1_000_000_000_000, "trillion"), (1_000_000_000, "billion"), (1_000_000, "million"), (1000, "thousand")]
                .into_iter()
                .find(|(size, _)| n >= *size)
                .unwrap_or((1000, "thousand"));
            with_rest(format!("{} {name}", number(n / size)), n % size)
        }
    }
}

fn ordinal(n: u64) -> String {
    let words = number(n);
    let (start, last) = words.rsplit_once(' ').map_or(("", words.as_str()), |(start, last)| (start, last));
    let last = match last {
        "one" => "first".into(),
        "two" => "second".into(),
        "three" => "third".into(),
        "five" => "fifth".into(),
        "eight" => "eighth".into(),
        "nine" => "ninth".into(),
        "twelve" => "twelfth".into(),
        ten if ten.ends_with('y') => format!("{}ieth", &ten[..ten.len() - 1]),
        other => format!("{other}th"),
    };
    format!("{start} {last}").trim().into()
}

fn year(n: u64) -> String {
    match n % 100 {
        0 => format!("{} hundred", number(n / 100)),
        rest @ 1..10 => format!("{} oh {}", number(n / 100), number(rest)),
        rest => format!("{} {}", number(n / 100), number(rest)),
    }
}

/// Digits that are said one by one, such as those after a point.
fn digits(text: &str) -> String {
    text.bytes().filter(u8::is_ascii_digit).map(|digit| ONES[usize::from(digit - b'0')]).collect::<Vec<_>>().join(" ")
}

/// Writes one word with digits, without the marks around it, as it is said.
fn figure(word: &str) -> String {
    let (negative, rest) = word.strip_prefix(['-', '−']).map_or(("", word), |rest| ("minus ", rest));
    let money = [('$', "dollar", "cent"), ('€', "euro", "cent"), ('£', "pound", "penny")].into_iter().find(|(sign, ..)| rest.starts_with(*sign));
    let rest = rest.trim_start_matches(['$', '€', '£']);
    let end = rest.find(|letter: char| !letter.is_ascii_digit() && !matches!(letter, ',' | '.' | ':')).unwrap_or(rest.len());
    let (figures, unit) = rest.split_at(end);
    let figures = figures.trim_end_matches(['.', ',', ':']);
    if let Some((hours, minutes)) = figures.split_once(':') {
        let time = match (hours.parse(), minutes.parse::<u64>()) {
            (Ok(hours), Ok(0)) => format!("{} o'clock", number(hours)),
            (Ok(hours), Ok(minutes @ 1..10)) => format!("{} oh {}", number(hours), number(minutes)),
            (Ok(hours), Ok(minutes)) => format!("{} {}", number(hours), number(minutes)),
            _ => digits(figures),
        };
        return format!("{time} {unit}");
    }
    let grouped = figures.contains(',');
    let clean = figures.replace(',', "");
    let (whole, part) = clean.split_once('.').map_or((clean.as_str(), None), |(whole, part)| (whole, Some(part)));
    let Ok(n) = whole.parse::<u64>() else { return format!("{} {unit}", digits(&clean)) };
    if let Some((_, one, small)) = money {
        let many = |n: u64, name: &str| match (n, name) {
            (1, name) => format!("one {name}"),
            (n, "penny") => format!("{} pence", number(n)),
            (n, name) => format!("{} {name}s", number(n)),
        };
        // "$2.5 million" has a size after it, so it is not cents.
        let cents = part.filter(|part| part.len() == 2).and_then(|part| part.parse().ok()).filter(|cents| *cents > 0);
        return match (cents, part) {
            (Some(cents), _) if n == 0 => format!("{negative}{}", many(cents, small)),
            (Some(cents), _) => format!("{negative}{} and {}", many(n, one), many(cents, small)),
            (None, Some(part)) if part.len() != 2 => format!("{negative}{} point {} {unit} {one}s", number(n), digits(part)),
            _ => format!("{negative}{} {unit}", many(n, one)),
        };
    }
    if part.is_none() && matches!(unit, "st" | "nd" | "rd" | "th") {
        return ordinal(n);
    }
    let said = match part {
        Some(part) => format!("{} point {}", number(n), digits(part)),
        // More dots, as in a version.
        None if whole.len() > 1 && whole.starts_with('0') || whole.len() > 15 => digits(whole),
        None if !grouped && unit.is_empty() && whole.len() == 4 && (1100..2000).contains(&n) || (2010..2100).contains(&n) && !grouped => year(n),
        None => number(n),
    };
    let unit = match unit {
        "%" => "percent",
        "°C" | "°c" => "degrees celsius",
        "°F" | "°f" => "degrees fahrenheit",
        "°" => "degrees",
        "km" => "kilometers",
        "km/h" => "kilometers per hour",
        "cm" => "centimeters",
        "mm" => "millimeters",
        "m" => "meters",
        "kg" => "kilograms",
        "g" => "grams",
        "GB" => "gigabytes",
        "MB" => "megabytes",
        "ms" => "milliseconds",
        "s" => "seconds",
        "am" | "pm" => if unit == "am" { "A M" } else { "P M" },
        other => other,
    };
    format!("{negative}{said} {unit}")
}

pub fn in_words(text: &str) -> String {
    let mut all = Vec::new();
    for word in text.replace('\n', " . ").split_whitespace() {
        let tail = word.len() - word.trim_end_matches(['.', ',', '!', '?', ';', ':', ')', '"', '”', '…']).len();
        let (core, after) = word.split_at(word.len() - tail);
        let head = core.len() - core.trim_start_matches(['(', '"', '“', '[']).len();
        let core = &core[head..];
        let short = match (core.to_lowercase().as_str(), after.starts_with('.')) {
            ("mr", _) => Some("mister"),
            ("mrs", _) => Some("missus"),
            ("dr", true) => Some("doctor"),
            ("vs", _) => Some("versus"),
            ("e.g", _) => Some("for example"),
            ("i.e", _) => Some("that is"),
            ("etc", _) => Some("et cetera"),
            ("&", _) | ("+", _) => Some("and"),
            ("=", _) => Some("equals"),
            ("%", _) => Some("percent"),
            _ => None,
        };
        let ends_short = short.is_some() && after == ".";
        all.push(match short {
            Some(words) => words.to_string(),
            None if core.contains(|letter: char| letter.is_ascii_digit()) => {
                // "3-5" and "2026-01-05" are several numbers, "-5" is one.
                let mut parts = Vec::new();
                let (sign, rest) = if core.starts_with('-') { core.split_at(1) } else { ("", core) };
                for (i, part) in rest.split(['-', '–', '/', '=', '*', '×']).filter(|part| !part.is_empty()).enumerate() {
                    let part = if i == 0 { format!("{sign}{part}") } else { part.to_string() };
                    let starts = part.trim_start_matches(['-', '−', '$', '€', '£']);
                    parts.push(if starts.starts_with(|letter: char| letter.is_ascii_digit()) {
                        figure(&part)
                    } else {
                        // Letters, then figures, as in "K2".
                        let at = part.find(|letter: char| letter.is_ascii_digit()).unwrap_or(part.len());
                        format!("{} {}", &part[..at], if at < part.len() { figure(&part[at..]) } else { String::new() })
                    });
                }
                parts.join(" ")
            }
            None => core.replace(['-', '/', '_'], " "),
        });
        if !ends_short && !after.is_empty() {
            all.push(after.to_string());
        }
    }
    all.join(" ").split_whitespace().collect::<Vec<_>>().join(" ")
}

/// Guesses how a word sounds that is not in the dictionary. A small network from the project g2p_en: it reads the
/// letters one by one, and then says the sounds one by one.
struct Guess {
    letters: Vec<String>,
    sounds: Vec<String>,
    read: Cell,
    say: Cell,
    choose: Vec<f32>,
    choose_add: Vec<f32>,
}

struct Cell {
    known: Vec<f32>,
    from_input: Vec<f32>,
    from_state: Vec<f32>,
    add_input: Vec<f32>,
    add_state: Vec<f32>,
}

const WIDTH: usize = 256;

impl Cell {
    fn step(&self, item: usize, state: &[f32]) -> Vec<f32> {
        let input = &self.known[item * WIDTH..][..WIDTH];
        let through = |weights: &[f32], add: &[f32], values: &[f32], row: usize| {
            add[row] + weights[row * WIDTH..][..WIDTH].iter().zip(values).map(|(a, b)| a * b).sum::<f32>()
        };
        let a = |row| through(&self.from_input, &self.add_input, input, row);
        let b = |row| through(&self.from_state, &self.add_state, state, row);
        let gate = |x: f32| 1.0 / (1.0 + (-x).exp());
        (0..WIDTH)
            .map(|i| {
                let reset = gate(a(i) + b(i));
                let keep = gate(a(WIDTH + i) + b(WIDTH + i));
                let new = (a(2 * WIDTH + i) + reset * b(2 * WIDTH + i)).tanh();
                (1.0 - keep) * new + keep * state[i]
            })
            .collect()
    }
}

impl Guess {
    fn new(json: &str) -> Option<Guess> {
        let file: Value = serde_json::from_str(json).ok()?;
        let numbers = |name: &str, length: usize| -> Option<Vec<f32>> {
            let bytes = BASE64.decode(file[name]["data"].as_str()?).ok()?;
            let all: Vec<f32> = bytes.as_chunks::<4>().0.iter().map(|four| f32::from_le_bytes(*four)).collect();
            (all.len() == length).then_some(all)
        };
        let names = |name: &str| -> Option<Vec<String>> { file[name].as_array()?.iter().map(|text| Some(text.as_str()?.to_string())).collect() };
        let (letters, sounds) = (names("graphemes")?, names("phonemes")?);
        let cell = |name: &str, items: usize| -> Option<Cell> {
            Some(Cell {
                known: numbers(&format!("{name}_emb"), items * WIDTH)?,
                from_input: numbers(&format!("{name}_w_ih"), 3 * WIDTH * WIDTH)?,
                from_state: numbers(&format!("{name}_w_hh"), 3 * WIDTH * WIDTH)?,
                add_input: numbers(&format!("{name}_b_ih"), 3 * WIDTH)?,
                add_state: numbers(&format!("{name}_b_hh"), 3 * WIDTH)?,
            })
        };
        let (read, say) = (cell("enc", letters.len())?, cell("dec", sounds.len())?);
        Some(Guess { read, say, choose: numbers("fc_w", sounds.len() * WIDTH)?, choose_add: numbers("fc_b", sounds.len())?, letters, sounds })
    }

    fn sounds(&self, word: &str) -> Vec<&str> {
        let place = |letter: &str| self.letters.iter().position(|known| known == letter).unwrap_or(1);
        let mut state = vec![0.0; WIDTH];
        for letter in word.chars().take(40).map(|letter| letter.to_string()).chain(["</s>".to_string()]) {
            state = self.read.step(place(&letter), &state);
        }
        let mut all = Vec::new();
        // The second is the start, the third the end.
        let mut last = 2;
        for _ in 0..20 {
            state = self.say.step(last, &state);
            let score = |i: usize| self.choose_add[i] + self.choose[i * WIDTH..][..WIDTH].iter().zip(&state).map(|(a, b)| a * b).sum::<f32>();
            last = (0..self.sounds.len()).max_by(|a, b| score(*a).total_cmp(&score(*b))).unwrap_or(3);
            if last == 3 {
                break;
            }
            all.push(self.sounds[last].as_str());
        }
        all
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn figures_become_words() {
        for (text, words) in [
            ("It is 31°C, 70% humid.", "It is thirty one degrees celsius , seventy percent humid ."),
            ("In 1999 and 2026, at 3:05 pm", "In nineteen ninety nine and twenty twenty six , at three oh five pm"),
            ("$5.50 or £1", "five dollars and fifty cents or one pound"),
            ("the 21st of 1,250", "the twenty first of one thousand two hundred fifty"),
            ("3.14, -5 and 3-5", "three point one four , minus five and three five"),
            ("Dr. Smith, e.g. K2", "doctor Smith , for example K two"),
        ] {
            assert_eq!(in_words(text), words);
        }
    }
}
