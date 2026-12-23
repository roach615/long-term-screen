// Long-Term Stock Screen. Public data comes from data/*.json (built daily).
// Holdings entered under "My accounts" stay in this browser (localStorage). They are never sent anywhere.
'use strict';
let S = null;                       // summary.json
const byId = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n, d = 2) => n == null ? '–' : '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const pct = (x, d = 1) => x == null ? '–' : (x * 100).toFixed(d) + '%';
const num = (x, d = 1) => x == null ? '–' : Number(x).toFixed(d);
const big = n => n == null ? '–' : n >= 1e12 ? '$' + (n / 1e12).toFixed(2) + 'T' : n >= 1e9 ? '$' + (n / 1e9).toFixed(1) + 'B' : '$' + (n / 1e6).toFixed(0) + 'M';
const day = s => s ? new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '–';
const today = new Date().toISOString().slice(0, 10);
const daysTo = s => s ? Math.round((new Date(s + 'T12:00:00') - new Date(today + 'T12:00:00')) / 864e5) : null;
const statusClass = s => 's-' + String(s).split(' ')[0];
const chip = s => `<span class="chip ${statusClass(s)}">${esc(s === 'VIABLE' ? 'Passes' : s === 'BELOW SCORE' ? 'Below score' : s === 'CHECK DATA' ? 'Check data' : s === 'FAIL' ? 'Fails a rule' : 'Watchlist')}</span>`;
const sleeveChip = s => `<span class="chip c-${s}">${s === 'growth' ? 'Growth' : 'Value'}</span>`;
const ring = (v, c) => `<div class="ring" style="--p:${v};--c:${c || (v >= 70 ? 'var(--good)' : v >= 50 ? 'var(--warn)' : 'var(--bad)')}"><span>${v}</span></div>`;
const charts = {};
function chart(id, cfg) {
  if (!window.Chart) return;
  charts[id]?.destroy();
  const el = byId(id); if (!el) return;
  charts[id] = new Chart(el, cfg);
}
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const company = sym => S.companies.find(c => c.sym === sym);
const nearBuy = c => (c.bandPos != null && c.bandPos <= (S.rules.nearLowerBand ?? .15)) || (c.supportDist != null && c.supportDist <= (S.rules.nearSupportPct ?? .03));
const bandChip = c => c.band ? `<span class="chip ${c.bandPos < .15 ? 's-VIABLE' : c.bandPos > .85 ? 's-CHECK' : ''}">${esc(c.band.replace(' of bands', ''))}</span>` : '–';

// ---------- tabs ----------
byId('tabs').addEventListener('click', e => {
  const t = e.target.dataset.tab; if (!t) return;
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === t));
  history.replaceState(null, '', '#' + t);
  if (t === 'accounts') renderAccounts();
});

// ---------- overview ----------
function renderOverview() {
  const v = S.companies.filter(c => c.status === 'VIABLE').sort((a, b) => b.score - a.score);
  const soonE = S.companies.filter(c => { const d = daysTo(c.earnings); return d != null && d >= 0 && d <= 14; });
  const soonD = S.companies.filter(c => { const d = daysTo(c.exDiv); return d != null && d >= 0 && d <= 30; });
  const pickList = (list) => list.slice(0, 6).map(c => `<div class="pick" data-sym="${esc(c.sym)}">${ring(c.score)}<div class="nm"><b>${esc(c.sym)} · ${money(c.price)} ${nearBuy(c) ? `<span class="chip s-VIABLE">${c.supportDist != null && c.supportDist <= (S.rules.nearSupportPct ?? .03) ? 'Near support' : 'Near lower band'}</span>` : ''}${c.maxR === 'Buy' ? ' <span class="chip s-VIABLE">Both screens</span>' : ''}</b><span>${esc(c.name)}</span></div><div class="small muted" style="text-align:right">${c.divYield ? pct(c.divYield) + ' yield' : 'No dividend'}<br>${c.earnings && daysTo(c.earnings) >= 0 ? 'Earnings ' + day(c.earnings) : ''}</div></div>`).join('') || '<p class="muted">None pass today.</p>';
  byId('overview').innerHTML = `
  <div class="grid g4">
    <div class="card kpi"><div class="v">${v.filter(c => c.sleeve === 'growth').length}</div><div class="l">Growth companies passing</div></div>
    <div class="card kpi"><div class="v">${v.filter(c => c.sleeve === 'value').length}</div><div class="l">Value companies passing</div></div>
    <div class="card kpi"><div class="v">${soonE.length}</div><div class="l">Earnings reports in the next 14 days</div></div>
    <div class="card kpi"><div class="v">${soonD.length}</div><div class="l">Ex-dividend dates in the next 30 days</div></div>
  </div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3 style="margin-top:0">Top growth candidates</h3>${pickList(v.filter(c => c.sleeve === 'growth'))}</div>
    <div class="card"><h3 style="margin-top:0">Top value candidates</h3>${pickList(v.filter(c => c.sleeve === 'value'))}</div>
  </div>
  <div class="card" id="maxCard" style="margin-top:14px"></div>
  <div class="card" id="divCard" style="margin-top:14px"></div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3 style="margin-top:0">Highest scores</h3><div class="chart" style="height:300px"><canvas id="cTop"></canvas></div></div>
    <div class="card"><h3 style="margin-top:0">Results by sector</h3><div class="chart" style="height:300px"><canvas id="cSector"></canvas></div></div>
  </div>
  <h2>Fallback funds</h2>
  <div class="wrap"><table class="tbl"><thead><tr><th>Fund</th><th class="l">Tracks</th><th>Price</th><th>Yield</th><th>Yearly fee</th><th>Used when</th></tr></thead><tbody>
  ${Object.entries(S.etfs).map(([s, e]) => `<tr><td><b>${esc(s)}</b> <span class="muted small">${esc(e.name || '')}</span></td><td class="l">${esc(e.index)}</td><td>${money(e.price)}</td><td>${pct(e.divYield)}</td><td>${e.expense != null ? num(e.expense, 2) + '%' : '–'}</td><td>${S.fallback.growth.includes(s) ? 'Growth is short' : S.fallback.value.includes(s) ? 'Value is short' : '–'}</td></tr>`).join('')}
  </tbody></table></div>`;
  renderMax();
  renderDiv();
  byId('overview').querySelectorAll('.pick').forEach(p => p.onclick = () => openDetail(p.dataset.sym));
  const top = [...S.companies].sort((a, b) => b.score - a.score).slice(0, 15);
  chart('cTop', { type: 'bar', data: { labels: top.map(c => c.sym), datasets: [{ data: top.map(c => c.score), backgroundColor: top.map(c => c.status !== 'VIABLE' ? css('--line') : c.sleeve === 'growth' ? css('--growth') : css('--value')), borderRadius: 4 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: i => top[i.dataIndex].status } } }, scales: { x: { min: 0, max: 100 } }, onClick: (e, el) => el[0] && openDetail(top[el[0].index].sym) } });
  const secs = [...new Set(S.companies.map(c => c.sector).filter(Boolean))].sort();
  const cnt = st => secs.map(s => S.companies.filter(c => c.sector === s && st(c)).length);
  chart('cSector', { type: 'bar', data: { labels: secs, datasets: [
    { label: 'Passes', data: cnt(c => c.status === 'VIABLE'), backgroundColor: css('--good') },
    { label: 'Below score or watchlist', data: cnt(c => c.status === 'BELOW SCORE' || c.status === 'WATCHLIST'), backgroundColor: css('--line') },
    { label: 'Fails a rule', data: cnt(c => c.status === 'FAIL'), backgroundColor: css('--bad') },
    { label: 'Check data', data: cnt(c => c.status === 'CHECK DATA'), backgroundColor: css('--warn') }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, scales: { x: { stacked: true }, y: { stacked: true } }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } } } });
}

