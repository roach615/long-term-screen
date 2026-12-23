"""Daily build: reads Yahoo Finance through yfinance, scores every company, and writes
the website's data files. Holdings are never read or written here.

Run: python build.py
"""
import datetime as dt
import json
import math
import sys
import time
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).parent))
import score  # noqa: E402

ROOT = Path(__file__).resolve().parent
CFG = json.loads((ROOT / "config.json").read_text())
CACHE = ROOT / "cache"
OUT = ROOT / "data"
TODAY = dt.date.today()


def log(msg):
    print(msg, flush=True)


def clean(x):
    """Make values JSON-safe: NaN and numpy types become plain Python."""
    if isinstance(x, dict):
        return {k: clean(v) for k, v in x.items()}
    if isinstance(x, (list, tuple)):
        return [clean(v) for v in x]
    if hasattr(x, "item"):
        x = x.item()
    if isinstance(x, float) and (math.isnan(x) or math.isinf(x)):
        return None
    if isinstance(x, (dt.date, dt.datetime, pd.Timestamp)):
        return x.isoformat()[:10]
    return x


def retry(fn, what):
    """Yahoo sometimes rate-limits; wait and try again a few times."""
    for i, wait in enumerate([0, 20, 60, 150]):
        if wait:
            log(f"    retrying {what} in {wait}s")
            time.sleep(wait)
        try:
            out = fn()
            time.sleep(CFG["requestPauseSeconds"])
            return out
        except Exception as e:  # noqa: BLE001 - any Yahoo failure gets the same treatment
            err = e
    raise RuntimeError(f"{what}: {err}")


# ---------- reading Yahoo's tables ----------

def row(df, names):
    """First matching row of a yfinance statement, as a Series (newest column first)."""
    if df is None or getattr(df, "empty", True):
        return None
    for n in names:
        if n in df.index:
            s = df.loc[n]
            s = s[~s.isna()]
            return s if len(s) else None
    return None


def first(df, names):
    s = row(df, names)
    return float(s.iloc[0]) if s is not None else None


def cagr(series, years):
    """series newest first."""
    if series is None or len(series) < years + 1:
        return None
    a, b = float(series.iloc[years]), float(series.iloc[0])
    return (b / a) ** (1 / years) - 1 if a > 0 and b > 0 else None


REV = ["Total Revenue", "Operating Revenue", "Revenue"]
NI = ["Net Income Common Stockholders", "Net Income", "Net Income From Continuing Operation Net Minority Interest"]
OPI = ["Operating Income", "Total Operating Income As Reported"]
EBITDA = ["EBITDA", "Normalized EBITDA"]
SHARES = ["Diluted Average Shares", "Basic Average Shares"]
CFO = ["Operating Cash Flow", "Cash Flow From Continuing Operating Activities"]
CAPEX = ["Capital Expenditure"]
FCF = ["Free Cash Flow"]
DIVPAID = ["Cash Dividends Paid", "Common Stock Dividend Paid"]
DEBT = ["Total Debt"]
CASH = ["Cash And Cash Equivalents", "Cash Cash Equivalents And Short Term Investments"]
EQUITY = ["Stockholders Equity", "Common Stock Equity"]
ASSETS = ["Total Assets"]


def ttm_table(t, kind):
    """Trailing 12 months: Yahoo's own TTM table, else the last 4 quarters, else the last year."""
    try:
        df = getattr(t, f"ttm_{kind}")
        if df is not None and not df.empty:
            return df
    except Exception:  # noqa: BLE001
        pass
    q = getattr(t, f"quarterly_{kind}")
    if q is not None and not q.empty and q.shape[1] >= 4:
        return q.iloc[:, :4].sum(axis=1, min_count=4).to_frame()
    return getattr(t, kind)


FUND_VERSION = 2  # bump to make every company's saved financials refresh


def safe(fn):
    try:
        df = fn()
        return df if df is not None and not df.empty else None
    except Exception:  # noqa: BLE001
        return None


def flow(names, ttm, quarterly, annual):
    """A 12-month figure: Yahoo's TTM row, else the last 4 quarters added up, else the last full year."""
    v = first(ttm, names)
    if v is not None:
        return v
    s = row(quarterly, names)
    if s is not None and len(s) >= 4:
        return float(s.iloc[:4].sum())
    return first(annual, names)


