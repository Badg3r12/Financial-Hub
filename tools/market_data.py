#!/usr/bin/env python3
"""Fetch free market data for Finance Hub (Python 3 standard library only, no API keys).

  python3 tools/market_data.py prices     -> data/prices.json   (daily: last close + ~1 year of daily closes)
  python3 tools/market_data.py holdings   -> data/holdings.json (monthly: what each fund holds)

Runs on GitHub Actions (see .github/workflows/market-data.yml). It only ever fetches the fixed, broad
list in tools/universe.json, so nothing here says what anyone actually owns. Any source can fail: the
script keeps the previous data for whatever it could not refresh and never writes an empty file.

Sources (all public and keyless, none of them official APIs; checked Dec 2026):
  prices   CNBC daily closes (stocks, ETFs, mutual funds; adjusted for splits, not dividends), then CNBC's bulk
           quotes, then api.nasdaq.com. A source that keeps failing is dropped for the rest of the run, and the
           whole step stops after PRICE_BUDGET seconds and saves what it has, so one dead site can't block the rest.
  sectors  api.nasdaq.com stock screener (sector + country for every US-listed stock), refreshed with holdings
  holdings Vanguard's fund-holdings API (Vanguard ETFs and mutual funds),
           Nasdaq-100 list with market caps (QQQ/QQQM, weights approximated from market cap),
           stockanalysis.com holdings page (top 25 for other ETFs; the rest shows as "Other")
"""
import datetime as dt
import json
import os
import re
import sys
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36'
APP_UA = 'FinanceHub-prices/1.0'
PRICE_BUDGET = 600  # seconds
TOP_N = 300  # holdings kept per fund


def get(url, accept='application/json, text/plain, */*', tries=2, timeout=30, ua=UA):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': ua, 'Accept': accept, 'Accept-Language': 'en-US,en;q=0.9'})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as e:  # noqa: BLE001 - any failure just means "no data from this source"
            err = e
            if i + 1 < tries:
                time.sleep(1.5 * (i + 1))
    raise err


def load(name):
    try:
        with open(os.path.join(DATA, name)) as f:
            return json.load(f)
    except Exception:  # noqa: BLE001
        return None


def save(name, obj):
    os.makedirs(DATA, exist_ok=True)
    tmp = os.path.join(DATA, name + '.tmp')
    with open(tmp, 'w') as f:
        json.dump(obj, f, separators=(',', ':'))
    os.replace(tmp, os.path.join(DATA, name))


def num(s):
    try:
        return float(str(s).replace('$', '').replace(',', '').strip())
    except ValueError:
        return None


def norm(t):
    """One spelling per ticker: 'BRK B', 'BRK/B', 'BRK-B' -> 'BRK.B'."""
    return re.sub(r'[\s/\-]+', '.', (t or '').strip().upper())


# ---------------- prices ----------------
class Source:
    """Calls one site; after 8 failures in a row it is treated as down and not asked again this run."""
    def __init__(self, name, fn):
        self.name, self.fn, self.fails, self.lock = name, fn, 0, threading.Lock()

    def __call__(self, *a):
        if self.fails >= 8:
            return {}
        try:
            out = self.fn(*a)
        except Exception as e:  # noqa: BLE001
            with self.lock:
                self.fails += 1
                if self.fails == 8:
                    print(f'{self.name}: giving up for this run ({type(e).__name__}: {e})')
            return {}
        with self.lock:
            self.fails = 0
        return out


def cnbc_bars(ticker, start, end):
    """{date: close} for one ticker."""
    sym = urllib.parse.quote(ticker, safe='.')
    d = json.loads(get(f'https://ts-api.cnbc.com/harmony/app/bars/{sym}/1D/{start:%Y%m%d}000000/{end:%Y%m%d}235959/adjusted/EST5EDT.json', timeout=12, ua=APP_UA))
    out = {}
    for b in (d.get('barData') or {}).get('priceBars') or []:
        t, c = b.get('tradeTime') or '', num(b.get('close'))
        if len(t) >= 8 and c:
            out[f'{t[:4]}-{t[4:6]}-{t[6:8]}'] = c
    return out


def cnbc_quotes(tickers):
    """{ticker: {date: close}} for up to 50 tickers, with the latest close only."""
    q = urllib.parse.urlencode({'symbols': '|'.join(tickers), 'requestMethod': 'itv', 'noform': 1, 'partnerId': 2, 'fund': 1, 'exthrs': 0, 'output': 'json'})
    rows = json.loads(get(f'https://quote.cnbc.com/quote-html-webservice/restQuote/symbolType/symbol?{q}', timeout=12, ua=APP_UA))['FormattedQuoteResult']['FormattedQuote']
    return {r['symbol']: {r['last_time'][:10]: num(r['last'])} for r in rows if num(r.get('last')) and re.match(r'\d{4}-\d\d-\d\d', r.get('last_time') or '')}