// ---------- dividend score (King Inspector-style, separate from the main score) ----------
const DPARTS = { growth: 'Growth', dividend: 'Dividend', safety: 'Safety', value: 'Value' };
const divChip = d => `<span class="chip ${d.status === 'STRONG' ? 's-VIABLE' : statusClass(d.status)}">${esc({ STRONG: 'Strong', 'BELOW SCORE': 'Below ' + S.dividendRules.strongScore, FAIL: 'Fails a rule', 'CHECK DATA': 'Check data' }[d.status])}</span>`;
function renderDiv() {
  const R = S.dividendRules, el = byId('divCard'); if (!R) { el.remove(); return; }
  const list = S.companies.filter(c => c.div?.status === 'STRONG').sort((a, b) => b.div.score - a.div.score);
  el.innerHTML = `<h3 style="margin-top:0">Strongest dividend scores: ${list.length}</h3>
    <p class="note">For dividend investing, using King Inspector-style rules. This is separate from the main score and doesn't change what passes.</p>
    ${list.length ? `<div class="wrap"><table class="tbl"><thead><tr><th>Company</th><th>Dividend score</th>${Object.values(DPARTS).map(p => `<th>${p}</th>`).join('')}<th>Yield</th><th>Yrs raised</th><th>Main screen</th>${MAX ? '<th>MaxDividends</th>' : ''}</tr></thead><tbody>${list.slice(0, 12).map(c => `<tr data-sym="${esc(c.sym)}"><td><b>${esc(c.sym)}</b> <span class="muted small">${esc((c.name || '').slice(0, 26))}</span></td><td><b>${c.div.score}</b></td>${Object.keys(DPARTS).map(p => `<td>${c.div.parts[p]}</td>`).join('')}<td>${pct(c.regularYield)}</td><td>${c.raiseYears || '–'}</td><td>${chip(c.status)}</td>${MAX ? `<td>${maxChip(c)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="muted">None today.</p>'}`;
  el.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => openDetail(tr.dataset.sym));
}

// ---------- MaxDividends list (private, browser only) ----------
// The monthly spreadsheet comes from a paid subscription, so it is read here in the browser and never uploaded.
const MAXKEY = 'lts.maxdividends.v1';
const loadMax = () => { try { return JSON.parse(localStorage.getItem(MAXKEY)); } catch { return null; } };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthName = m => m ? MONTHS[+m.slice(5) - 1] + ' ' + m.slice(0, 4) : '';
const ALIAS = { 'BF.A': 'BF.B' };     // two share classes of one company; this screen follows BF.B
let MAX = null;

async function readXlsx(buf) {
  const v = new DataView(buf), u8 = new Uint8Array(buf), txt = new TextDecoder();
  let e = buf.byteLength - 22;
  while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not an Excel (.xlsx) file.');
  const files = {};
  for (let i = 0, p = v.getUint32(e + 16, true), n = v.getUint16(e + 10, true); i < n; i++) {
    const nl = v.getUint16(p + 28, true);
    files[txt.decode(u8.subarray(p + 46, p + 46 + nl))] = { how: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) };
    p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  const xml = async name => {
    const f = files[name]; if (!f) return null;
    const start = f.at + 30 + v.getUint16(f.at + 26, true) + v.getUint16(f.at + 28, true);
    const blob = new Blob([u8.subarray(start, start + f.size)]);
    const s = f.how === 0 ? await blob.text() : await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    return new DOMParser().parseFromString(s, 'application/xml');
  };
  const all = (node, tag) => [...node.getElementsByTagNameNS('*', tag)];
  const words = n => all(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
  const ss = await xml('xl/sharedStrings.xml'), shared = ss ? all(ss, 'si').map(words) : [];
  const rels = Object.fromEntries(all(await xml('xl/_rels/workbook.xml.rels'), 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  const out = {};
  for (const s of all(await xml('xl/workbook.xml'), 'sheet')) {
    const t = rels[s.getAttribute('r:id')], doc = await xml(t.startsWith('/') ? t.slice(1) : 'xl/' + t);
    if (!doc) continue;
    out[s.getAttribute('name')] = all(doc, 'row').map(r => {
      const cells = [];
      for (const c of all(r, 'c')) {
        const col = [...(c.getAttribute('r') || '').replace(/\d/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        const val = all(c, 'v')[0]?.textContent, type = c.getAttribute('t');
        cells[col < 0 ? cells.length : col] = type === 's' ? shared[+val] : type === 'inlineStr' ? words(c) : val;
      }
      return cells;
    });
  }
  return out;
}

function parseMax(sheets, filename) {
  const list = {}; let skipped = 0;
  for (const [sheet, r] of [['Sell', 'Sell'], ['Hold', 'Hold'], ['Buy', 'Buy']]) {
    const name = Object.keys(sheets).find(n => n.trim().toLowerCase().startsWith(sheet.toLowerCase()));
    if (!name) throw new Error(`The file has no "${sheet}" sheet. Has MaxDividends changed its layout?`);
    const rows = sheets[name], head = (rows[0] || []).map(h => String(h ?? '').trim());
    for (const need of ['Ticker', 'Exchange']) if (!head.includes(need)) throw new Error(`The "${sheet}" sheet has no "${need}" column. Has MaxDividends changed its layout?`);
    for (const row of rows.slice(1)) {
      const g = k => { const i = head.indexOf(k); return i < 0 || row[i] == null ? '' : String(row[i]).trim(); };
      if (!g('Ticker')) continue;
      // Foreign tickers can match a different US company (BBY is both Balfour Beatty and Best Buy).
      if (!/^(NYSE|NASDAQ)/i.test(g('Exchange'))) { skipped++; continue; }
      const t = g('Ticker').toUpperCase().replace(/-/g, '.');
      const e = { r, n: g('Company Name'), q: +g('Business Quality Score') || null, s: +g('Dividend Safety Score') || null, v: g('Market Valuation'), f: g('Best For').replace(/^-$/, ''), w: g('Reason') };
      if (/^yes$/i.test(g("Max's Focus This Month"))) e.focus = 1;
      for (const k in e) if (e[k] === '' || e[k] == null) delete e[k];
      list[ALIAS[t] || t] = e;
    }
  }
  if (!Object.keys(list).length) throw new Error('No US-listed companies were found in that file.');
  const m = filename.match(new RegExp('(' + MONTHS.join('|') + ')[^0-9]*(20\\d\\d)', 'i'));
  const month = m ? m[2] + '-' + String(MONTHS.findIndex(x => x.toLowerCase() === m[1].toLowerCase()) + 1).padStart(2, '0') : today.slice(0, 7);
  return { v: 1, month, skipped, list };
}

function applyMax() {
  MAX = loadMax();
  for (const c of S.companies) { c.md = MAX?.list[c.sym] || null; c.maxR = c.md?.r ?? null; c.divScore = c.div?.score ?? null; }
}
const maxChip = c => c.md ? `<span class="chip ${c.md.r === 'Buy' ? 's-VIABLE' : c.md.r === 'Sell' ? 's-FAIL' : 's-CHECK'}">${esc(c.md.r)}</span>` : '–';
const maxWhy = c => [c.md.v, c.md.f && 'best for ' + c.md.f.toLowerCase(), c.md.focus && "Max's focus", c.md.w && c.md.w !== c.md.v && 'reason: ' + c.md.w].filter(Boolean).join(' · ');

function renderMax() {
  const el = byId('maxCard'); if (!el) return;
  const pick = `<label class="btn">${MAX ? 'Load a new month' : 'Load the monthly list'}<input type="file" id="maxFile" accept=".xlsx" hidden></label>`;
  if (!MAX) {
    el.innerHTML = `<h3 style="margin-top:0">MaxDividends</h3><p class="note">Load the monthly Buy-Hold-Sell spreadsheet to see where it agrees with this screen. It stays in this browser and is never uploaded.</p><div class="row">${pick}</div>`;
  } else {
    const by = f => S.companies.filter(c => c.md && f(c)).sort((a, b) => b.score - a.score);
    const both = by(c => c.maxR === 'Buy' && c.status === 'VIABLE');
    const no = by(c => c.maxR === 'Buy' && c.status !== 'VIABLE');
    const clash = by(c => c.maxR !== 'Buy' && c.status === 'VIABLE');
    const unseen = Object.entries(MAX.list).filter(([s, e]) => e.r === 'Buy' && !company(s)).map(([s]) => s);
    const table = (rows, last, cell) => `<div class="wrap"><table class="tbl"><thead><tr><th>Company</th><th>Score</th><th>Price</th><th>Yield</th><th>MaxDividends</th><th class="l">${last}</th></tr></thead><tbody>${rows.map(c => `<tr data-sym="${esc(c.sym)}"><td><b>${esc(c.sym)}</b> <span class="muted small">${esc((c.name || '').slice(0, 26))}</span></td><td><b>${c.score}</b></td><td>${money(c.price)}</td><td>${pct(c.divYield)}</td><td>${maxChip(c)}</td><td class="why">${cell(c)}</td></tr>`).join('')}</tbody></table></div>`;
    el.innerHTML = `<h3 style="margin-top:0">Both screens agree: ${both.length} ${both.length === 1 ? 'company' : 'companies'}</h3>
      <p class="note">MaxDividends rates these a buy in its ${esc(monthName(MAX.month))} list, and they pass this screen today.</p>
      ${MAX.month < today.slice(0, 7) ? `<div class="flag">This is the ${esc(monthName(MAX.month))} list. Load the new month when you have it.</div>` : ''}
      ${both.length ? table(both, 'MaxDividends view', c => esc(maxWhy(c)) + (nearBuy(c) ? ' · <b>near support or lower band</b>' : '')) : '<p class="muted">None today.</p>'}
      ${clash.length ? `<details style="margin-top:10px"><summary>Passes here, but MaxDividends says hold or sell (${clash.length})</summary>${table(clash, 'MaxDividends view', c => esc(maxWhy(c)))}</details>` : ''}
      ${no.length ? `<details style="margin-top:10px"><summary>MaxDividends buys that don't pass here (${no.length})</summary>${table(no, 'Why not', c => chip(c.status) + ' ' + esc([...c.fails, ...c.dataIssues].join('; ')))}</details>` : ''}
      <p class="note">${unseen.length ? `Buys this screen doesn't cover yet: ${esc(unseen.join(', '))}. ` : ''}${MAX.skipped ? MAX.skipped + ' foreign-listed companies on the list are left out. ' : ''}Private to this browser.</p>
      <div class="row">${pick}<button class="btn" id="maxCopy">Copy list for the daily email</button><button class="btn" id="maxDel">Remove</button><span class="small" id="maxMsg"></span></div>`;
  }
  const say = (t, bad) => { const m = byId('maxMsg'); if (m) m.innerHTML = t; else if (bad) alert(t); };
  byId('maxFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const got = parseMax(await readXlsx(await f.arrayBuffer()), f.name);
      localStorage.setItem(MAXKEY, JSON.stringify(got));
    } catch (err) { alert('Could not load that file. ' + err.message); return; }
    refreshMax();
  };
  if (!MAX) return;
  el.querySelectorAll('tbody tr').forEach(tr => tr.onclick = () => openDetail(tr.dataset.sym));
  byId('maxDel').onclick = () => { localStorage.removeItem(MAXKEY); refreshMax(); };
  byId('maxCopy').onclick = async () => {
    const [user, repo] = [location.hostname.split('.')[0], location.pathname.split('/')[1]];
    const link = location.hostname.endsWith('github.io') ? `<a href="https://github.com/${esc(user)}/${esc(repo)}/settings/secrets/actions/MAXDIV_LIST" target="_blank" rel="noopener">MAXDIV_LIST secret on GitHub</a>` : 'MAXDIV_LIST secret on GitHub';
    try { await navigator.clipboard.writeText(JSON.stringify(MAX)); say('Copied. Paste it into the ' + link + '.'); }
    catch { say('This browser blocked copying. Try it on a computer.'); }
  };
}
function refreshMax() { applyMax(); renderOverview(); renderScreener(); }

// ---------- screener ----------
const COLS = [
  ['sym', 'Company'], ['status', 'Result'], ['score', 'Score'], ['divScore', 'Dividend score'], ['sleeve', 'Type'], ['maxR', 'MaxDividends'], ['price', 'Price'], ['revCagr', 'Revenue growth'],
  ['pe', 'P/E'], ['medPE', 'Usual P/E'], ['divYield', 'Yield'], ['payout', 'Payout'], ['raiseYears', 'Yrs raised'], ['bandPos', 'Bands'], ['supportDist', 'Above support'], ['earnings', 'Next earnings'], ['why', 'Notes']];
let sortKey = 'score', sortDir = -1;
function renderScreener() {
  const secs = [...new Set(S.companies.map(c => c.sector).filter(Boolean))].sort();
  byId('screener').innerHTML = `<div class="filters">
    <input id="q" placeholder="Search ticker or name" size="22">
    <select id="fs"><option value="">All results</option><option>VIABLE</option><option>BELOW SCORE</option><option>WATCHLIST</option><option>FAIL</option><option>CHECK DATA</option></select>
    <select id="fl"><option value="">Growth and value</option><option value="growth">Growth</option><option value="value">Value</option></select>
    <select id="fc"><option value="">All sectors</option>${secs.map(s => `<option>${esc(s)}</option>`).join('')}</select>
    <label class="row small"><input type="checkbox" id="fd"> Pays a dividend</label><label class="row small"><input type="checkbox" id="fn"> Near support or lower band</label></div>
    <div class="wrap"><table class="tbl" id="st"><thead><tr>${COLS.filter(([k]) => k !== 'maxR' || MAX).map(([k, l]) => `<th data-k="${k}" class="${k === 'sym' || k === 'why' ? 'l' : ''}">${l}</th>`).join('')}</tr></thead><tbody></tbody></table></div>
    <p class="note">Click a column to sort and a row for details. "Usual P/E" is the median of the last few year-end P/Es. "Bands" and "Above support" are timing hints and are not part of the score.</p>`;
  ['q', 'fs', 'fl', 'fc', 'fd', 'fn'].forEach(id => byId(id).oninput = fillScreener);
  byId('st').querySelector('thead').onclick = e => { const k = e.target.dataset.k; if (!k || k === 'why') return; sortDir = sortKey === k ? -sortDir : -1; sortKey = k; fillScreener(); };
  byId('st').querySelector('tbody').onclick = e => { const tr = e.target.closest('tr'); tr && openDetail(tr.dataset.sym); };
  fillScreener();
}
function fillScreener() {
  const q = byId('q').value.toLowerCase(), fs = byId('fs').value, fl = byId('fl').value, fc = byId('fc').value, fd = byId('fd').checked, fn = byId('fn').checked;
  const list = S.companies.filter(c => (!q || c.sym.toLowerCase().includes(q) || (c.name || '').toLowerCase().includes(q)) && (!fs || c.status === fs) && (!fl || c.sleeve === fl) && (!fc || c.sector === fc) && (!fd || c.divYield > 0) && (!fn || nearBuy(c)))
    .sort((a, b) => { const x = a[sortKey], y = b[sortKey]; return x == null ? 1 : y == null ? -1 : (x > y ? 1 : x < y ? -1 : 0) * sortDir; });
  byId('st').querySelector('tbody').innerHTML = list.map(c => `<tr data-sym="${esc(c.sym)}"><td><b>${esc(c.sym)}</b> <span class="muted small">${esc((c.name || '').slice(0, 28))}</span></td><td>${chip(c.status)}</td><td><b>${c.score}</b></td><td>${c.divScore ?? '–'}</td><td>${sleeveChip(c.sleeve)}</td>${MAX ? `<td>${maxChip(c)}</td>` : ''}
    <td>${money(c.price)}</td><td>${pct(c.revCagr)}</td><td>${num(c.pe)}</td><td>${num(c.medPE)}</td><td>${pct(c.divYield)}</td><td>${pct(c.payout, 0)}</td><td>${c.raiseYears || '–'}</td><td>${bandChip(c)}</td><td>${pct(c.supportDist)}</td><td>${c.earnings ? day(c.earnings) : '–'}</td>
    <td class="why">${esc([...c.fails, ...c.dataIssues, ...c.notes].join('; '))}</td></tr>`).join('');
}

// ---------- calendar ----------
function renderCalendar() {
  const ev = [];
  for (const c of S.companies) {
    if (c.earnings) ev.push({ d: c.earnings, sym: c.sym, what: 'Earnings report', c });
    if (c.exDiv) ev.push({ d: c.exDiv, sym: c.sym, what: 'Ex-dividend date', c });
    if (c.payDate) ev.push({ d: c.payDate, sym: c.sym, what: 'Dividend paid', c });
  }
  const up = ev.filter(e => daysTo(e.d) >= 0 && daysTo(e.d) <= 60).sort((a, b) => a.d.localeCompare(b.d));
  byId('calendar').innerHTML = `<h2>Next 60 days</h2>
  <div class="wrap"><table class="tbl"><thead><tr><th>Date</th><th class="l">Company</th><th class="l">Event</th><th>Result</th><th>Score</th><th>Yield</th></tr></thead><tbody>
  ${up.map(e => `<tr data-sym="${esc(e.sym)}"><td>${day(e.d)} <span class="muted small">(${daysTo(e.d) === 0 ? 'today' : 'in ' + daysTo(e.d) + 'd'})</span></td><td class="l"><b>${esc(e.sym)}</b> <span class="muted small">${esc(e.c.name)}</span></td><td class="l">${e.what}</td><td>${chip(e.c.status)}</td><td>${e.c.score}</td><td>${pct(e.c.divYield)}</td></tr>`).join('') || '<tr><td colspan="6" class="l muted">No dates found.</td></tr>'}
  </tbody></table></div>
  <p class="note">To receive a dividend you must own the shares before the ex-dividend date. Earnings dates are Yahoo's estimate until the company confirms them.</p>`;
  byId('calendar').querySelector('tbody').onclick = e => { const tr = e.target.closest('tr'); tr?.dataset.sym && openDetail(tr.dataset.sym); };
}

// ---------- company detail ----------
const PARTS = { growth: 'Growth', quality: 'Quality', balance: 'Balance sheet', price: 'Price', dividend: 'Dividend' };
async function openDetail(sym) {
  const dlg = byId('detail'), body = byId('detailBody');
  body.innerHTML = '<div class="dbody">Loading…</div>'; dlg.showModal();
  let d;
  try { d = await (await fetch(`data/t/${encodeURIComponent(sym)}.json`)).json(); } catch { body.innerHTML = '<div class="dbody">Could not load this company.</div>'; return; }
  const m = d.m, med = d.sectorMedian || {};
  const peers = [sym, ...d.peers].map(company).filter(Boolean);
  const up = m.target && m.price ? m.target / m.price - 1 : null;
  const cmp = [['Revenue growth (3 yr)', 'revCagr', pct], ['Operating margin', 'opMargin', pct], ['Return on capital', 'roic', pct], ['P/E', 'pe', num], ['Free cash flow yield', 'fcfYield', pct], ['Dividend yield', 'divYield', pct], ['Payout ratio', 'payout', x => pct(x, 0)], ['Net debt / EBITDA', 'netDebtToEbitda', num]];
  body.innerHTML = `<div class="dhead">${ring(d.score)}<div><h2>${esc(sym)} <span class="muted" style="font-weight:400">${esc(m.name)}</span></h2>
    <div class="row small">${chip(d.status)} ${sleeveChip(d.sleeve)} <span class="muted">${esc(m.sector || '')} · ${esc(m.industry || '')} · ${big(m.cap)}</span></div></div><button class="x" onclick="detail.close()" aria-label="Close">×</button></div>
  <div class="dbody">
    ${company(sym)?.md ? `<div class="flag ${company(sym).maxR === 'Buy' ? 'good' : company(sym).maxR === 'Sell' ? 'bad' : ''}">MaxDividends (${esc(monthName(MAX.month))}): <b>${esc(company(sym).maxR)}</b>. ${esc(maxWhy(company(sym)))}</div>` : ''}
    ${[...d.fails.map(f => `<div class="flag bad">Fails: ${esc(f)}</div>`), ...d.dataIssues.map(f => `<div class="flag">Data check: ${esc(f)}. Confirm on the company's latest filing.</div>`), ...d.notes.map(f => `<div class="flag">${esc(f)}</div>`)].join('')}
    <div class="dates" style="margin:12px 0">
      <div><span class="muted small">Price (${day(m.asOf)})</span><b>${money(m.price)}</b><span class="small muted">52-wk ${money(m.lo52)}–${money(m.hi52)}</span></div>
      <div><span class="muted small">Next earnings</span><b>${day(m.earnings)}</b><span class="small muted">${m.earnings ? (daysTo(m.earnings) === 0 ? 'today' : daysTo(m.earnings) === 1 ? 'tomorrow' : daysTo(m.earnings) > 0 ? 'in ' + daysTo(m.earnings) + ' days' : 'passed') : ''}</span></div>
      <div><span class="muted small">Ex-dividend / paid</span><b>${day(m.exDiv)}</b><span class="small muted">${m.payDate ? 'paid ' + day(m.payDate) : ''}</span></div>
      <div><span class="muted small">Dividend</span><b>${m.dps ? money(m.dps) + '/yr · ' + pct(m.divYield) : 'None'}</b><span class="small muted">${m.raiseYears ? m.raiseYears + ' yrs of raises (approx.)' : ''}</span></div>
      <div><span class="muted small">Analyst target (${m.analysts || 0})</span><b>${money(m.target)}</b><span class="small muted">${up != null ? (up >= 0 ? '+' : '') + pct(up) + ' · ' : ''}${esc(m.rating || '')}</span></div>
    </div>
    ${d.tech ? `<div class="card" style="margin-bottom:14px"><h3 style="margin-top:0">Last 12 months: Bollinger Bands and support</h3>
      <div class="row small" style="margin-bottom:6px">${bandChip(m)} <span class="muted">Nearest support ${money(d.tech.support[0]?.level)}${m.supportDist != null ? ' (' + pct(m.supportDist) + ' above)' : ''}${d.tech.resistance[0] ? ' · resistance ' + money(d.tech.resistance[0].level) : ''} · 50-day ${money(d.tech.sma50)} · 200-day ${money(d.tech.sma200)}</span></div>
      <div class="chart" style="height:300px"><canvas id="cTech"></canvas></div>
      <p class="note">Bands are the 20-day average plus and minus 2 standard deviations. Support lines are recent lows the price turned up from, more touches meaning a stronger level. These are timing hints, not part of the score; a stock can fall through support.</p></div>` : ''}
    <div class="grid g2">
      <div class="card"><h3 style="margin-top:0">Score breakdown</h3><div class="bars">${Object.entries(PARTS).map(([k, l]) => `<div class="b"><span>${l}</span><div class="track"><div class="fill" style="width:${d.parts[k] ?? 0}%;background:${d.parts[k] == null ? 'transparent' : d.parts[k] >= 70 ? 'var(--good)' : d.parts[k] >= 40 ? 'var(--warn)' : 'var(--bad)'}"></div></div><b>${d.parts[k] ?? '–'}</b></div>`).join('')}</div>
        <p class="note">${d.sleeve === 'growth' ? 'Growth' : 'Value'} weights. ${d.type !== 'standard' ? 'Scored with ' + d.type + ' rules.' : ''}</p></div>
      ${d.div ? `<div class="card"><h3 style="margin-top:0">Dividend score: ${d.div.score ?? '–'} ${divChip(d.div)}</h3><div class="bars">${Object.entries(DPARTS).map(([k, l]) => `<div class="b"><span>${l}</span><div class="track"><div class="fill" style="width:${d.div.parts[k] ?? 0}%;background:${d.div.parts[k] >= 70 ? 'var(--good)' : d.div.parts[k] >= 40 ? 'var(--warn)' : 'var(--bad)'}"></div></div><b>${d.div.parts[k] ?? '–'}</b></div>`).join('')}</div>
        <p class="note">${d.div.fails.length ? 'Fails: ' + esc(d.div.fails.join('; ')) + '. ' : ''}King Inspector-style rules, separate from the main score.</p></div>` : ''}
      <div class="card"><h3 style="margin-top:0">Price, 5 years (weekly)</h3><div class="chart"><canvas id="cPrice"></canvas></div></div>
      <div class="card"><h3 style="margin-top:0">Revenue and profit by year</h3><div class="chart"><canvas id="cFin"></canvas></div></div>
      <div class="card"><h3 style="margin-top:0">Dividends per share by year</h3>${m.paysDividend ? '<div class="chart"><canvas id="cDiv"></canvas></div>' : '<p class="muted">Pays no dividend. Its profits stay in the business.</p>'}</div>
    </div>
    <h3>Compared with the sector</h3>
    <div class="wrap"><table class="tbl"><thead><tr><th>Measure</th><th>${esc(sym)}</th><th>${esc(m.sector || 'Sector')} median</th></tr></thead><tbody>
    ${cmp.map(([l, k, f]) => `<tr><td>${l}</td><td><b>${f(m[k])}</b></td><td>${f(med[k])}</td></tr>`).join('')}</tbody></table></div>
    <h3>Peers</h3>
    <div class="wrap"><table class="tbl"><thead><tr><th>Company</th><th>Result</th><th>Score</th><th>Value</th><th>Revenue growth</th><th>Margin</th><th>P/E</th><th>Usual P/E</th><th>Yield</th><th>Payout</th></tr></thead><tbody>
    ${peers.map(p => `<tr data-sym="${esc(p.sym)}" style="${p.sym === sym ? 'font-weight:700' : ''}"><td><b>${esc(p.sym)}</b> <span class="muted small">${esc((p.name || '').slice(0, 24))}</span></td><td>${chip(p.status)}</td><td>${p.score}</td><td>${big(p.cap)}</td><td>${pct(p.revCagr)}</td><td>${pct(p.opMargin)}</td><td>${num(p.pe)}</td><td>${num(p.medPE)}</td><td>${pct(p.divYield)}</td><td>${pct(p.payout, 0)}</td></tr>`).join('')}</tbody></table></div>
    <p class="note">Peers are the closest-sized companies in the same industry, then sector, from this screen's list. Data through ${day(m.dataThrough)}.</p>
  </div>`;
  body.querySelectorAll('tbody tr[data-sym]').forEach(tr => tr.onclick = () => tr.dataset.sym !== sym && openDetail(tr.dataset.sym));
  chart('cPrice', { type: 'line', data: { labels: d.weekly.map(w => w[0]), datasets: [{ data: d.weekly.map(w => w[1]), borderColor: css('--accent'), borderWidth: 1.5, pointRadius: 0, fill: false }] },
    options: { maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: { x: { ticks: { maxTicksLimit: 6 } } } } });
  if (d.tech) {
    const T = d.tech.chart, flat = v => T.d.map(() => v), dash = { borderDash: [6, 4], borderWidth: 1, pointRadius: 0, fill: false };
    chart('cTech', { type: 'line', data: { labels: T.d, datasets: [
      { label: 'Price', data: T.c, borderColor: css('--ink'), borderWidth: 1.6, pointRadius: 0 },
      { label: 'Upper band', data: T.up, borderColor: 'rgba(31,95,191,.35)', borderWidth: 1, pointRadius: 0, fill: false },
      { label: 'Lower band', data: T.lo, borderColor: 'rgba(31,95,191,.35)', backgroundColor: 'rgba(31,95,191,.08)', borderWidth: 1, pointRadius: 0, fill: '-1' },
      { label: '50-day', data: T.s50, borderColor: css('--warn'), borderWidth: 1, pointRadius: 0 },
      { label: '200-day', data: T.s200, borderColor: css('--value'), borderWidth: 1, pointRadius: 0 },
      ...d.tech.support.map((s, i) => ({ label: `Support ${money(s.level)} (${s.touches}x)`, data: flat(s.level), borderColor: css('--good'), ...dash })),
      ...d.tech.resistance.slice(0, 1).map(s => ({ label: `Resistance ${money(s.level)}`, data: flat(s.level), borderColor: css('--bad'), ...dash }))] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } }, tooltip: { callbacks: { label: i => i.dataset.label.split(' (')[0].replace(/ \$.*/, '') + ': ' + money(i.raw) } } },
        scales: { x: { ticks: { maxTicksLimit: 7 } }, y: { ticks: { callback: v => '$' + v } } } } });
  }
  const yrs = d.revY.map(r => r[0].slice(0, 4)).reverse(), ni = Object.fromEntries(d.niY.map(r => [r[0].slice(0, 4), r[1]]));
  chart('cFin', { type: 'bar', data: { labels: yrs, datasets: [{ label: 'Revenue', data: d.revY.map(r => r[1] / 1e9).reverse(), backgroundColor: css('--line') }, { label: 'Net income', data: yrs.map(y => ni[y] != null ? ni[y] / 1e9 : null), backgroundColor: css('--accent') }] },
    options: { maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } }, tooltip: { callbacks: { label: i => i.dataset.label + ': $' + i.raw?.toFixed(1) + 'B' } } }, scales: { y: { ticks: { callback: v => '$' + v + 'B' } } } } });
  const dy = Object.entries(d.divByYear).filter(([y]) => +y < +today.slice(0, 4) && +y >= +today.slice(0, 4) - 10);
  chart('cDiv', { type: 'bar', data: { labels: dy.map(x => x[0]), datasets: [{ data: dy.map(x => x[1]), backgroundColor: css('--value') }] }, options: { maintainAspectRatio: false, plugins: { legend: { display: false } } } });
}
byId('detail').addEventListener('click', e => { if (e.target.id === 'detail') e.target.close(); });

// ---------- my accounts (private, browser only) ----------
const KEY = 'lts.accounts.v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } };
const save = a => { try { localStorage.setItem(KEY, JSON.stringify(a)); } catch { alert('This browser would not save the accounts. Download a backup instead.'); } };
let current = 0;
function priceOf(sym, h) { return company(sym)?.price ?? S.etfs[sym]?.price ?? (h.price ? +h.price : null); }
function growthPart(sym, h) { const e = S.etfs[sym]; if (e) return e.growthShare; const c = company(sym); if (c) return c.sleeve === 'growth' ? 1 : 0; return h.type === 'growth' ? 1 : 0; }
const twins = sym => S.etfs[sym] ? Object.keys(S.etfs).filter(x => S.etfs[x].index === S.etfs[sym].index) : [sym];
const capFor = sym => S.etfs[sym]?.broad ? S.rules.etfCap : S.rules.stockCap;

function review(a) {
  const R = S.rules, val = {}, missing = [];
  for (const h of a.holdings) { const p = priceOf(h.sym, h); if (p && h.shares) val[h.sym] = (val[h.sym] || 0) + h.shares * p; else if (h.sym) missing.push(h.sym); }
  const invested = Object.values(val).reduce((x, y) => x + y, 0), cash = +a.cash || 0, deposit = +a.deposit || 0, total = invested + cash + deposit;
  const capsOn = total >= R.capsStartAt, over = [], warn = [];
  const held = s => twins(s).reduce((x, t) => x + (val[t] || 0), 0);
  for (const s in val) {
    const g = twins(s).filter(x => val[x]); if (g[0] !== s) continue;
    const w = held(s) / total, c = capFor(s);
    if (capsOn && w > c) over.push({ sym: g.join(' + '), w, c }); else if (capsOn && S.etfs[s]?.broad && w > R.etfWarn) warn.push({ sym: g.join(' + '), w });
  }
  const hmap = Object.fromEntries(a.holdings.map(h => [h.sym, h]));
  const growth = Object.keys(val).reduce((x, s) => x + val[s] * growthPart(s, hmap[s]), 0);
  const gs = invested ? growth / invested : 0, need = gs < R.growthTarget ? 'growth' : 'value';
  const room = s => capsOn ? Math.max(0, capFor(s) * total - held(s)) : Infinity;
  const paused = s => (a.noBuyUntil?.[s] || '') > today;
  const choices = S.companies.filter(c => c.status === 'VIABLE' && c.sleeve === need && !paused(c.sym)).sort((x, y) => y.score - x.score)
    .map(c => ({ ...c, weight: (val[c.sym] || 0) / total, room: room(c.sym), overLimit: capsOn && room(c.sym) < R.minBuy }));
  const fb = S.fallback[need].find(s => S.etfs[s] && !paused(s) && room(s) >= R.minBuy) || 'CASH';
  const owned = Object.keys(val);
  const sellReview = owned.map(company).filter(c => c?.status === 'FAIL');
  const checkData = owned.map(company).filter(c => c?.status === 'CHECK DATA');
  const unchecked = owned.filter(s => !S.etfs[s] && !company(s));
  const harvest = a.holdings.filter(h => h.cost > 0 && val[h.sym]).map(h => ({ sym: h.sym, gain: val[h.sym] - h.cost, p: val[h.sym] / h.cost - 1 }))
    .filter(g => -g.gain >= R.harvestMinLoss && -g.p >= R.harvestMinPercent).sort((x, y) => x.gain - y.gain);
  const stale = a.updated && daysTo(a.updated) < -95;
  return { val, invested, total, capsOn, over, warn, gs, need, choices, fb, room: fb === 'CASH' ? 0 : room(fb), sellReview, checkData, unchecked, harvest, stale, missing, available: cash + deposit };
}

function renderAccounts() {
  if (!S) return;
  const accts = load(); current = Math.min(current, Math.max(0, accts.length - 1));
  const el = byId('accounts');
  const head = `<div class="private"><b>Private to this browser.</b> Accounts you enter here are saved only on this device. They are not uploaded to GitHub or anywhere else. Download a backup to move them to another device.</div>
  <div class="row" style="margin-bottom:14px">${accts.map((a, i) => `<button class="btn ${i === current ? 'primary' : ''}" data-acct="${i}">${esc(a.name)}</button>`).join('')}
    <button class="btn" id="addAcct">+ Add account</button><span style="flex:1"></span>
    <button class="btn" id="exportB">Download backup</button><label class="btn">Restore backup<input type="file" id="importB" accept=".json" hidden></label></div>`;
  if (!accts.length) { el.innerHTML = head + '<p class="muted">Add an account, or restore a backup file.</p>'; wireAccounts(accts); return; }
  const a = accts[current], r = review(a), R = S.rules;
  const list = r.choices.slice(0, 8);
  el.innerHTML = head + `
  <div class="grid g4">
    <div class="card kpi"><div class="v">${money(r.total, 0)}</div><div class="l">Total, including ${money(r.available)} to invest</div></div>
    <div class="card kpi"><div class="v ${r.gs < R.growthTarget ? 's-CHECK' : ''}">${pct(r.gs, 0)}</div><div class="l">Growth share (target ${pct(R.growthTarget, 0)})</div></div>
    <div class="card kpi"><div class="v">${r.over.length}</div><div class="l">Holdings over your limit</div></div>
    <div class="card kpi"><div class="v">${r.sellReview.length}</div><div class="l">Holdings for a sell review</div></div>
  </div>
  ${r.missing.length ? `<div class="flag bad">No price for ${esc(r.missing.join(', '))}. Enter a price in the holdings table, or totals will be wrong.</div>` : ''}
  ${r.stale ? '<div class="flag">Share counts were last updated over three months ago. Reinvested dividends have changed them.</div>' : ''}
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h3 style="margin-top:0">This run looks for ${r.need}</h3>
      ${list.length ? list.map(c => `<div class="pick" data-sym="${esc(c.sym)}">${ring(c.score)}<div class="nm"><b>${esc(c.sym)} · ${money(c.price)} ${nearBuy(c) ? `<span class="chip s-VIABLE">${c.supportDist != null && c.supportDist <= (S.rules.nearSupportPct ?? .03) ? 'Near support' : 'Near lower band'}</span>` : ''}</b><span>${esc(c.name)}</span></div><div class="small" style="text-align:right">${c.weight ? pct(c.weight) + ' owned<br>' : ''}${c.overLimit ? '<b class="s-FAIL">At or over limit</b>' : r.capsOn ? 'Room ' + money(c.room, 0) : ''}</div></div>`).join('')
        : `<p>No ${r.need} company passes today. Fallback: <b>${esc(r.fb)}</b>${r.fb !== 'CASH' ? ', room for ' + money(Math.min(r.room, r.available || r.room), 0) : ''}.</p>`}
      <p class="note">${r.capsOn ? `Limits: ${pct(R.stockCap, 0)} per stock or sector fund, ${pct(R.etfCap, 0)} per broad fund.` : `Limits start at ${money(R.capsStartAt, 0)}.`} Fallback if nothing passes: ${esc(r.fb)}.</p></div>
    <div class="card"><h3 style="margin-top:0">What you own</h3><div class="chart" style="height:260px"><canvas id="cAlloc"></canvas></div></div>
  </div>
  <div class="card" style="margin-top:14px"><h3 style="margin-top:0">Each holding against its limit</h3><div class="chart" style="height:${Math.max(180, Object.keys(r.val).length * 26)}px"><canvas id="cLimits"></canvas></div></div>
  ${r.sellReview.length ? `<h2>Sell review</h2>${r.sellReview.map(c => `<div class="flag bad"><b>${esc(c.sym)}</b> ${money(r.val[c.sym])}: ${esc(c.fails.join('; '))}</div>`).join('')}<p class="note">These fail a must-pass rule. Check the reason before deciding.</p>` : ''}
  ${r.checkData.length ? `<h2>Data to check</h2>${r.checkData.map(c => `<div class="flag"><b>${esc(c.sym)}</b>: ${esc(c.dataIssues.join('; '))}</div>`).join('')}<p class="note">These are not failures. Yahoo's data looked incomplete or wrong.</p>` : ''}
  ${r.unchecked.length ? `<p class="note">Owned but not scored: ${esc(r.unchecked.join(', '))}.</p>` : ''}
  ${r.harvest.length ? `<h2>Tax-loss candidates</h2>${r.harvest.map(h => `<div class="flag"><b>${esc(h.sym)}</b> down ${money(-h.gain)} (${pct(-h.p)})</div>`).join('')}<p class="note">A loss only counts if the same stock isn't bought 30 days before or after the sale, in any account you or your spouse own. Reinvested dividends count as buying. After selling, add the ticker under "Paused" below.</p>` : ''}
  <h2>Holdings</h2>
  <div class="row" style="margin-bottom:8px"><label>Name <input id="aName" value="${esc(a.name)}"></label><label>Cash <input id="aCash" type="number" step="0.01" value="${a.cash || 0}" style="width:110px"></label><label>Deposit to plan <input id="aDep" type="number" step="0.01" value="${a.deposit || 0}" style="width:110px"></label><label>Paused (ticker:YYYY-MM-DD) <input id="aPause" value="${esc(Object.entries(a.noBuyUntil || {}).map(([k, v]) => k + ':' + v).join(', '))}" size="24"></label></div>
  <div class="wrap"><table class="tbl htable"><thead><tr><th>Ticker</th><th>Shares</th><th>Total cost</th><th>Price</th><th>Value</th><th>Weight</th><th>Gain</th><th class="l">If not in the screen</th><th></th></tr></thead><tbody>
  ${a.holdings.map((h, i) => { const p = priceOf(h.sym, h), v = r.val[h.sym]; const known = company(h.sym) || S.etfs[h.sym];
    return `<tr data-i="${i}"><td><input data-f="sym" value="${esc(h.sym)}" size="6"></td><td><input data-f="shares" type="number" step="any" value="${h.shares ?? ''}"></td><td><input data-f="cost" type="number" step="0.01" value="${h.cost ?? ''}"></td>
    <td>${known ? money(p) : `<input data-f="price" type="number" step="0.01" value="${h.price ?? ''}" placeholder="price">`}</td><td>${money(v)}</td><td>${v ? pct(v / r.total) : '–'}</td><td class="${v && h.cost ? (v >= h.cost ? 's-VIABLE' : 's-FAIL') : ''}">${v && h.cost ? money(v - h.cost) : '–'}</td>
    <td class="l">${known ? '' : `<select data-f="type"><option value="value" ${h.type !== 'growth' ? 'selected' : ''}>Value</option><option value="growth" ${h.type === 'growth' ? 'selected' : ''}>Growth</option></select>`}</td><td><button class="btn" data-del="${i}">Remove</button></td></tr>`; }).join('')}
  </tbody></table></div>
  <div class="row" style="margin-top:8px"><button class="btn" id="addRow">+ Add holding</button><button class="btn primary" id="saveA">Save changes</button><button class="btn" id="delA">Delete account</button><span class="note">Last updated ${day(a.updated)}.</span></div>
  <details style="margin-top:12px"><summary>Paste holdings (ticker, shares, total cost per line)</summary><textarea id="paste" rows="6" style="width:100%;margin-top:8px" placeholder="PEP, 7.37013, 993.76"></textarea><button class="btn" id="doPaste">Replace holdings with this list</button></details>`;
  wireAccounts(accts);
  el.querySelectorAll('.pick').forEach(p => p.onclick = () => openDetail(p.dataset.sym));
  const syms = Object.keys(r.val).sort((x, y) => r.val[y] - r.val[x]);
  const pal = ['#1f5fbf', '#7a4fbf', '#1a7f4b', '#b26b00', '#0e7490', '#be185d', '#4d7c0f', '#9a3412', '#475569', '#6d28d9', '#0369a1', '#a16207', '#15803d', '#b91c1c'];
  chart('cAlloc', { type: 'doughnut', data: { labels: syms, datasets: [{ data: syms.map(s => +r.val[s].toFixed(2)), backgroundColor: syms.map((_, i) => pal[i % pal.length]), borderWidth: 0 }] },
    options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'right', labels: { boxWidth: 10 } }, tooltip: { callbacks: { label: i => `${i.label}: ${money(i.raw)} (${pct(i.raw / r.total)})` } } } } });
  chart('cLimits', { type: 'bar', data: { labels: syms, datasets: [
    { label: 'Weight', data: syms.map(s => +(r.val[s] / r.total * 100).toFixed(2)), backgroundColor: syms.map(s => r.capsOn && r.val[s] / r.total > capFor(s) ? css('--bad') : css('--accent')), borderRadius: 3 },
    { label: 'Limit', data: syms.map(s => capFor(s) * 100), type: 'line', showLine: false, pointStyle: 'line', pointRadius: 10, pointBorderWidth: 2, borderColor: css('--ink') }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { position: 'bottom', labels: { boxWidth: 12 } } }, scales: { x: { ticks: { callback: v => v + '%' } } } } });
}

function wireAccounts(accts) {
  const el = byId('accounts'), q = s => el.querySelector(s);
  el.querySelectorAll('[data-acct]').forEach(b => b.onclick = () => { current = +b.dataset.acct; renderAccounts(); });
  q('#addAcct').onclick = () => { const n = prompt('Account name (stays on this device):'); if (!n) return; accts.push({ name: n, cash: 0, deposit: 0, holdings: [], noBuyUntil: {}, updated: today }); save(accts); current = accts.length - 1; renderAccounts(); };
  q('#exportB').onclick = () => { const b = new Blob([JSON.stringify(load(), null, 1)], { type: 'application/json' }); const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = `accounts-backup-${today}.json`; a.click(); };
  q('#importB').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const d = JSON.parse(await f.text()); if (!Array.isArray(d)) throw 0; if (load().length && !confirm('Replace the accounts on this device with the backup?')) return; save(d); current = 0; renderAccounts(); } catch { alert('That file is not an accounts backup.'); } };
  if (!accts.length) return;
  const a = accts[current];
  const collect = () => {
    el.querySelectorAll('tr[data-i]').forEach(tr => { const h = a.holdings[+tr.dataset.i]; tr.querySelectorAll('[data-f]').forEach(i => { const f = i.dataset.f; h[f] = f === 'sym' ? i.value.trim().toUpperCase() : f === 'type' ? i.value : i.value === '' ? null : +i.value; }); });
    a.name = q('#aName').value.trim() || a.name; a.cash = +q('#aCash').value || 0; a.deposit = +q('#aDep').value || 0;
    a.noBuyUntil = Object.fromEntries(q('#aPause').value.split(',').map(x => x.trim().split(':').map(y => y.trim())).filter(([k, v]) => k && /^\d{4}-\d{2}-\d{2}$/.test(v || '')).map(([k, v]) => [k.toUpperCase(), v]));
    a.holdings = a.holdings.filter(h => h.sym); a.updated = today;
  };
  q('#saveA').onclick = () => { collect(); save(accts); renderAccounts(); };
  q('#addRow').onclick = () => { collect(); a.holdings.push({ sym: '', shares: null, cost: null }); save(accts); renderAccounts(); setTimeout(() => { const rows = el.querySelectorAll('tr[data-i] input[data-f=sym]'); rows[rows.length - 1]?.focus(); }); };
  el.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { collect(); a.holdings.splice(+b.dataset.del, 1); save(accts); renderAccounts(); });
  q('#delA').onclick = () => { if (!confirm(`Delete "${a.name}" from this device? This cannot be undone unless you have a backup.`)) return; accts.splice(current, 1); save(accts); current = 0; renderAccounts(); };
  q('#doPaste').onclick = () => {
    const rows = q('#paste').value.split(/\n/).map(l => l.split(/[,\t]/).map(x => x.trim())).filter(r => r[0]);
    const hs = rows.map(([s, sh, c]) => ({ sym: s.toUpperCase(), shares: +String(sh).replace(/[$,]/g, '') || null, cost: c ? +String(c).replace(/[$,]/g, '') : null }));
    if (!hs.length || !confirm(`Replace ${a.holdings.length} holdings with ${hs.length} from the list?`)) return;
    collect(); a.holdings = hs; save(accts); renderAccounts();
  };
}

// ---------- about ----------
function renderAbout() {
  const R = S.rules;
  byId('about').innerHTML = `<div class="card" style="max-width:820px">
  <h2>How the screen works</h2>
  <p>Every weekday morning the screen reads Yahoo Finance data for ${S.companies.length} US companies and rates each one from 0 to 100.</p>
  <h3>Must-pass rules</h3><ul class="list">
  <li>Profit over the last 12 months.</li><li>Positive free cash flow (operating cash flow for utilities and REITs).</li>
  <li>Net debt no more than 4x EBITDA (6x for utilities, 7x for REITs). Banks and insurers need equity of at least 5% of assets instead.</li>
  <li>Dividends no more than 75% of profit (85% of cash flow for REITs).</li><li>At least ${R.minAnnualReports} years of results, or it goes on the watchlist.</li></ul>
  <h3>Score</h3><p>Five parts: growth, quality, balance sheet, price and dividend. Growth companies (revenue up at least ${pct(R.growthSleeveMinRevenueCagr, 0)} a year) weight growth and quality most. Value companies weight price and dividend more. A score of ${R.buyScore}+ passes.</p>
  ${S.dividendRules ? `<h3>Dividend score</h3><p>A second score for companies that pay a dividend, modeled on King Inspector: growth ${S.dividendRules.weights.growth}%, dividend ${S.dividendRules.weights.dividend}%, safety ${S.dividendRules.weights.safety}%, value ${S.dividendRules.weights.value}%. "Strong" needs ${S.dividendRules.strongScore}+, every part at ${S.dividendRules.minPart}+, and a dividend no more than ${pct(S.dividendRules.maxPayout, 0)} of free cash flow (operating cash flow for REITs, profit for banks, insurers and utilities). REITs and utilities must also yield more than the 10-year Treasury${S.treasury10y ? ' (now ' + pct(S.treasury10y, 2) + ')' : ''}. It does not change the main score. "Yrs raised" and the dividend score leave out one-time special dividends.</p>` : ''}
  <h3>Check data</h3><p>When Yahoo's numbers look impossible or are missing, the company is marked "Check data" rather than failed. Confirm those on the company's own filings.</p>
  <h3>Limits</h3><p>${pct(R.stockCap, 0)} per stock or sector fund, ${pct(R.etfCap, 0)} per broad fund (warning at ${pct(R.etfWarn, 0)}). Funds on the same index share one limit. Over-limit companies still appear, labeled.</p>
  <h3>Bands and support</h3><p>Bollinger Bands use the last 20 trading days: the average, plus and minus 2 standard deviations. Support levels are recent lows the price turned up from, grouped when within 2%. "Near support" means within ${pct(R.nearSupportPct ?? .03, 0)} above it, or in the bottom ${pct(R.nearLowerBand ?? .15, 0)} of the bands. These help with timing among companies that already pass. They do not change scores.</p>
  <h3>What this is not</h3><p>The rules and weights are judgment calls and have not been tested against past results. A high score is not a prediction. Check any company before buying.</p></div>`;
}

// ---------- start ----------
(async function start() {
  try { S = await (await fetch('data/summary.json', { cache: 'no-cache' })).json(); }
  catch { byId('asof').textContent = 'The data has not been built yet.'; return; }
  byId('asof').textContent = `Prices through ${day(S.asOf)} · updated ${new Date(S.built).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}`;
  const warns = [];
  if (S.broken) warns.push('Too many companies failed to load in the latest run. Results may be incomplete.');
  if (S.stale.length) warns.push(`Yahoo did not respond for ${S.stale.length} companies, so their saved data was used: ${S.stale.join(', ')}.`);
  if (daysTo(S.asOf) < -5) warns.push('Prices are more than five days old. The daily update may have stopped.');
  byId('banner').innerHTML = warns.map(w => `<div class="warn">${esc(w)}</div>`).join('');
  const go = () => { applyMax(); renderOverview(); renderScreener(); renderCalendar(); renderAbout(); const t = location.hash.slice(1); if (t.startsWith('co=')) openDetail(decodeURIComponent(t.slice(3))); else if (t) document.querySelector(`nav button[data-tab="${t}"]`)?.click(); };
  if (window.Chart) go(); else window.addEventListener('load', go);
})();
