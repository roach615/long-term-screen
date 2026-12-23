"""Scoring rules. Pure functions: no network, so tests can check them."""
from statistics import median


def scale(x, bad, good):
    if x is None:
        return None
    return max(0.0, min(100.0, (x - bad) / (good - bad) * 100))


def avg(vals):
    v = [x for x in vals if x is not None]
    return sum(v) / len(v) if v else None


def company_type(sym, sector, industry, cfg):
    if sym in cfg["typeOverride"]:
        return cfg["typeOverride"][sym]
    ind = industry or ""
    if any(ind.startswith(f) for f in cfg["financialIndustries"]):
        return "financial"
    if sector == "Real Estate":
        return "reit"
    if sector == "Utilities":
        return "utility"
    return "standard"


def sanity(m):
    """Numbers that point to a data error rather than a real company."""
    issues = []
    if m.get("divYield") is not None and m["divYield"] > 0.15:
        issues.append(f"dividend yield of {m['divYield']:.0%} looks wrong")
    if m.get("cap") is not None and m["cap"] < 1e8:
        issues.append("company value looks wrong")
    if m.get("pe") is not None and m["pe"] < 2:
        issues.append("P/E looks wrong")
    if m.get("revenue") is not None and m["revenue"] <= 0:
        issues.append("revenue looks wrong")
    return issues


def evaluate(sym, m, cfg):
    """m: metrics dict (see build.py). Returns the scorecard."""
    R, fails, notes, missing = cfg["rules"], [], [], []
    typ = company_type(sym, m.get("sector"), m.get("industry"), cfg)
    S = cfg["sectorRules"][typ]

    ni = m.get("netIncome")
    if ni is None:
        missing.append("profit")
    elif ni <= 0:
        fails.append("lost money over the last 12 months")

    if typ == "financial":
        eta = m.get("equityToAssets")
        if eta is None:
            missing.append("capital cushion")
        elif eta < S["minEquityToAssets"]:
            fails.append(f"thin capital ({eta:.1%} of assets)")
    else:
        flow = m.get("fcf") if typ == "standard" else m.get("cfo")
        name = "free cash flow" if typ == "standard" else "operating cash flow"
        if flow is None:
            missing.append(name)
        elif flow <= 0:
            fails.append(f"negative {name}")
        nde = m.get("netDebtToEbitda")
        if nde is None:
            if not (ni is not None and ni <= 0):
                missing.append("debt level")
        elif nde > S["maxNetDebtToEbitda"]:
            fails.append(f"high debt ({nde:.1f}x EBITDA)")

    if m.get("paysDividend"):
        if typ == "reit":
            if (m.get("cfoPayout") or 0) > S["maxPayoutOfCashFlow"]:
                fails.append(f"dividend is {m['cfoPayout']:.0%} of cash flow")
        elif ni is not None and ni <= 0:
            fails.append("dividend is not covered by profit")
        elif (m.get("payout") or 0) > S["maxPayout"]:
            fails.append(f"dividend is {m['payout']:.0%} of profit")

    if m.get("noDebtLines"):
        notes.append("Yahoo shows no debt; confirm")
    issues = sanity(m)
    young = (m.get("annualReports") or 0) < R["minAnnualReports"]
    if young:
        notes.append(f"only {m.get('annualReports') or 0} years of results")

    rc = m.get("revCagr")
    sleeve = cfg.get("sleeveOverride", {}).get(sym) or ("growth" if rc is not None and rc >= R["growthSleeveMinRevenueCagr"] else "value")

    std, fin = typ == "standard", typ == "financial"
    pe = m.get("pe")
    parts = {
        "growth": avg([scale(rc, 0, 0.15), scale(m.get("niCagr"), 0, 0.18)]),
        "quality": scale(m.get("roe"), 0.06, 0.18) if fin else
            avg([scale(m.get("roic"), 0.05, 0.25), scale(m.get("opMargin"), 0.05, 0.30)]) if std else
            avg([scale(m.get("roe"), 0.04, 0.13), scale(m.get("opMargin"), 0.10, 0.40)]),
        "balance": scale(m.get("equityToAssets"), 0.04, 0.12) if fin else
            avg([scale(m.get("netDebtToEbitda"), S["maxNetDebtToEbitda"], 0.5 if std else 3),
                 scale(m.get("debtToEquity"), 2.5, 0.3)]),
        "price": avg([scale(m.get("peVsOwn"), 1.4, 0.8),
                      scale(1 / pe if pe else None, 0.04, 0.10) if fin else
                      scale(m.get("fcfYield"), 0.01, 0.06) if std else scale(m.get("cfoYield"), 0.04, 0.10)]),
        "dividend": 0.0 if not m.get("paysDividend") else avg([
            scale(m.get("cfoPayout"), 1, 0.5) if typ == "reit" else scale(m.get("payout"), 0.9, 0.4),
            scale(m.get("fcfPayout"), 1, 0.45) if std else None,
            scale(m.get("divCagr5"), 0, 0.10),
            scale(m.get("yearsOfIncreases"), 0, 25)]),
    }
    W = cfg["weights"][sleeve]
    tot = sum(W.values())
    got = {k: v for k, v in parts.items() if v is not None}
    w = sum(W[k] for k in got)
    score = sum(got[k] * W[k] for k in got) / w if w else 0
    if w / tot < R["minCoverage"]:
        missing.append("enough data to score")

    if issues or missing:
        status = "CHECK DATA"
    elif fails:
        status = "FAIL"
    elif young:
        status = "WATCHLIST"
    elif score >= R["buyScore"]:
        status = "VIABLE"
    else:
        status = "BELOW SCORE"
    return {"sym": sym, "type": typ, "sleeve": sleeve, "status": status, "score": round(score),
            "parts": {k: (round(v) if v is not None else None) for k, v in parts.items()},
            "fails": fails, "dataIssues": issues + [f"missing {x}" for x in missing], "notes": notes}


