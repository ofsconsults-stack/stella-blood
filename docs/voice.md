# Voice

| Job | Desktop | Phone |
|---|---|---|
| Speech to text | [tinyasr](https://github.com/dkaraush/tinyasr), in `rust/voice` | The same |
| Is someone speaking? | Silero VAD, which tinyasr runs itself | The same |
| Whose turn is it? | `core/turns.blood` | The same |
| Text to speech, English | [tiny-tts](https://github.com/tronghieuit/tiny-tts) with RTen, a small runtime in Rust | The phone's own voice, through `expo-speech` |
| Text to speech, other languages | The system's voices | The phone's own voices |
| Microphone | `cpal` | Android `VOICE_COMMUNICATION` input, which takes out echo where the phone can |

`shared/voice/voice.ts` holds the conversation for both apps: words go through the same chat as typed ones, and the
answer is spoken sentence by sentence while it is still being written.

## State (2026-12-31)

- Tested on a build machine: 6.1 s of English speech were made in 0.34 s and understood in 0.85 s, word for word
  (`tools/ci/voice.sh`). The screens are tested with a pretend microphone.
- **Not tested yet: a real microphone, a real room, and any language but English.**
- Without headphones, Stella doesn't listen while it speaks, because it would hear itself. Echo cancelling on desktop is
  still missing. "Skip" ends an answer early.

## Facts that shaped this (checked 2026-12-31)

- tinyasr knows 75 languages. A language model is about 30 to 38 MiB to download and takes about 120 MiB of memory.
- tinyasr contains its own code for Silero VAD and exposes it (`Vad::chunk`, 512 samples or 32 ms). A separate
  copy of Silero VAD and its runtime is not needed.
- tinyasr also says whether a sentence sounds finished. That is what makes short pauses possible.
- **Get tinyasr from its GitHub repo, at a fixed commit (`c2e03f2`), not from crates.io.** The package with that name
  there is GPL-3.0, while the repo is Apache-2.0.
- tiny-tts speaks English only. One file with the whole model takes 6.5 MB, its dictionaries another 8.5 MB.
- An English conversation needs a download of about 49 MB once.
- Licences: tinyasr and tiny-tts are Apache-2.0, Silero VAD is MIT. All allow use in an app, with their notices.

## Turns

| Situation | What Stella does |
|---|---|
| You pause and the sentence sounds finished | Answers after 0.32 s |
| You pause and it is unclear | Answers after 1 s |
| You pause mid-sentence | Waits up to 2.2 s |
| You go on before the answer is spoken | Drops the answer, adds to your message |
| You say "uh-huh" while Stella speaks | Lowers its voice, then goes on |
| You talk over Stella for 0.45 s | Stops and listens |

These times are first guesses. They need tuning with real voices, in quiet and noisy rooms.

## Calling Stella by its name

If the user turns it on, Stella listens while it is open. The same voice detector and speech recognition work on the device; there is no extra
model. A sentence that doesn't start with the name ("Hey Stella", "OK Stella", "Stella") is forgotten at once. After 15 seconds without
a word, Stella only listens for its name again. The code is in `shared/voice/voice.ts`.
