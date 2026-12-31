# Stella

A personal AI assistant for desktop (Tauri + React) and mobile (React Native). Both run on one
headless engine written in Blood, in one process, with no local servers.

| Folder | What it holds | State |
|---|---|---|
| `core/` | Blood engine: models, token streaming, voice turns, device link rules, paper trading | Phase 0 |
| `core/engine/` | C bridge to llama.cpp, C interface test, benchmark | Phase 0 |
| `desktop/` | Tauri app: `src/` is the screen, `src-tauri/` the Rust host, `skills/` the desktop skills | Chats, memory, skills and background agents |
| `shared/agent/` | The agent loop, for desktop and mobile | Used by the desktop app |
| `rust/` | Rust libraries that desktop and mobile share | Chat formats, saved chats and memory |
| `trading/` | Price feeds for the trading lab | Stage 1 |
| `stella-mobile/` | React Native app and its own mobile skills | Not started |
| `contracts/` | Shared types. Later the database schema | Started |
| `tools/` | CI helpers, later the skill indexer | Phase 0 |
| `docs/` | Designs and decisions: [voice](docs/voice.md), [device link](docs/device-link.md), [trading lab](docs/trading-lab.md), [skills](docs/skills-migration.md), [testing and release](docs/testing-and-release.md) | |

## Phase 0

Phase 0 decides whether Blood stays. It passes when all of these are true:

- [x] The C interface test passes on Windows and Linux.
- [x] A normal model and a K2 model give the same text through Blood as through llama.cpp directly.
- [x] Blood adds less than 10% to the generation time.
- [x] The C interface test and a small model run on Android 14, on the emulator, with both engines.
- [ ] The benchmark runs on a real arm64 Android phone.
- [ ] Tokens stream into React in a Tauri window and in a React Native screen.

Measured on GitHub's machines on 2026-12-31, 2 threads, tokens per second:

| System | Engine | Model | llama.cpp directly | Through Blood | Difference in time |
|---|---|---|---|---|---|
| Windows | upstream | K2 Horizon 0.9B | 54.9 | 54.2 | +1.1% |
| Windows | K2 fork | K2 Horizon 0.9B | 32.0 | 31.4 | +1.9% |
| Windows | upstream | stories15M | 1779 | 1809 | -1.7% |
| Windows | K2 fork | stories15M | 986 | 950 | +3.8% |
| Linux | upstream | K2 Horizon 0.9B | 48.7 | 49.0 | -0.6% |
| Linux | K2 fork | K2 Horizon 0.9B | 45.0 | 45.0 | -0.1% |
| Linux | upstream | stories15M | 1719 | 1704 | +0.8% |
| Linux | K2 fork | stories15M | 1382 | 1386 | -0.3% |

Differences of a few percent are noise. Each engine ran on its own machine, so compare along a row, not between engines.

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

## Work on the desktop screen

```sh
npm ci
npm run dev -w desktop   # in a browser, with a pretend model
npm run e2e -w desktop
```

### Add a skill

Skills are in `skills/<group>/<name>/`, for all apps together.

1. Write a `SKILL.md`: `description`, `keywords` that call for it, and `platforms`. No other skill may have the same keyword.
2. A guide is finished with that: its text, up to 1500 characters, goes to the model with the request. `uses` names skills whose tools it needs.
3. A tool also has a `skill.ts`. List every internet address (`hosts`) and every other part of the app (`needs`) that it uses. The app blocks all other addresses. Give a tool `asks` if it deletes something or sends data that the user might not expect.
4. Run `npm run skills`, add a test to `skills/skills.test.ts`, and run `npm test`. `npm run live:skills` asks the real services.

Plugins and MCP servers are added on the Hub page of the app. The format of a plugin is in `shared/plugins.ts`.

The app itself needs Rust and the engine libraries. `.github/workflows/desktop.yml` builds and tests it on Windows.
