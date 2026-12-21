"""A stand-in for yfinance so the build can be tested without Yahoo."""
import datetime as dt, hashlib
import numpy as np, pandas as pd

def _r(sym, k):  # stable pseudo-random number per ticker
    return int(hashlib.md5(f"{sym}{k}".encode()).hexdigest()[:8], 16) / 0xffffffff

SECT = [("Technology", "Software - Infrastructure"), ("Technology", "Semiconductors"), ("Healthcare", "Drug Manufacturers - General"),
        ("Financial Services", "Banks - Diversified"), ("Consumer Defensive", "Beverages - Non-Alcoholic"), ("Industrials", "Specialty Industrial Machinery"),
        ("Utilities", "Utilities - Regulated Electric"), ("Real Estate", "REIT - Industrial"), ("Energy", "Oil & Gas Integrated")]

class Ticker:
    def __init__(self, sym):
        self.sym = sym; g = _r(sym, "g") * 0.3 - 0.05; self.g = g
        self.sec = SECT[int(_r(sym, "s") * len(SECT))]
        ni0 = 1e9 * (1 + 20 * _r(sym, "n")); self.ni = ni0
        yrs = [pd.Timestamp(f"{y}-12-31") for y in (2025, 2024, 2023, 2022)]
        k = [(1 + g) ** -i for i in range(4)]
        rev = [ni0 * 6 * x for x in k]; ni = [ni0 * x for x in k]
        self.income_stmt = pd.DataFrame({d: {"Total Revenue": r, "Net Income Common Stockholders": n, "Operating Income": n * 1.3, "EBITDA": n * 1.6, "Diluted Average Shares": 1e9} for d, r, n in zip(yrs, rev, ni)})
        pay = 0.2 + 0.7 * _r(sym, "p") if _r(sym, "d") > .25 else 0
        self.cashflow = pd.DataFrame({d: {"Operating Cash Flow": n * 1.4, "Capital Expenditure": -n * .3, "Free Cash Flow": n * 1.1, "Cash Dividends Paid": -n * pay} for d, n in zip(yrs, ni)})
        self.balance_sheet = pd.DataFrame({d: {"Total Debt": ni0 * 3 * _r(sym, "b"), "Cash And Cash Equivalents": ni0 * .5, "Stockholders Equity": ni0 * 5, "Total Assets": ni0 * 12} for d in yrs})
        self.quarterly_balance_sheet = self.balance_sheet.rename(columns={yrs[0]: pd.Timestamp("2026-09-30")}).iloc[:, :1]
        self.ttm_income_stmt = self.income_stmt.iloc[:, :1] * (1 + g)
        self.ttm_cashflow = self.cashflow.iloc[:, :1] * (1 + g)
        self.pay = pay
        self.info = {"longName": f"{sym} Corporation", "sector": self.sec[0], "industry": self.sec[1], "marketCap": ni0 * (12 + 25 * _r(sym, "pe")),
                     "targetMeanPrice": 110, "recommendationKey": "buy", "numberOfAnalystOpinions": 20, "beta": 1.0, "netExpenseRatio": 0.04}
        self.calendar = {"Earnings Date": [dt.date(2026, 12, 20) + dt.timedelta(days=int(_r(sym, "e") * 50))],
                         "Ex-Dividend Date": dt.date(2026, 12, 20) + dt.timedelta(days=int(_r(sym, "x") * 40)) if pay else None}
        for k in ["quarterly_income_stmt", "quarterly_cashflow"]: setattr(self, k, pd.DataFrame())
    def history(self, **kw):
        idx = pd.bdate_range("2021-01-04", "2026-12-18")
        t = np.arange(len(idx)) / 252
        close = 100 * (1 + self.g) ** (t - t[-1]) * (1 + 0.05 * np.sin(t * 3))
        div = np.zeros(len(idx))
        if self.pay:
            for i in range(30, len(idx), 63): div[i] = 0.5 * (1.06 ** t[i])
        return pd.DataFrame({"Close": close, "Dividends": div}, index=idx.tz_localize("America/New_York"))
