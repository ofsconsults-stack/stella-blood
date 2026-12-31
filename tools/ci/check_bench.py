"""Fails if the core misread a model or slows generation down. Usage: check_bench.py SMALL K2"""
import json
import sys

MAX_OVERHEAD_PCT = 10

small, k2 = (json.load(open(path, encoding="utf-8")) for path in sys.argv[1:3])
problems = []
if small["k2"] != 0 or k2["k2"] != 1:
    problems.append("the core recognised the wrong model as K2")
for name, row in (("small", small), ("k2", k2)):
    if row["blood_overhead_pct"] >= MAX_OVERHEAD_PCT:
        problems.append(f"{name}: the Blood core costs {row['blood_overhead_pct']}%")
sys.exit("\n".join(problems) or 0)