def nasdaq_bars(ticker, cls, start, end):
    q = urllib.parse.urlencode({'assetclass': cls, 'fromdate': start.isoformat(), 'todate': end.isoformat(), 'limit': 400})
    d = json.loads(get(f'https://api.nasdaq.com/api/quote/{urllib.parse.quote(ticker.replace(".", "/"), safe="")}/historical?{q}', timeout=12, tries=1))
    out = {}
    for r in (((d or {}).get('data') or {}).get('tradesTable') or {}).get('rows') or []:
        m, dd, y = r['date'].split('/')
        if num(r.get('close')):
            out[f'{y}-{m}-{dd}'] = num(r['close'])
    return out


def last_final_day(now=None):
    """Latest date whose close is final: today only once the US market has shut (4 pm New York, plus 15 minutes)."""
    now = now or dt.datetime.now(ZoneInfo('America/New_York'))
    return now.date() if (now.hour, now.minute) >= (16, 15) else now.date() - dt.timedelta(days=1)


def prices(universe):
    """Returns False when most tickers couldn't be refreshed, so the GitHub run shows as failed and sends an email."""
    began, end = time.monotonic(), last_final_day()
    year = end - dt.timedelta(days=372)
    old = load('prices.json') or {}
    old_dates = old.get('dates', [])
    old_series = {t: {d: c for d, c in zip(old_dates, v.get('closes', [])) if c is not None} for t, v in old.get('tickers', {}).items()}
    classes = {t: cls for cls, key in (('stocks', 'stocks'), ('etf', 'etfs'), ('mutualfunds', 'mutualfunds')) for t in universe[key]}
    bars, quotes, nasdaq = Source('CNBC history', cnbc_bars), Source('CNBC quotes', cnbc_quotes), Source('Nasdaq', nasdaq_bars)
    late = lambda: time.monotonic() - began > PRICE_BUDGET  # noqa: E731

    def refresh(t):
        """The ticker's whole series with new closes added, or None if no source had anything."""
        have = {d: c for d, c in old_series.get(t, {}).items() if d <= end.isoformat()}
        # Overlap the last 10 stored days, which also corrects anything saved too early or revised since.
        start = max(year, dt.date.fromisoformat(max(have)) - dt.timedelta(days=10)) if len(have) >= 30 else year
        for fetch in (lambda a: bars(t, a, end), lambda a: nasdaq(t, classes[t], a, end)):
            if late():
                return None
            new = fetch(start)
            if not new:
                continue
            shared = [d for d in new if d in have]
            if start > year and (not shared or any(abs(new[d] / have[d] - 1) > 0.08 for d in shared)):  # a split (or bad old data): take the whole year again
                new = fetch(year)
                if len(new) < 30:
                    continue
                return new
            return {**have, **new}
        return None

    with ThreadPoolExecutor(4) as pool:
        series = {t: s for t, s in zip(classes, pool.map(refresh, classes)) if s}
    # Whatever is left gets at least the latest close, unless it looks like a split (that needs the history).
    left = [t for t in classes if t not in series]
    for i in range(0, len(left), 50):
        if late():
            break
        for t, q in quotes(left[i:i + 50]).items():
            have = old_series.get(t)
            (d, c), = q.items()
            if have and d <= end.isoformat() and d >= max(have) and abs(c / have[max(have)] - 1) < 0.3:
                series[t] = {**have, d: c}
    fresh, failed = len(series), [t for t in classes if t not in series]
    if not fresh:
        print('No prices fetched; keeping the previous file.')
        return False
    for t in failed:  # a bad day never wipes data
        if t in old_series:
            series[t] = old_series[t]
    dates = sorted({d for s in series.values() for d in s if year.isoformat() <= d <= end.isoformat()})
    out = {'asOf': dates[-1], 'updated': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'dates': dates, 'tickers': {}}
    for t, s in sorted(series.items()):
        ds = [d for d in dates if d in s]
        if len(ds) >= 2:
            out['tickers'][t] = {'last': s[ds[-1]], 'prior': s[ds[-2]], 'date': ds[-1], 'closes': [s.get(d) for d in dates]}
    save('prices.json', out)
    print(f'prices: {len(out["tickers"])} tickers, {len(dates)} days to {dates[-1]}, {time.monotonic() - began:.0f}s; failed: {" ".join(failed) or "none"}')
    return fresh >= len(classes) / 2


# ---------------- holdings ----------------
def vanguard(fund):
    d = json.loads(get(f'https://investor.vanguard.com/vmf/api/{fund}/portfolio-holding/stock?start=1&count=500'))
    ents = (d.get('fund') or {}).get('entity') or []
    rows = [{'ticker': norm(e.get('ticker')), 'name': e.get('longName') or e.get('shortName') or '', 'weight': (num(e.get('percentWeight')) or 0) / 100} for e in ents]
    return (d.get('asOfDate') or '')[:10], rows