def dividend_score(m, card, cfg, treasury10y=None):
    """King Inspector-style score for dividend payers: growth 30, dividend 25, safety 25, value 20.
    Shown next to the main score and never changes it. None for companies that pay no dividend."""
    if not m.get("paysDividend"):
        return None
    D, typ = cfg["dividendScore"], card["type"]
    # Coverage by free cash flow, except where that measure doesn't fit: cash flow for REITs, profit for financials and utilities.
    cover, basis = (m.get("cfoPayout"), "operating cash flow") if typ == "reit" else (m.get("payout"), "profit") if typ in ("financial", "utility") else (m.get("fcfPayout"), "free cash flow")
    y = m.get("regularYield")
    parts = {
        "growth": avg([scale(m.get("revCagr"), 0, 0.10), scale(m.get("niCagr"), 0, 0.12)]),
        "dividend": avg([scale(y, 0, 0.04), scale(y, 0, 0.04), scale(m.get("divCagr5Regular"), 0, 0.10), scale(m.get("raiseYears"), 0, 50)]),
        "safety": avg([scale(cover, 1, 0.4), card["parts"].get("balance"), card["parts"].get("quality")]),
        "value": card["parts"].get("price"),
    }
    got = {k: v for k, v in parts.items() if v is not None}
    out = {"score": None, "status": "CHECK DATA", "fails": [], "parts": {k: None if v is None else round(v) for k, v in parts.items()}}
    if card["status"] == "CHECK DATA" or len(got) < 4:
        return out
    W = D["weights"]
    out["score"] = round(sum(got[k] * W[k] for k in got) / sum(W.values()))
    if (m.get("netIncome") or 0) <= 0:
        out["fails"].append("lost money over the last 12 months")
    if typ == "standard" and (m.get("fcf") or 0) <= 0:
        out["fails"].append("no free cash flow to pay the dividend")
    if cover is not None and cover > D["maxPayout"]:
        out["fails"].append(f"dividend is {cover:.0%} of {basis}")
    if typ in ("reit", "utility") and treasury10y and y is not None and y < treasury10y:
        out["fails"].append(f"{y:.1%} yield is below the 10-year Treasury ({treasury10y:.1%})")
    out["fails"] += [f"{k} score of {out['parts'][k]} is under {D['minPart']}" for k in parts if out["parts"][k] < D["minPart"]]
    out["status"] = "FAIL" if out["fails"] else "STRONG" if out["score"] >= D["strongScore"] else "BELOW SCORE"
    return out


def peers(sym, rows, n=5):
    """Same industry first, then same sector, closest in size."""
    me = rows[sym]
    def closeness(o):
        a, b = me.get("cap") or 1, rows[o].get("cap") or 1
        return abs((a / b) - 1) if a > b else abs((b / a) - 1)
    others = [o for o in rows if o != sym and rows[o].get("sector")]
    same_ind = sorted([o for o in others if rows[o].get("industry") == me.get("industry")], key=closeness)
    same_sec = sorted([o for o in others if rows[o].get("sector") == me.get("sector") and o not in same_ind], key=closeness)
    return (same_ind + same_sec)[:n]


def sector_medians(rows, keys):
    out = {}
    for sec in {r.get("sector") for r in rows.values() if r.get("sector")}:
        grp = [r for r in rows.values() if r.get("sector") == sec]
        out[sec] = {k: (median([r[k] for r in grp if r.get(k) is not None]) if any(r.get(k) is not None for r in grp) else None) for k in keys}
    return out
