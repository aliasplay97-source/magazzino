'use strict';
/* REPORT, STORICO, etichette, modifiche da salvare. */

/* ---------- salvataggio a comando ---------- */
function renderSaveState() {
  const n = pendingCount();
  const b = $('#saveBtn');
  if (n) { b.className = 'savebtn dirty'; b.innerHTML = `${ICON.save}Salva<span class="badge">${n}</span>`; }
  else { b.className = 'savebtn'; b.innerHTML = `${ICON.check}${S.lastSaved ? 'Salvato' : 'Tutto salvato'}`; }
  const bar = $('#pendBar');
  bar.hidden = !n || S.cfg.save === 'auto';
  $('#pendText').textContent = n === 1 ? '1 modifica da salvare' : `${n} modifiche da salvare`;
}
async function doSave() {
  if (!pendingCount()) { toast(S.lastSaved ? `Tutto salvato alle ${timeOf(S.lastSaved)}` : 'Non ci sono modifiche da salvare'); return; }
  const b = $('#saveBtn'); b.disabled = true;
  try { const n = await commit(); feedback('add'); toast(`${n === 1 ? '1 modifica salvata' : n + ' modifiche salvate'}`, 'ok'); render(); }
  catch (e) { feedback('err'); toast('Salvataggio non riuscito: ' + esc(e.message || e.name), 'bad'); }
  b.disabled = false;
}
function pendingSheet() {
  const log = [...S.pend.log].reverse();
  const sh = sheet(`<div class="shead"><h2>Modifiche da salvare</h2>${xBtn}</div><div class="stack">
    ${log.length ? `<div class="list">${log.slice(0, 200).map((l) => `<div class="mv"><span class="unsaved"></span><div class="grow"><div class="t">${esc(l.t)}</div><div class="tiny muted">${timeOf(l.at)}</div></div></div>`).join('')}</div>
    ${log.length > 200 ? `<p class="tiny muted">… e altre ${log.length - 200}</p>` : ''}
    <button class="btn primary xl" id="pdSave" type="button">${ICON.save}Salva ${log.length === 1 ? 'la modifica' : 'tutte le ' + log.length + ' modifiche'}</button>
    <button class="btn danger" id="pdDrop" type="button">Annulla tutte le modifiche</button>
    <p class="tiny muted">Finché non salvi, le modifiche restano in una bozza sul telefono: se l'app si chiude le ritrovi alla riapertura.</p>`
    : '<div class="empty">Non ci sono modifiche da salvare.</div>'}</div>`);
  sh.el.querySelector('#pdSave') && (sh.el.querySelector('#pdSave').onclick = async () => { sh.close(); await doSave(); });
  sh.el.querySelector('#pdDrop') && (sh.el.querySelector('#pdDrop').onclick = () => confirmSheet('Annullare tutte le modifiche non salvate?', 'Annulla modifiche', async () => {
    sh.close(); closeAllSheets(); await discard(); UI.session = UI.session.filter((x) => S.moves.has(x)); UI.current = null; $('#current').innerHTML = ''; toast('Modifiche annullate: torni all\'ultimo salvataggio'); render();
  }, { detail: 'Vendite, carichi e prodotti modificati dopo l\'ultimo salvataggio verranno persi.' }));
}
$('#saveBtn').addEventListener('click', () => (pendingCount() ? pendingSheet() : doSave()));
$('#pendSave').addEventListener('click', doSave);
$('#pendReview').addEventListener('click', pendingSheet);

/* ---------- REPORT ---------- */
const RP = { days: 7 };
// vendite al netto dei resi (un reso ha variazione positiva, quindi sottrae da incasso e pezzi)
function salesIn(from, to) { return [...S.moves.values()].filter((m) => (m.type === 'sale' || m.type === 'return') && !m.u && m.at >= from && m.at < to); }
function renderReport() {
  $$('#rPeriod .chip').forEach((c) => c.setAttribute('aria-pressed', String(+c.dataset.p === RP.days)));
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const end = t0.getTime() + 864e5, start = end - RP.days * 864e5, prevStart = start - RP.days * 864e5;
  const cur = salesIn(start, end), prev = salesIn(prevStart, start);
  const rev = (a) => a.reduce((s, m) => s + -m.ch * m.pr, 0);
  const pcs = (a) => a.reduce((s, m) => s - m.ch, 0);
  const margin = (a) => a.reduce((s, m) => s + -m.ch * (m.pr - (m.co || 0)), 0);
  const tickets = (a) => new Set(a.filter((m) => m.type === 'sale').map((m) => m.sale || m.id)).size;
  const delta = (a, b) => { if (!b) return ''; const d = ((a - b) / b) * 100; return `<small style="color:${d >= 0 ? 'var(--load)' : 'var(--sale)'}">${d >= 0 ? '▲' : '▼'} ${Math.abs(d).toFixed(0)}% vs periodo prima</small>`; };
  const R = rev(cur), T = tickets(cur);
  const hasCost = cur.some((m) => m.co);
  $('#rKpis').innerHTML = [
    ['Incasso netto', money(R), delta(R, rev(prev)) || '<small>&nbsp;</small>'],
    ['Pezzi venduti', num(pcs(cur)), delta(pcs(cur), pcs(prev)) || '<small>&nbsp;</small>'],
    ['Margine lordo', hasCost ? money(margin(cur)) : '—', `<small>${hasCost && R ? ((margin(cur) / R) * 100).toFixed(0) + '% sull\'incasso' : 'inserisci i costi nei prodotti'}</small>`],
    ['Scontrino medio', T ? money(R / T) : '—', `<small>${num(T)} vendite</small>`],
  ].map(([l, v, s]) => `<div class="kpi"><span>${l}</span><b>${v}</b>${s}</div>`).join('');

  // grafico: incasso per giorno (o per ora se "Oggi")
  const hourly = RP.days === 1;
  const buckets = hourly ? Array.from({ length: 24 }, (_, h) => ({ k: h, lbl: String(h).padStart(2, '0'), v: 0 }))
    : Array.from({ length: RP.days }, (_, i) => { const d = new Date(start + i * 864e5 + 3600e3); return { k: dayKey(d), lbl: d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' }), w: d.toLocaleDateString('it-IT', { weekday: 'short' }), v: 0 }; });
  const bi = new Map(buckets.map((b, i) => [b.k, i]));
  for (const m of cur) { const k = hourly ? new Date(m.at).getHours() : dayKey(new Date(m.at)); const i = bi.get(k); if (i !== undefined) buckets[i].v += -m.ch * m.pr; }
  let shown = buckets;
  if (hourly) { const nz = buckets.filter((b) => b.v); const a = Math.min(8, ...nz.map((b) => b.k)), z = Math.max(20, ...nz.map((b) => b.k)); shown = buckets.slice(a, z + 1); }
  $('#rChart').innerHTML = `<div class="row" style="margin-bottom:10px"><h3 class="grow">${hourly ? 'Incasso per ora' : 'Incasso giornaliero'}</h3><span class="muted small num">${money(R)}</span></div>
    ${R > 0 ? barChart(shown, hourly) : '<div class="empty" style="padding:24px">Nessuna vendita nel periodo</div>'}
    ${R > 0 ? `<details class="help" style="margin-top:8px"><summary>Mostra come tabella</summary><div class="list" style="margin-top:8px">${shown.filter((b) => b.v).map((b) => `<div class="mv"><span class="grow">${esc(hourly ? b.lbl + ':00' : (b.w + ' ' + b.lbl))}</span><b class="num">${money(b.v)}</b></div>`).join('')}</div></details>` : ''}`;
  bindChart($('#rChart'), shown, hourly);

  // più venduti
  const by = new Map();
  for (const m of cur) { const x = by.get(m.vid) || { t: m.t, pid: m.pid, vid: m.vid, q: 0, r: 0 }; x.q += -m.ch; x.r += -m.ch * m.pr; by.set(m.vid, x); }
  const top = [...by.values()].filter((x) => x.q > 0).sort((a, b) => b.r - a.r).slice(0, 8);
  const maxR = top[0]?.r || 1;
  $('#rTop').innerHTML = `<h3 style="margin-bottom:6px">Più venduti</h3>${top.length ? top.map((x) => `<div class="rank"><div class="grow"><div class="row"><span class="grow small" style="font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(x.t)}</span><span class="small num">${money(x.r)}</span></div>
    <div class="row"><div class="meter grow"><i style="width:${Math.max(3, (x.r / maxR) * 100)}%"></i></div><span class="tiny muted num" style="min-width:48px;text-align:right">${num(x.q)} pz</span></div></div></div>`).join('') : '<div class="muted small">Nessuna vendita nel periodo</div>'}`;

  // da riordinare
  const low = [];
  for (const p of S.products.values()) for (const v of p.variants) if (v.qty <= minOf(v)) low.push({ p, v });
  low.sort((a, b) => a.v.qty - b.v.qty);
  $('#rReorder').innerHTML = `<div class="row" style="margin-bottom:6px"><h3 class="grow">Da riordinare</h3>${low.length ? '<button class="btn sm" id="rShare" type="button">' + ICON.share + 'Lista</button>' : ''}</div>
    ${low.length ? `<div>${low.slice(0, 30).map(({ p, v }) => `<button class="vrow" data-p="${esc(p.id)}" data-v="${esc(v.id)}" type="button" style="width:100%;border-left:0;border-right:0;border-top:0;background:none;text-align:left">${thumbHtml(p, v, 'sm')}<div class="grow"><div class="name">${esc(p.title)}</div><div class="sub">${esc(vLabel(v) || '')}${vLabel(v) ? ' · ' : ''}min. ${minOf(v)}</div></div>${stockPill(v)}</button>`).join('')}</div>
      ${low.length > 30 ? `<p class="tiny muted">… e altri ${low.length - 30}</p>` : ''}` : '<div class="muted small">Tutto sopra la scorta minima.</div>'}`;
  $$('#rReorder [data-v]').forEach((b) => { b.onclick = () => variantSheet(b.dataset.p, b.dataset.v); });
  $('#rShare') && ($('#rShare').onclick = async () => {
    const text = `Da riordinare – ${S.cfg.store || 'Magazzino'} (${new Date().toLocaleDateString('it-IT')})\n\n` + low.map(({ p, v }) => `• ${fullName(p, v)} — ${v.qty} pz (min ${minOf(v)})${v.sku ? ' · ' + v.sku : ''}`).join('\n');
    if (navigator.share) { try { await navigator.share({ title: 'Da riordinare', text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Lista copiata', 'ok'); } catch { deliverFile(`da-riordinare-${dayKey()}.txt`, text, 'text/plain'); }
  });

  // valore del magazzino
  let pz = 0, vp = 0, vc = 0, art = 0, outN = 0;
  for (const p of S.products.values()) for (const v of p.variants) { art++; const q = Math.max(0, v.qty); pz += q; vp += q * v.price; vc += q * (v.cost || 0); if (v.qty <= 0) outN++; }
  $('#rStock').innerHTML = `<h3 style="margin-bottom:10px">Magazzino oggi</h3><div class="two">
    <div><div class="tiny muted">Valore a prezzo di vendita</div><b class="num" style="font-size:19px">${money(vp)}</b></div>
    <div><div class="tiny muted">Valore al costo</div><b class="num" style="font-size:19px">${vc ? money(vc) : '—'}</b></div>
    <div><div class="tiny muted">Pezzi</div><b class="num" style="font-size:19px">${num(pz)}</b></div>
    <div><div class="tiny muted">Articoli · esauriti</div><b class="num" style="font-size:19px">${num(art)} · <span style="color:${outN ? 'var(--sale)' : 'inherit'}">${num(outN)}</span></b></div></div>`;
}
$('#rPeriod').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) { RP.days = +b.dataset.p; renderReport(); } });

function barChart(data, hourly) {
  const W = 340, H = 170, L = 40, B = 22, T = 8;
  const max = Math.max(...data.map((d) => d.v), 1);
  const step = niceStep(max / 3); const top = Math.ceil(max / step) * step;
  const pw = W - L - 4, ph = H - B - T;
  const bw = pw / data.length, gap = Math.max(2, bw * 0.28), w = Math.max(2, bw - gap);
  const y = (v) => T + ph - (v / top) * ph;
  let g = '';
  for (let v = 0; v <= top + 1e-9; v += step) g += `<line class="grid" x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end">${shortMoney(v)}</text>`;
  const every = Math.ceil(data.length / (hourly ? 7 : 6));
  const bars = data.map((d, i) => {
    const x = L + i * bw + gap / 2, h = (Math.max(0, d.v) / top) * ph, r = Math.min(4, w / 2, h);
    const yy = T + ph - h;
    const path = h > 0 ? `M${x},${T + ph}V${yy + r}Q${x},${yy} ${x + r},${yy}H${x + w - r}Q${x + w},${yy} ${x + w},${yy + r}V${T + ph}Z` : '';
    const lab = i % every === 0 || i === data.length - 1 ? `<text x="${x + w / 2}" y="${H - 6}" text-anchor="middle">${esc(hourly ? d.lbl : d.lbl.replace('.', ''))}</text>` : '';
    return `${path ? `<path class="bar" data-i="${i}" d="${path}"/>` : ''}<rect data-i="${i}" x="${L + i * bw}" y="${T}" width="${bw}" height="${ph}" fill="transparent"/>${lab}`;
  }).join('');
  return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafico dell'incasso">${g}<line class="grid" x1="${L}" x2="${W}" y1="${T + ph}" y2="${T + ph}" style="stroke:var(--line2)"/>${bars}</svg><div class="tip" hidden></div></div>`;
}
function bindChart(root, data, hourly) {
  const c = $('.chart', root); if (!c) return;
  const tip = $('.tip', c), svg = $('svg', c);
  const show = (i) => {
    const d = data[i]; if (!d) return;
    $$('.bar', svg).forEach((b) => b.classList.toggle('dim', +b.dataset.i !== i));
    const r = $(`rect[data-i="${i}"]`, svg).getBoundingClientRect(), cr = c.getBoundingClientRect();
    const barTop = $(`.bar[data-i="${i}"]`, svg)?.getBoundingClientRect().top ?? (cr.top + cr.height * 0.8);
    tip.hidden = false; tip.textContent = `${hourly ? d.lbl + ':00' : d.w + ' ' + d.lbl} · ${money(d.v)}`;
    let x = r.left - cr.left + r.width / 2; x = Math.max(60, Math.min(cr.width - 60, x));
    tip.style.left = x + 'px'; tip.style.top = (barTop - cr.top) + 'px';
  };
  const hide = () => { tip.hidden = true; $$('.bar', svg).forEach((b) => b.classList.remove('dim')); };
  svg.addEventListener('pointermove', (e) => { const t = e.target.closest('[data-i]'); if (t) show(+t.dataset.i); });
  svg.addEventListener('pointerdown', (e) => { const t = e.target.closest('[data-i]'); if (t) show(+t.dataset.i); });
  svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
}
function niceStep(x) { const p = 10 ** Math.floor(Math.log10(x || 1)); const n = x / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p; }
function shortMoney(v) { return v >= 1000 ? (v / 1000).toLocaleString('it-IT', { maximumFractionDigits: 1 }) + 'k' : Math.round(v).toLocaleString('it-IT'); }