def fundamentals(t):
    inc, cf, bs = t.income_stmt, t.cashflow, t.balance_sheet
    tinc, tcf = safe(lambda: t.ttm_income_stmt), safe(lambda: t.ttm_cashflow)
    qinc, qcf, qbs = safe(lambda: t.quarterly_income_stmt), safe(lambda: t.quarterly_cashflow), safe(lambda: t.quarterly_balance_sheet)

    def bal(names):
        v = first(qbs, names)
        return v if v is not None else first(bs, names)

    debt = bal(DEBT)
    if debt is None:
        parts = [bal(["Long Term Debt", "Long Term Debt And Capital Lease Obligation"]), bal(["Current Debt", "Current Debt And Capital Lease Obligation"])]
        if any(p is not None for p in parts):
            debt = sum(p or 0 for p in parts)
        elif bal(EQUITY) is not None:
            debt = 0.0  # a balance sheet with no debt lines: treated as no debt, and noted
    ref = qbs if qbs is not None else bs
    rev_y, ni_y, sh_y = row(inc, REV), row(inc, NI), row(inc, SHARES)
    return clean({
        "fetched": TODAY.isoformat(),
        "v": FUND_VERSION,
        "periodEnd": str(ref.columns[0])[:10] if ref is not None and not ref.empty else None,
        "revenue": flow(REV, tinc, qinc, inc), "netIncome": flow(NI, tinc, qinc, inc), "opIncome": flow(OPI, tinc, qinc, inc),
        "ebitda": flow(EBITDA, tinc, qinc, inc), "cfo": flow(CFO, tcf, qcf, cf), "capex": flow(CAPEX, tcf, qcf, cf),
        "fcf": flow(FCF, tcf, qcf, cf), "divPaid": flow(DIVPAID, tcf, qcf, cf),
        "debt": debt, "noDebtLines": first(qbs, DEBT) is None and first(bs, DEBT) is None and debt == 0.0,
        "cash": bal(CASH), "equity": bal(EQUITY), "assets": bal(ASSETS),
        "years": [str(c)[:10] for c in (inc.columns if inc is not None and not inc.empty else [])],
        "revY": [None if pd.isna(v) else float(v) for v in (row(inc, REV) if rev_y is not None else [])],
        "niY": [None if pd.isna(v) else float(v) for v in (ni_y if ni_y is not None else [])],
        "revYDates": [str(i)[:10] for i in (rev_y.index if rev_y is not None else [])],
        "niYDates": [str(i)[:10] for i in (ni_y.index if ni_y is not None else [])],
        "sharesY": {str(i)[:10]: float(v) for i, v in (sh_y.items() if sh_y is not None else [])},
        "opIncY": [float(v) for v in (row(inc, OPI) if row(inc, OPI) is not None else [])],
    })


def calendar(t):
    out = {}
    try:
        c = t.calendar or {}
    except Exception:  # noqa: BLE001
        return out
    e = c.get("Earnings Date")
    if isinstance(e, (list, tuple)) and e:
        out["earnings"] = clean(e[0])
    elif e:
        out["earnings"] = clean(e)
    for k, name in [("Ex-Dividend Date", "exDiv"), ("Dividend Date", "payDate")]:
        if c.get(k):
            out[name] = clean(c[k])
    return out


