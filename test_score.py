import json, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).parent))
from score import evaluate, sanity, peers
cfg = json.loads((Path(__file__).parent / "config.json").read_text())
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
# Dividend score: separate from the main score, with its own rules.
from score import dividend_score
div = {**good, "regularYield": .03, "divCagr5Regular": .08, "raiseYears": 40}
def ds(over, **kw):
    m = {**div, **over}
    return dividend_score(m, evaluate("X", m, cfg), cfg, **kw)
assert ds({})["status"] == "STRONG", ds({})
assert ds({"paysDividend": False}) is None
assert ds({"fcfPayout": .9})["status"] == "FAIL"
assert ds({"fcf": -5, "fcfPayout": None})["status"] == "FAIL"
assert ds({"netIncome": None})["score"] is None
u = {"sector": "Utilities", "industry": "Utilities - Regulated Electric", "cfoYield": .09}
assert any("Treasury" in f for f in ds(u, treasury10y=.046)["fails"])
assert not any("Treasury" in f for f in ds({**u, "regularYield": .05}, treasury10y=.046)["fails"])
a = evaluate("X", div, cfg); dividend_score(div, a, cfg); assert a == evaluate("X", div, cfg)

# Years of raises: a special dividend or a mid-year raise must not end the count; a cut or a flat year must.
from build import regular_dividends, TODAY
Y = TODAY.year
def pay(f, extra=()):
    return sorted([[f"{y}-{m:02d}-10", f(y, m)] for y in range(Y - 12, Y) for m in (2, 5, 8, 11)] + list(extra))
up = lambda y, m: round(1 + .1 * (y - Y + 12) + (.05 if m > 6 else 0), 4)
assert regular_dividends(pay(up))["raiseYears"] == 11
assert regular_dividends(pay(up, [[f"{Y - 4}-07-01", 6.0]]))["raiseYears"] == 11
assert regular_dividends(pay(up, [[f"{Y - 1}-12-20", 6.0]]))["raiseYears"] == 11
assert regular_dividends(pay(lambda y, m: up(y, m) * (.5 if y >= Y - 3 else 1)))["raiseYears"] == 2
assert regular_dividends(pay(lambda y, m: 1.0))["raiseYears"] == 0
assert regular_dividends([])["raiseYears"] == 0
print("Scoring checks passed.")
