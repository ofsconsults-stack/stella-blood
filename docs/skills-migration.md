# Skills migration

`skills-disabled/` of the old desktop repo is not carried over. Compared on 2026-12-31 against `skills/`
at commit `db14f97`:

| Disabled skills | Finding | Decision |
|---|---|---|
| All others | `skill.py` is identical to the enabled copy. Some disabled `SKILL.md` files have usage notes | Port the enabled copy |
| `hummingbot_backtest`, `_live_trade`, `_paper_trade`, `_strategy_learn` | Duplicates. They differ only in a misplaced quote (the syntax error) and some dashes | Replaced by the [trading lab](trading-lab.md) |
| `hummingbot_installer`, `api_anything`, `smart_home_storage`, `stella_security` | The enabled copy has everything and more | Port the enabled copy |
| **`smart_home_service`, `smart_home_providers`** | **The disabled copies are the real ones.** The enabled copies only list and count. Of the eight brands in the disabled copy, only Atomberg and Kasa are real. Hue, LG, Daikin, Tuya, Nest and SmartThings return invented devices and report success without doing anything | Rewritten as [`smart_home`](../skills/device/smart_home/SKILL.md) |
| `openbb_market_data` | The disabled `SKILL.md` also has tags and an example prompt | Keep them when the skill is ported |

`smart_home` was written new for this repo, from the brands' own protocols. The owner of the old repo has
since allowed its code to be used here (2026-12-31). LG, Daikin, Tuya, Nest and SmartThings come back when they really work.

Enabled skills that never load in the old app:

- No `SKILL.md`: `backend_architect`, `ceo_advisor`, `cfo_advisor`, `copywriter`, `cto_advisor`,
  `gdpr_compliance`, `okr_planner`, `pricing_strategy`, `product_manager`, `qa_engineer`,
  `research_synthesist`, `saas_metrics`, `security_engineer`, `seo_specialist`, `soc2_compliance`,
  `sop_creator`.
- No `execute()`: `pdf`, `skill-creator`.

Every ported skill needs a manifest, an entry in the generated index and a passing test. A skill that
can't reach its service returns an error, never invented data.

## Where everything went

[`skills/origins.json`](../skills/origins.json) gives each of the 306 skills and built-in tools of both old apps
exactly one home. `skills/skills.test.ts` fails if one is missing or listed twice, and if two new skills share a name, a
description, a text or a keyword.

Two kinds of skills:

- **Tools** have a `skill.ts`. They look something up, calculate or keep something.
- **Guides** have only a `SKILL.md`. Its text goes to the model with the request. Most of the old "advisor" skills
  returned the same sentence for every question. They became guides with real instructions.

### Not built yet

| Old skills | Waits for |
|---|---|
| `sound_check`, `stella_voice`, `sound_check` | The voice phase (docs/voice.md) |
| `pdf_document`, `pdf`, `pdf_processing` | Reading and making PDF files needs a library that also works on phones |
| `hummingbot_backtest`, `hummingbot_installer`, `hummingbot_live_trade`, `hummingbot_paper_trade`, `hummingbot_strategy_learn`, `openbb_options_data`, `stella_trading`, `stella_trading_orderflow`, `wallet_connector`, `whale_watcher_cex`, `stella_trading` | The trading lab (docs/trading-lab.md). `stocks`, `crypto` and `trade_journal` already cover prices, indicators and practice trades |
| `calendar_scheduler`, `google_workspace`, `send_message`, `spotify_controller`, `upload_video`, `youtube_video`, `spotify_mcp`, `email_client` | These need the user's own account. The way there is an MCP server from the Hub page. None has been tried with a real account yet |
| `browser_control`, `claude_code`, `cmd_control`, `computer_control`, `computer_settings`, `desktop_control`, `game_updater`, `kill_process`, `open_app`, `reminder`, `screen_process`, `smart_organizer`, `dependency_manager` | Starting programs, moving the mouse, reminders and the like. They need their own safety rules |
| `call_screening`, `mobile_autopilot`, `battery_optimizer`, `device_control`, `geofence_manager`, `sensor_reader`, `sms_manager`, `termux_manager` | The mobile app |
| `auto_heal`, `rollback` | The release phase |
| `nvidia_api`, `cloud_ai_provider_api_reference` | Stella runs on local models only for now |
| `self_evolution` | After the trading lab |
| `world_watch` | `earthquakes`, `flights`, `news` and `space_station` have the data. The map is missing |
| `guitar_lyrics` | The free services hand out lyrics without a license |

### Changed on purpose

- **Attack tools** (`red_hawk`, `xerosploit`, `breacher`, `striker`, `rang3r`, `recon_dog`, `recon_spider`, `infoga`,
  `dracnmap`, `nmap`, `pentagi_orchestrator`, `pentest_lab`): the old skills only downloaded other people's tools. They are now one
  guide, `security_testing`, that plans tests which the owner has allowed. Stella doesn't scan or attack by itself.
- `hash_cracker` is now `passwords`. It recognises hashes and makes passwords, but doesn't crack.
- `osint_sweep` is now `usernames`. It checks names on public sites and doesn't build profiles of people.
- `gitlab_create_branch` and `process_commit` are now `github`, which only reads. Writing needs the GitHub server from the Hub page.
- `flight_finder` is now `flights`, which shows aircraft in the air. It can't search for tickets.
- `whale_watcher_dex` is part of `crypto` (`pairs`), which shows liquidity and trades of a pair, not single large wallets.

## Core, agents and packages

| Old part | Now |
|---|---|
| `agent_coordinator`, `team`, `crew` | [`shared/agent`](../shared/agent): roles, and a team that plans, works and sums up |
| `automation` (cron) | Agents that repeat. They run only while Stella is open |
| `approvals` | `asks` of a tool, and the question above the message box |
| `core/mcp` (client, marketplace) | [`shared/mcp`](../shared/mcp) and `rust/device/src/mcp.rs`. The Hub page searches the official registry |
| Plugin loader | [`shared/plugins.ts`](../shared/plugins.ts). Plugins hold data and never code |
| Memory, database | `rust/store` |
| `packages/contracts`, `-types`, `-skills`, `-mcp`, `-db` | `contracts/`, `skills/`, `shared/mcp`, `rust/store` |
| `packages/stella-acp`, `-adapters`, MCP server (Stella as a tool for other programs) | Not built |
| Undo, updater, wake word, GUI control, email, newsletter, job board | Not built |