def fetch(sym, cached):
    import yfinance as yf
    t = yf.Ticker(sym.replace(".", "-"))
    hist = retry(lambda: t.history(period="6y", interval="1d", auto_adjust=False, actions=True), f"{sym} prices")
    if hist is None or hist.empty:
        raise RuntimeError(f"{sym}: no prices")
    hist.index = hist.index.tz_localize(None)
    info = retry(lambda: t.info or {}, f"{sym} profile")
    cal = retry(lambda: calendar(t), f"{sym} calendar")
    fund = cached.get("fund")
    fresh = fund and fund.get("v") == FUND_VERSION and (TODAY - dt.date.fromisoformat(fund["fetched"])).days < CFG["rules"]["fundamentalsMaxAgeDays"]
    is_etf = sym in CFG["etfs"]
    if not is_etf and not fresh:
        fund = retry(lambda: fundamentals(t), f"{sym} financials")
    close = hist["Close"].dropna()
    # Full dividend history, so long records of raises (50+ years for Dividend Kings) are counted.
    divs = retry(lambda: t.dividends, f"{sym} dividends")
    if divs is None or len(divs) == 0:
        divs = hist["Dividends"][hist["Dividends"] > 0] if "Dividends" in hist else pd.Series(dtype=float)
    else:
        divs = divs[divs > 0]
        divs.index = divs.index.tz_localize(None) if divs.index.tz is not None else divs.index
    weekly = close.resample("W-FRI").last().dropna().iloc[-262:]
    return clean({
        "sym": sym, "updated": TODAY.isoformat(), "fund": fund, "calendar": cal,
        "info": {k: info.get(k) for k in ["longName", "shortName", "sector", "industry", "marketCap", "sharesOutstanding",
                                         "targetMeanPrice", "recommendationKey", "numberOfAnalystOpinions", "beta", "forwardPE",
                                         "fullTimeEmployees", "website", "quoteType", "netExpenseRatio", "totalAssets"]},
        "price": float(close.iloc[-1]), "priceDate": close.index[-1].date().isoformat(),
        "dailyClose": {d.date().isoformat(): float(v) for d, v in close.iloc[-1600:].items()},
        "weekly": [[d.date().isoformat(), round(float(v), 2)] for d, v in weekly.items()],
        "ohlc": [[d.date().isoformat(), round(float(h), 4), round(float(l), 4), round(float(c), 4)]
                 for d, h, l, c in zip(hist.index[-460:], hist["High"].iloc[-460:], hist["Low"].iloc[-460:], hist["Close"].iloc[-460:])
                 if not (pd.isna(h) or pd.isna(l) or pd.isna(c))] if {"High", "Low"} <= set(hist.columns) else [],
        "dividends": [[d.date().isoformat(), float(v)] for d, v in divs.items()],
        "hi52": float(close.iloc[-252:].max()), "lo52": float(close.iloc[-252:].min()),
    })


# ---------- metrics from the raw data ----------

def close_on(daily, date):
    keys = [k for k in daily if k <= date]
    return daily[max(keys)] if keys else None


def dividend_stats(divs, price):
    if not divs:
        return {"dps": 0, "divCagr5": None, "byYear": {}}
    last = dt.date.fromisoformat(divs[-1][0])
    cut = (TODAY - dt.timedelta(days=365)).isoformat()
    dps = sum(v for d, v in divs if d > cut)
    by, top = {}, {}
    for d, v in divs:
        y = int(d[:4])
        by[y] = by.get(y, 0) + v
        top[y] = max(top.get(y, 0), v)
    full = sorted(y for y in top if y < TODAY.year)
    c5 = None
    if len(full) >= 6 and top[full[-6]] > 0:
        c5 = (top[full[-1]] / top[full[-6]]) ** (1 / 5) - 1
    if (TODAY - last).days > 400:
        dps = 0
    return {"dps": dps, "divCagr5": c5, "byYear": {str(k): round(v, 4) for k, v in by.items()}}


