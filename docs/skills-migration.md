# Skills migration

`skills-disabled/` of the old desktop repo is not carried over. Compared on 2026-12-31 against `skills/`
at commit `db14f97`:

| Disabled skills | Finding | Decision |
|---|---|---|
| All others | `skill.py` is identical to the enabled copy. Some disabled `SKILL.md` files have usage notes | Port the enabled copy |
| `hummingbot_backtest`, `_live_trade`, `_paper_trade`, `_strategy_learn` | Duplicates. They differ only in a misplaced quote (the syntax error) and some dashes | Replaced by the [trading lab](trading-lab.md) |
| `hummingbot_installer`, `api_anything`, `smart_home_storage`, `stella_security` | The enabled copy has everything and more | Port the enabled copy |
| **`smart_home_service`, `smart_home_providers`** | **The disabled copies are the real ones.** The enabled copies only list and count. Of the eight brands in the disabled copy, only Atomberg and Kasa are real. Hue, LG, Daikin, Tuya, Nest and SmartThings return invented devices and report success without doing anything | Rewritten as [`smart_home`](../desktop/skills/smart_home/SKILL.md) |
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

## Progress

| Skill | Comes from | Changes |
|---|---|---|
| `weather` | `weather_live` | Open-Meteo also finds the places, so Nominatim is not needed |
| `currency` | `currency_exchange` | exchangerate.host now needs a key. Uses open.er-api.com, which has the naira |
| `crypto_price` | `crypto_live_price` | Also finds coins by symbol |
| `earthquakes` | `earthquake_monitor` | |
| `space_station` | `tracks_international_space_station` | |
| `vulnerabilities` | `cve_lookup` | Lists the newest first |
| `time` | `system_time` | |
| `background_agent` | `stella_multi_agent` | |
| `calculator`, `wikipedia`, `dictionary` | New | `wikipedia` also covers `country_info` |
| `smart_home` | `smart_home_service` | Written, but not offered yet: the app has no local network, key store or storage for skills |