def nasdaq100():
    d = json.loads(get('https://api.nasdaq.com/api/quote/list-type/nasdaq100'))
    rows = d['data']['data']['rows']
    caps = [(norm(r['symbol']), re.sub(r'\s+(Common Stock|Class [A-C].*|Ordinary Shares.*|American Depositary Shares.*)$', '', r['companyName']), num(r.get('marketCap')) or 0) for r in rows]
    total = sum(c for _, _, c in caps) or 1
    asof = dt.datetime.strptime(d['data']['date'], '%b %d, %Y').date().isoformat() if d['data'].get('date') else dt.date.today().isoformat()
    return asof, [{'ticker': t, 'name': n, 'weight': c / total} for t, n, c in caps], 'Approximated from Nasdaq-100 market caps'


def stockanalysis(fund):
    html = get(f'https://stockanalysis.com/etf/{fund.lower()}/holdings/', accept='text/html')
    rows = []
    # The page embeds its table as rows of ["$VZ","Verizon Communications Inc.",4.35,...] (Dec 2026 layout).
    table = html[html.find('holdingsTable:'):]
    for m in re.finditer(r'\[(?:"([^"]*)"|null|void 0),"((?:[^"\\]|\\.)*)",([0-9]*\.?[0-9]+)(?=[,\]])', table[table.find('rows:['):]):
        rows.append({'ticker': norm(m.group(1).lstrip('$').split('/')[-1]) if m.group(1) else '', 'name': m.group(2).replace('\\"', '"'), 'weight': float(m.group(3)) / 100})
    m = re.search(r'[Aa]s of ([A-Z][a-z]{2} \d{1,2}, \d{4})', html)
    asof = dt.datetime.strptime(m.group(1), '%b %d, %Y').date().isoformat() if m else dt.date.today().isoformat()
    return asof, rows, 'Top holdings only'


def holdings(universe):
    spec = universe['holdings']
    old = (load('holdings.json') or {}).get('funds', {})
    out, failed = {}, []
    jobs = [(f, 'vanguard') for f in spec['vanguard']] + [(f, 'nasdaq100') for f in spec['nasdaq100']] + [(f, 'stockanalysis') for f in spec['stockanalysis']]
    n100 = None
    for fund, src in jobs:
        try:
            note = ''
            if src == 'vanguard':
                asof, rows = vanguard(fund)
            elif src == 'nasdaq100':
                n100 = n100 or nasdaq100()
                asof, rows, note = n100
            else:
                asof, rows, note = stockanalysis(fund)
            rows = sorted((r for r in rows if r['weight'] > 0), key=lambda r: -r['weight'])[:TOP_N]
            if not rows:
                raise ValueError('empty')
            for r in rows:
                r['weight'] = round(r['weight'], 6)
            out[fund] = {'asOf': asof, 'source': src, 'note': note, 'holdings': rows}
        except Exception as e:  # noqa: BLE001
            failed.append(f'{fund}({type(e).__name__})')
            if fund in old:
                out[fund] = old[fund]
        time.sleep(0.6)
    if not out:
        print('No holdings fetched; keeping the previous file.')
        return
    save('holdings.json', {'updated': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'alias': spec.get('alias', {}), 'funds': out})
    print(f'holdings: {len(out)} funds; failed: {" ".join(failed) or "none"}')


# ---------------- sectors ----------------
def sectors(universe):
    """data/sectors.json {T: [sector, country]} for the universe and every ticker inside the funds."""
    want = set(universe['stocks'])
    for f in ((load('holdings.json') or {}).get('funds') or {}).values():
        want.update(h['ticker'] for h in f.get('holdings', []) if h.get('ticker'))
    try:
        d = json.loads(get('https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&download=true'))
        rows = d['data']['rows']
    except Exception as e:  # noqa: BLE001
        print(f'sectors: failed ({type(e).__name__}); keeping the previous file.')
        return
    out = {}
    for r in rows:
        t = norm(r.get('symbol'))
        if t in want and (r.get('sector') or r.get('country')):
            out[t] = [r.get('sector') or '', r.get('country') or '']
    if len(out) < 50:
        print('sectors: too few rows; keeping the previous file.')
        return
    save('sectors.json', {'updated': dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%MZ'), 'tickers': out})
    print(f'sectors: {len(out)} tickers')


if __name__ == '__main__':
    with open(os.path.join(ROOT, 'tools', 'universe.json')) as f:
        uni = json.load(f)
    what = sys.argv[1:] or ['prices', 'holdings']
    ok = prices(uni) if 'prices' in what else True
    if 'holdings' in what:
        holdings(uni)
        sectors(uni)
    elif 'sectors' in what:
        sectors(uni)
    sys.exit(0 if ok else 1)
