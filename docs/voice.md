# Voice

| Job | Desktop | Mobile |
|---|---|---|
| Speech to text | [tinyasr](https://github.com/dkaraush/tinyasr) | tinyasr, the same library |
| Is someone speaking? | Silero VAD, which tinyasr runs itself | The same |
| Whose turn is it? | `core/turns.blood` | The same |
| Text to speech, English | [tiny-tts](https://github.com/tronghieuit/tiny-tts) with ONNX Runtime | tiny-tts, or the phone's own voice when memory is short |
| Text to speech, other languages | The system's voices | Android `TextToSpeech`, iOS `AVSpeechSynthesizer` |
| Microphone and echo cancelling | WebRTC audio processing | Android `VOICE_COMMUNICATION` input, iOS voice processing |

## Facts that shaped this (checked 2026-12-31)

- tinyasr knows 75 languages. A language model is about 30 to 38 MiB to download and takes about 120 MiB of memory.
- tinyasr contains its own code for Silero VAD and exposes it (`Vad::chunk`, 512 samples or 32 ms). A separate
  copy of Silero VAD and its runtime is not needed.
- tinyasr also says whether a sentence sounds finished. That is what makes short pauses possible.
- **Get tinyasr from its GitHub repo, at a fixed commit (`c2e03f2`), not from crates.io.** The package with that name
  there is GPL-3.0, while the repo is Apache-2.0.
- tiny-tts speaks English only. Its four ONNX files take 32 MB, not the 3.4 MB its README names for the
  half-precision version.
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