/* ---------- STORICO ---------- */
const MV = { f: '', q: '', limit: 300 };
function renderMoves() {
  $$('#mFilter .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.f === MV.f)));
  const q = MV.q.toLowerCase();
  let list = [...S.moves.values()].filter((m) => (!MV.f || m.type === MV.f || (MV.f === 'adjust' && (m.type === 'count' || m.type === 'damage'))) && (!q || (m.t + ' ' + (m.n || '')).toLowerCase().includes(q)));
  list.sort((a, b) => b.at - a.at);
  const total = list.length; list = list.slice(0, MV.limit);
  const days = new Map();
  for (const m of list) { const k = dayKey(new Date(m.at)); if (!days.has(k)) days.set(k, []); days.get(k).push(m); }
  let html = '';
  for (const [k, items] of days) {
    const inc = items.filter((m) => (m.type === 'sale' || m.type === 'return') && !m.u).reduce((s, m) => s + -m.ch * m.pr, 0);
    const lbl = new Date(k + 'T12:00').toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
    html += `<div class="dayhead"><span>${esc(lbl)}</span>${inc ? `<span class="num">${money(inc)}</span>` : ''}</div><div class="list">${items.map(mvRow).join('')}</div>`;
  }
  const box = $('#mList');
  box.innerHTML = html ? html + (total > MV.limit ? `<button class="btn block" id="mMore" type="button" style="margin-top:12px">Mostra altri</button>` : '')
    : `<div class="empty">${ICON.box}<div>Nessun movimento</div></div>`;
  bindUndo(box);
  $('#mMore') && ($('#mMore').onclick = () => { MV.limit += 500; renderMoves(); });
}
$('#mFilter').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { MV.f = b.dataset.f; renderMoves(); } });
$('#mSearch').addEventListener('input', (e) => { MV.q = e.target.value.trim(); renderMoves(); });
$('#mvExport').addEventListener('click', () => {
  const rows = [...S.moves.values()].sort((a, b) => b.at - a.at).map((m) => [new Date(m.at).toLocaleString('it-IT'), TYPES[m.type] || m.type, m.t, m.ch, m.b, m.a,
    String(m.pr ?? '').replace('.', ','), m.type === 'sale' ? (-m.ch * m.pr).toFixed(2).replace('.', ',') : '', m.pay || '', m.n || '', m.u ? 'annullato' : '']);
  deliverFile(`movimenti-${dayKey()}.csv`, toCsv([['Data', 'Tipo', 'Articolo', 'Variazione', 'Prima', 'Dopo', 'Prezzo unitario', 'Importo', 'Pagamento', 'Note', 'Stato'], ...rows]), 'text/csv');
});