def regular_dividends(divs):
    """Raises, growth and yearly amount from regular payments only. A special dividend is a payment
    well above that year's usual one that the next year doesn't keep up."""
    by = {}
    for d, v in divs:
        by.setdefault(int(d[:4]), []).append(v)
    mid = {y: sorted(v)[(len(v) - 1) // 2] for y, v in by.items()}
    def special(y, v):
        return v > 1.5 * mid[y] and v > 1.2 * mid.get(y + 1, mid[y])
    # The average regular payment rises if there was a raise during that year or late in the one before.
    rate = {y: sum(r) / len(r) for y, v in by.items() if (r := [x for x in v if not special(y, x)])}
    full = sorted(y for y in rate if y < TODAY.year)
    years = 0
    for a, b in zip(reversed(full[:-1]), reversed(full)):
        if b - a != 1 or rate[b] <= rate[a] * 1.001:
            break
        years += 1
    cut = (TODAY - dt.timedelta(days=365)).isoformat()
    return {"raiseYears": years,
            "divCagr5Regular": (rate[full[-1]] / rate[full[-6]]) ** (1 / 5) - 1 if len(full) >= 6 and rate[full[-6]] > 0 else None,
            "regularDps": sum(v for d, v in divs if d > cut and not special(int(d[:4]), v))}


def treasury_yield():
    """10-year Treasury yield from Yahoo, or the last saved one. REITs and utilities are compared with it."""
    f = CACHE / "treasury10y.json"
    try:
        import yfinance as yf
        h = retry(lambda: yf.Ticker("^TNX").history(period="1mo", interval="1d"), "10-year Treasury")
        v = float(h["Close"].dropna().iloc[-1]) / 100
        if 0.001 < v < 0.2:
            f.write_text(json.dumps(v))
            return v
    except Exception as e:  # noqa: BLE001
        log(f"10-year Treasury yield: {e}")
    return json.loads(f.read_text()) if f.exists() else None


def technicals(raw):
    """Bollinger Bands (20 days, 2 standard deviations), 50/200-day averages, and support and
    resistance from recent turning points. For timing only; not part of the score."""
    rows = raw.get("ohlc") or []
    if len(rows) < 60:
        return None
    df = pd.DataFrame(rows, columns=["d", "h", "l", "c"]).set_index("d")
    c = df["c"]
    mid = c.rolling(20).mean()
    sd = c.rolling(20).std(ddof=0)
    up, lo = mid + 2 * sd, mid - 2 * sd
    s50, s200 = c.rolling(50).mean(), c.rolling(200).mean()
    price = float(c.iloc[-1])
    band_pos = (price - lo.iloc[-1]) / (up.iloc[-1] - lo.iloc[-1]) if up.iloc[-1] > lo.iloc[-1] else None

    # Turning points over the last year: a low that is the lowest of the 5 days on each side.
    last = df.iloc[-252:]
    w = 5
    lows = [float(last["l"].iloc[i]) for i in range(w, len(last) - w) if last["l"].iloc[i] == last["l"].iloc[i - w:i + w + 1].min()]
    highs = [float(last["h"].iloc[i]) for i in range(w, len(last) - w) if last["h"].iloc[i] == last["h"].iloc[i - w:i + w + 1].max()]

    def cluster(levels):
        """Merge levels within 2% of each other; more touches make a stronger level."""
        out = []
        for v in sorted(levels):
            if out and v <= out[-1]["level"] * 1.02:
                g = out[-1]
                g["level"] = (g["level"] * g["touches"] + v) / (g["touches"] + 1)
                g["touches"] += 1
            else:
                out.append({"level": v, "touches": 1})
        return out

    sup = sorted([g for g in cluster(lows) if g["level"] < price * 0.995], key=lambda g: -g["level"])[:3]
    res = sorted([g for g in cluster(highs) if g["level"] > price * 1.005], key=lambda g: g["level"])[:2]
    if not sup and len(last):
        sup = [{"level": float(last["l"].min()), "touches": 1}]
    near = sup[0]["level"] if sup else None
    n = 252
    return clean({
        "bandPos": band_pos, "bandWidth": (up.iloc[-1] - lo.iloc[-1]) / mid.iloc[-1] if mid.iloc[-1] else None,
        "sma50": s50.iloc[-1], "sma200": s200.iloc[-1] if len(c) >= 200 else None,
        "support": [{"level": round(g["level"], 2), "touches": g["touches"]} for g in sup],
        "resistance": [{"level": round(g["level"], 2), "touches": g["touches"]} for g in res],
        "supportDist": price / near - 1 if near else None,
        "chart": {"d": list(c.index[-n:]), "c": [round(x, 2) for x in c.iloc[-n:]],
                  "up": [None if pd.isna(x) else round(x, 2) for x in up.iloc[-n:]], "mid": [None if pd.isna(x) else round(x, 2) for x in mid.iloc[-n:]],
                  "lo": [None if pd.isna(x) else round(x, 2) for x in lo.iloc[-n:]], "s50": [None if pd.isna(x) else round(x, 2) for x in s50.iloc[-n:]],
                  "s200": [None if pd.isna(x) else round(x, 2) for x in s200.iloc[-n:]]},
    })


def band_label(p):
    if p is None:
        return None
    return "Below lower band" if p < 0 else "Near lower band" if p <= 0.15 else "Above upper band" if p > 1 else "Near upper band" if p >= 0.85 else "Middle of bands"


def metrics(raw):
    f, info, price = raw.get("fund") or {}, raw["info"], raw["price"]
    cap = info.get("marketCap") or ((info.get("sharesOutstanding") or 0) * price) or None
    ni, cfo, fcf, rev = f.get("netIncome"), f.get("cfo"), f.get("fcf"), f.get("revenue")
    if fcf is None and cfo is not None:
        fcf = cfo + (f.get("capex") or 0)
    debt, cash, eq, assets = f.get("debt"), f.get("cash") or 0, f.get("equity"), f.get("assets")
    ebitda = f.get("ebitda")
    if ebitda is None and f.get("opIncome") is not None:
        ebitda = f["opIncome"]
    ds = dividend_stats(raw.get("dividends") or [], price)
    reg = regular_dividends(raw.get("dividends") or [])
    div_paid = -f["divPaid"] if f.get("divPaid") else (ds["dps"] * cap / price if cap and ds["dps"] else 0)
    pays = ds["dps"] > 0

    # P/E at each past fiscal year end, from today's value scaled by price and share-count change.
    pe_hist = []
    years, nis = f.get("niYDates") or [], f.get("niY") or []
    sh = f.get("sharesY") or {}
    sh_now = sh.get(years[0]) if years else None
    for d, n in zip(years, nis):
        p = close_on(raw.get("dailyClose") or {}, d)
        if not (p and n and n > 0 and cap):
            continue
        ratio = (sh.get(d) / sh_now) if sh_now and sh.get(d) else 1
        if not (1 / 3 < ratio < 3):
            ratio = 1
        pe_hist.append(cap * (p / price) * ratio / n)
    pe = cap / ni if cap and ni and ni > 0 else None
    med = sorted(pe_hist)[len(pe_hist) // 2] if len(pe_hist) >= 3 else None
    revs = pd.Series(f.get("revY") or [], dtype=float).dropna()
    nisr = pd.Series([x for x in nis if x is not None], dtype=float)
    return clean({
        "name": info.get("longName") or info.get("shortName") or raw["sym"],
        "sector": info.get("sector"), "industry": info.get("industry"),
        "price": price, "asOf": raw["priceDate"], "dataThrough": f.get("periodEnd"),
        "annualReports": len(nis), "noDebtLines": f.get("noDebtLines"), "netIncome": ni, "fcf": fcf, "cfo": cfo, "revenue": rev, "cap": cap,
        "revCagr": cagr(revs, 3) if len(revs) >= 4 else cagr(revs, len(revs) - 1) if len(revs) >= 3 else None,
        "niCagr": cagr(nisr, 3) if len(nisr) >= 4 else None,
        "opMargin": f["opIncome"] / rev if f.get("opIncome") is not None and rev else None,
        "roic": f["opIncome"] * 0.79 / (eq + (debt or 0) - cash) if f.get("opIncome") is not None and eq and eq + (debt or 0) - cash > 0 else None,
        "roe": ni / eq if ni is not None and eq and eq > 0 else None,
        "equityToAssets": eq / assets if eq is not None and assets else None,
        "netDebtToEbitda": ((debt or 0) - cash) / ebitda if ebitda and ebitda > 0 and debt is not None else None,
        "debtToEquity": (debt or 0) / eq if eq and eq > 0 else None,
        "pe": pe, "medPE": med, "peVsOwn": pe / med if pe and med else None,
        "fcfYield": fcf / cap if cap and fcf is not None else None,
        "cfoYield": cfo / cap if cap and cfo is not None else None,
        "paysDividend": pays, "dps": ds["dps"], "divYield": ds["dps"] / price if price else None,
        "payout": div_paid / ni if pays and ni and ni > 0 else None,
        "fcfPayout": div_paid / fcf if pays and fcf and fcf > 0 else None,
        "cfoPayout": div_paid / cfo if pays and cfo and cfo > 0 else None,
        "divCagr5": ds["divCagr5"], "yearsOfIncreases": reg["raiseYears"] if pays else 0,  # used by the main score
        "raiseYears": reg["raiseYears"] if pays else 0, "divCagr5Regular": reg["divCagr5Regular"], "regularYield": reg["regularDps"] / price if pays and price else None,
        "earnings": raw["calendar"].get("earnings"), "exDiv": raw["calendar"].get("exDiv"), "payDate": raw["calendar"].get("payDate"),
        "target": info.get("targetMeanPrice"), "rating": info.get("recommendationKey"), "analysts": info.get("numberOfAnalystOpinions"),
        "beta": info.get("beta"), "forwardPE": info.get("forwardPE"),
        "hi52": raw.get("hi52"), "lo52": raw.get("lo52"),
    }), ds


def main():
    CACHE.mkdir(exist_ok=True)
    (OUT / "t").mkdir(parents=True, exist_ok=True)
    tickers = list(dict.fromkeys(CFG["universe"] + list(CFG["etfs"])))
    raws, errors, stale = {}, [], []
    for i, sym in enumerate(tickers, 1):
        log(f"[{i}/{len(tickers)}] {sym}")
        cf = CACHE / f"{sym}.json"
        cached = json.loads(cf.read_text()) if cf.exists() else {}
        try:
            raws[sym] = fetch(sym, cached)
            cf.write_text(json.dumps(raws[sym]))
        except Exception as e:  # noqa: BLE001
            errors.append(f"{sym}: {e}")
            if cached:
                raws[sym] = cached
                stale.append(sym)

    tnx = treasury_yield()
    rows, cards, divinfo, techs = {}, {}, {}, {}
    for sym in CFG["universe"]:
        if sym not in raws or sym in CFG["doNotRate"]:
            continue
        m, ds = metrics(raws[sym])
        tech = technicals(raws[sym])
        if tech:
            m.update({"bandPos": tech["bandPos"], "band": band_label(tech["bandPos"]), "supportDist": tech["supportDist"],
                      "support1": tech["support"][0]["level"] if tech["support"] else None, "sma50": tech["sma50"], "sma200": tech["sma200"]})
        rows[sym], divinfo[sym], techs[sym] = m, ds, tech
        cards[sym] = score.evaluate(sym, m, CFG)
        cards[sym]["div"] = score.dividend_score(m, cards[sym], CFG, tnx)
    keys = ["revCagr", "opMargin", "roic", "pe", "divYield", "payout", "netDebtToEbitda", "fcfYield"]
    med = score.sector_medians(rows, keys)

    for sym, m in rows.items():
        r = raws[sym]
        f = r.get("fund") or {}
        detail = {**cards[sym], "m": m, "peers": score.peers(sym, rows),
                  "weekly": r["weekly"], "divByYear": divinfo[sym]["byYear"],
                  "revY": list(zip(f.get("revYDates") or [], f.get("revY") or [])),
                  "niY": list(zip(f.get("niYDates") or [], f.get("niY") or [])),
                  "sectorMedian": med.get(m.get("sector")), "tech": techs.get(sym)}
        (OUT / "t" / f"{sym}.json").write_text(json.dumps(clean(detail)))

    etfs = {s: clean({"price": raws[s]["price"], "asOf": raws[s]["priceDate"], "name": raws[s]["info"].get("longName"),
                      "divYield": dividend_stats(raws[s]["dividends"], raws[s]["price"])["dps"] / raws[s]["price"],
                      "expense": raws[s]["info"].get("netExpenseRatio"), "weekly": raws[s]["weekly"][-104:],
                      **CFG["etfs"][s]}) for s in CFG["etfs"] if s in raws}
    rated = len(rows)
    summary = {
        "built": dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"),
        "asOf": max((m["asOf"] for m in rows.values()), default=None),
        "broken": rated < len(CFG["universe"]) * 0.8,
        "rules": CFG["rules"], "dividendRules": CFG["dividendScore"], "treasury10y": tnx, "fallback": CFG["fallback"], "doNotRate": CFG["doNotRate"],
        "companies": [{**{k: v for k, v in cards[s].items() if k != "parts"}, "parts": cards[s]["parts"],
                       **{k: rows[s].get(k) for k in ["name", "sector", "industry", "price", "cap", "revCagr", "pe", "medPE", "divYield",
                                                       "payout", "yearsOfIncreases", "raiseYears", "regularYield", "earnings", "exDiv", "payDate", "netDebtToEbitda",
                                                       "target", "rating", "hi52", "lo52", "opMargin",
                                                       "bandPos", "band", "supportDist", "support1", "sma50", "sma200"]}}
                      for s in rows],
        "etfs": etfs, "sectorMedians": med,
        "stale": stale, "errors": errors,
    }
    (OUT / "summary.json").write_text(json.dumps(clean(summary)))
    log(f"Rated {rated} companies; {len(errors)} errors; {len(stale)} used saved data.")
    if summary["broken"]:
        log("Too many companies failed to load. The site shows a warning.")
        sys.exit(1)


if __name__ == "__main__":
    main()
