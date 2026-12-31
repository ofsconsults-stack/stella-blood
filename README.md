# Stella

A personal AI assistant for desktop (Tauri + React) and mobile (React Native). Both run on one
headless engine written in Blood, in one process, with no local servers.

| Folder | What it holds | State |
|---|---|---|
| `core/` | Blood engine: models, token streaming, voice turns, device link rules, paper trading | Phase 0 |
| `core/engine/` | C bridge to llama.cpp, C interface test, benchmark | Phase 0 |
| `desktop/` | Tauri app | Only the `smart_home` skill |
| `trading/` | Price feeds for the trading lab | Stage 1 |
| `stella-mobile/` | React Native app and its own mobile skills | Not started |
| `contracts/` | Shared types. Later the database schema | Started |
| `tools/` | CI helpers, later the skill indexer | Phase 0 |
| `docs/` | Designs and decisions: [voice](docs/voice.md), [device link](docs/device-link.md), [trading lab](docs/trading-lab.md), [skills](docs/skills-migration.md) | |

## Phase 0

Phase 0 decides whether Blood stays. It passes when all of these are true:

- [ ] The C interface test passes on Windows and Linux.
- [ ] A normal model and a K2 model give the same text through Blood as through llama.cpp directly.
- [ ] Blood adds less than 10% to the generation time.
- [ ] The benchmark runs on a real arm64 Android phone.
- [ ] Tokens stream into React in a Tauri window and in a React Native screen.

If Blood fails, Rust takes its place behind the same C interface (`core/engine/stella_core.h`).

## Work on the core

Needs Blood 0.0.28. Tests don't need a C compiler:

```sh
cd core
blood check && blood lint && blood test --engine vm
```

Native builds need Clang and, on Windows, the Visual Studio Build Tools. `.github/workflows/engine.yml`
has the full build.

## Work on the skills and feeds

Needs Node 24:

```sh
npm ci
npm test && npm run types
npm run live   # reads real prices once
```