/* ---------- ETICHETTE ---------- */
function labelsDialog(preset) {
  const all = preset || [...S.products.values()].sort((a, b) => a.title.localeCompare(b.title, 'it')).flatMap((p) => p.variants.map((v) => ({ p, v })));
  if (!all.length) { toast('Non ci sono prodotti'); return; }
  const perPiece = $('#lPerPiece').checked;
  const qty = new Map(all.map(({ v }) => [v.id, preset ? (perPiece ? Math.max(1, v.qty) : 1) : 0]));
  const sh = sheet(`<div class="shead"><h2>Etichette</h2>${xBtn}</div>
    <div class="stack">
      <div class="two"><label class="field"><span>Formato</span><select id="ldFmt">${$('#lFmt').innerHTML}</select></label><label class="field"><span>Codice</span><select id="ldCode">${$('#lCode').innerHTML}</select></label></div>
      ${preset ? '' : `<div class="row wrap"><button class="btn sm" data-sel="all" type="button">Tutti ×1</button><button class="btn sm" data-sel="stock" type="button">Uno per pezzo</button><button class="btn sm" data-sel="low" type="button">Sotto scorta</button><button class="btn sm ghost" data-sel="none" type="button">Nessuno</button></div>`}
      <div class="list">${all.map(({ p, v }) => `<div class="li">${thumbHtml(p, v, 'sm')}<div class="grow"><div class="t">${esc(p.title)}</div><div class="s">${esc(vLabel(v) || v.barcode)}</div></div>
        <div class="stepper sm" data-lv="${esc(v.id)}"><button type="button" data-d="-1" aria-label="Meno">−</button><input type="number" inputmode="numeric" min="0" value="${qty.get(v.id)}" aria-label="Etichette"><button type="button" data-d="1" aria-label="Più">+</button></div></div>`).join('')}</div>
      <div class="sfoot"><button class="btn primary xl grow" id="ldGo" type="button">${ICON.tag}Crea PDF</button></div>
    </div>`);
  const el = sh.el;
  el.querySelector('#ldFmt').value = $('#lFmt').value; el.querySelector('#ldCode').value = $('#lCode').value;
  const total = () => { const n = [...qty.values()].reduce((s, x) => s + x, 0); el.querySelector('#ldGo').innerHTML = `${ICON.tag}Crea PDF · ${n} etichette`; el.querySelector('#ldGo').disabled = !n; };
  const sync = () => { $$('[data-lv]', el).forEach((st) => { st.querySelector('input').value = qty.get(st.dataset.lv); }); total(); };
  $$('[data-lv]', el).forEach((st) => {
    st.onclick = (e) => { if (e.target.dataset.d) { qty.set(st.dataset.lv, Math.max(0, qty.get(st.dataset.lv) + +e.target.dataset.d)); sync(); } };
    st.querySelector('input').onchange = (e) => { qty.set(st.dataset.lv, Math.max(0, toInt(e.target.value))); sync(); };
  });
  $$('[data-sel]', el).forEach((b) => {
    b.onclick = () => { const s = b.dataset.sel; for (const { v } of all) qty.set(v.id, s === 'all' ? 1 : s === 'stock' ? Math.max(0, v.qty) : s === 'low' ? (v.qty <= minOf(v) ? 1 : 0) : 0); sync(); };
  });
  total();
  el.querySelector('#ldGo').onclick = async () => {
    const entries = all.map(({ p, v }) => ({ p, v, n: qty.get(v.id) })).filter((e) => e.n > 0);
    const btn = el.querySelector('#ldGo'); btn.disabled = true; btn.textContent = 'Preparo il PDF…';
    try {
      const blob = await makeLabelsPdf(entries, { fmt: el.querySelector('#ldFmt').value, code: el.querySelector('#ldCode').value, price: $('#lPrice').checked, store: $('#lStore').checked });
      $('#lFmt').value = el.querySelector('#ldFmt').value; $('#lCode').value = el.querySelector('#ldCode').value; pref('lfmt', $('#lFmt').value); pref('lcode', $('#lCode').value);
      await deliverFile(`etichette-${dayKey()}.pdf`, blob, 'application/pdf');
    } catch (e) { toast(esc(e.message), 'bad'); }
    total(); btn.disabled = false;
  };
}
$('#labelsBtn').addEventListener('click', () => labelsDialog());
