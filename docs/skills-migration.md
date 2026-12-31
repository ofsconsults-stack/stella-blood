# Skills migration

`skills-disabled/` of the old desktop repo is not carried over. Compared on 2026-12-31 against `skills/`
at commit `db14f97`:

| Disabled skills | Finding | Decision |
|---|---|---|
| 34 skills | `skill.py` is identical to the enabled copy | Port the enabled copy |
| `hummingbot_backtest`, `_live_trade`, `_paper_trade`, `_strategy_learn` | Duplicates. They differ only in a misplaced quote (the syntax error) and some dashes | Replaced by the [trading lab](trading-lab.md) |
| `hummingbot_installer`, `api_anything`, `smart_home_storage`, `stella_security` | The enabled copy has everything and more | Port the enabled copy |
| **`smart_home_service`** | **The disabled copy is the real one**: discovery, connecting, commands, voice state. The enabled copy only lists platforms and counts devices | **Port the disabled copy**, add the enabled copy's operations |

Enabled skills that never load in the old app:

- No `SKILL.md`: `backend_architect`, `ceo_advisor`, `cfo_advisor`, `copywriter`, `cto_advisor`,
  `gdpr_compliance`, `okr_planner`, `pricing_strategy`, `product_manager`, `qa_engineer`,
  `research_synthesist`, `saas_metrics`, `security_engineer`, `seo_specialist`, `soc2_compliance`,
  `sop_creator`.
- No `execute()`: `pdf`, `skill-creator`.

Every ported skill needs a manifest, an entry in the generated index and a passing test. A skill that
can't reach its service returns an error, never invented data.
