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

`smart_home` was written new for this repo, from the brands' own protocols. Stella's old licence doesn't allow its code to be
published on another host, and this repo is public. LG, Daikin, Tuya, Nest and SmartThings come back when they really work.

Enabled skills that never load in the old app:

- No `SKILL.md`: `backend_architect`, `ceo_advisor`, `cfo_advisor`, `copywriter`, `cto_advisor`,
  `gdpr_compliance`, `okr_planner`, `pricing_strategy`, `product_manager`, `qa_engineer`,
  `research_synthesist`, `saas_metrics`, `security_engineer`, `seo_specialist`, `soc2_compliance`,
  `sop_creator`.
- No `execute()`: `pdf`, `skill-creator`.

Every ported skill needs a manifest, an entry in the generated index and a passing test. A skill that
can't reach its service returns an error, never invented data.
