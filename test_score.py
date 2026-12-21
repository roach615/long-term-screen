import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent.parent / "screener"))
from score import evaluate, sanity, peers
cfg = json.loads((Path(__file__).parent.parent / "config.json").read_text())
good = dict(sector="Technology", industry="Software", netIncome=100, fcf=90, cfo=120, revenue=600, cap=3e9, revCagr=.15, niCagr=.2,
            opMargin=.3, roic=.25, roe=.3, equityToAssets=.4, netDebtToEbitda=.5, debtToEquity=.3, pe=30, peVsOwn=.9, fcfYield=.04,
            paysDividend=True, payout=.3, fcfPayout=.3, divCagr5=.08, yearsOfIncreases=10, divYield=.01, annualReports=4)
r = evaluate("X", good, cfg); assert r["status"] == "VIABLE" and r["sleeve"] == "growth", r
assert evaluate("X", {**good, "payout": .9}, cfg)["status"] == "FAIL"
assert evaluate("X", {**good, "netIncome": -5}, cfg)["fails"][0].startswith("lost money")
# The McDonald's problem: impossible numbers are a data check, not a pass or a fail.
assert evaluate("X", {**good, "divYield": 263.6, "cap": 2e5}, cfg)["status"] == "CHECK DATA"
assert evaluate("X", {**good, "netIncome": None}, cfg)["status"] == "CHECK DATA"
# Banks: no debt or cash flow test, capital cushion instead.
b = {**good, "sector": "Financial Services", "industry": "Banks - Diversified", "fcf": -50, "netDebtToEbitda": 9}
assert evaluate("JPM", b, cfg)["status"] == "VIABLE"
assert evaluate("JPM", {**b, "equityToAssets": .03}, cfg)["status"] == "FAIL"
# Visa is "Credit Services", so it gets normal rules.
assert evaluate("V", {**good, "sector": "Financial Services", "industry": "Credit Services"}, cfg)["type"] == "standard"
assert evaluate("X", {**good, "annualReports": 2}, cfg)["status"] == "WATCHLIST"
rows = {"A": {"sector": "T", "industry": "S", "cap": 100}, "B": {"sector": "T", "industry": "S", "cap": 90}, "C": {"sector": "T", "industry": "H", "cap": 100}, "D": {"sector": "E", "industry": "O", "cap": 100}}
assert peers("A", rows) == ["B", "C"]
print("Scoring checks passed.")
