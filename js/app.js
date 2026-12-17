'use strict';
/* CASSA: lettura, vendita / carico / reso, carrello, conteggio inventario. */

const MODES = { sale: 'Vendita', load: 'Carico', return: 'Reso', count: 'Conta inventario', info: 'Verifica' };
const UI = { view: 'cassa', mode: 'sale', instant: true, qty: 1, cart: [], count: new Map(), session: [], current: null };
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('mg_' + k); localStorage.setItem('mg_' + k, v); } catch { return null; } };

function stockPill(v) { return `<span class="pill ${lvl(v)}">${num(v.qty)}</span>`; }

/* ---------- modalità ---------- */
function renderModes() {
  $$('#modes button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === UI.mode)));
  const hero = $('#scanBtn'); hero.className = 'scanhero m-' + UI.mode;
  $('#modeChip').textContent = MODES[UI.mode];
  const inst = $('#instant');
  $('#instantRow').hidden = UI.mode === 'info' || UI.mode === 'count';
  inst.checked = UI.instant;
  $('#instantLbl').textContent = UI.mode === 'sale' ? (UI.instant ? 'Vendita immediata a ogni lettura' : 'Carrello: confermi tutto a fine vendita') : (UI.instant ? 'Applica subito a ogni lettura' : 'Scegli tu con i pulsanti dopo la lettura');
  $('#scanHint').textContent = UI.mode === 'count' ? 'Conta i pezzi uno a uno' : UI.mode === 'info' ? 'Solo consultazione' : 'Fotocamera · codici a barre e QR';
  renderCart(); renderCount();
}
$('#modes').addEventListener('click', (e) => {
  const b = e.target.closest('[data-m]'); if (!b) return;
  UI.mode = b.dataset.m; pref('mode', UI.mode); renderModes();
});
$('#instant').addEventListener('change', (e) => { UI.instant = e.target.checked; pref('instant', UI.instant ? '1' : '0'); renderModes(); });
const setQty = (v) => { UI.qty = Math.max(1, Math.trunc(Number(v)) || 1); $('#qtyIn').value = UI.qty; };
$('#qtyStep').addEventListener('click', (e) => { const d = e.target.dataset.d; if (d) setQty(UI.qty + Number(d)); });
$('#qtyIn').addEventListener('change', (e) => setQty(e.target.value));

/* ---------- ingresso codici ---------- */
$('#scanBtn').addEventListener('click', () => {
  Scanner.open({ title: MODES[UI.mode], continuous: true, onCode: (c) => handleCode(c, true) });
});
const codeIn = $('#codeIn');
codeIn.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); const v = codeIn.value; codeIn.value = ''; $('#suggest').innerHTML = ''; handleCode(v); }
});
codeIn.addEventListener('input', () => {
  const q = codeIn.value.trim();
  const box = $('#suggest');
  if (q.length < 2 || /^\d{6,}$/.test(q)) { box.innerHTML = ''; return; }
  const r = searchVariants(q, 8);
  box.innerHTML = r.map(({ p, v }, i) => `<button class="li" data-i="${i}" type="button">${thumbHtml(p, v, 'sm')}<div class="grow"><div class="t">${esc(p.title)}</div><div class="s">${esc(vLabel(v) || v.barcode)}</div></div>${stockPill(v)}</button>`).join('');
  $$('[data-i]', box).forEach((b) => { b.onclick = () => { const x = r[+b.dataset.i]; codeIn.value = ''; box.innerHTML = ''; onVariant(x.p, x.v, false); }; });
});

/* Lettura: restituisce un risultato da mostrare nella fotocamera */
async function handleCode(raw, fromCam = false) {
  const code = String(raw || '').trim(); if (!code) return null;
  let hit = findCode(code);
  if (!hit && !/^\d+$/.test(code)) {
    const r = searchVariants(code, 40);
    if (r.length === 1) hit = r[0];
    else if (r.length > 1) {
      if (fromCam) Scanner.close();
      pickVariant(r, (x) => onVariant(x.p, x.v, false));
      return { close: true };
    }
  }
  if (!hit) {
    feedback('err');
    UI.current = null;
    $('#current').innerHTML = `<div class="card cur flash bad"><span class="flag bad">${ICON.warn}Codice sconosciuto</span><div class="mono">${esc(code)}</div>
      <div class="two"><button class="btn primary" id="mkNew" type="button">${ICON.plus}Nuovo prodotto</button><button class="btn" id="mkAttach" type="button">Associa a esistente</button></div></div>`;
    $('#mkNew').onclick = () => editProduct(null, { barcode: code });
    $('#mkAttach').onclick = () => attachCode(code);
    return { ok: false, html: `<div class="grow"><b>Codice sconosciuto</b><small class="mono">${esc(code)}</small><br><small>Chiudi per crearlo o associarlo</small></div>` };
  }
  return onVariant(hit.p, hit.v, fromCam);
}

function camResult(p, v, msg, ok = true) {
  return { ok, html: `${thumbHtml(p, v, 'sm')}<div class="grow"><b>${esc(p.title)}</b><small>${esc(vLabel(v) ? vLabel(v) + ' · ' : '')}${msg}</small></div><div class="q">${num(v.qty)}<small>giacenza</small></div>` };
}

function onVariant(p, v, fromCam) {
  if (UI.mode === 'info') { feedback('ok'); showCurrent(p.id, v.id); return camResult(p, v, 'Verifica'); }
  if (UI.mode === 'count') {
    const c = (UI.count.get(v.id)?.n || 0) + UI.qty;
    UI.count.set(v.id, { pid: p.id, n: c }); setQty(1);
    feedback('ok'); renderCount(); showCurrent(p.id, v.id, `Contati ${c} · in archivio ${v.qty}`, 'info');
    return { ok: true, html: `${thumbHtml(p, v, 'sm')}<div class="grow"><b>${esc(p.title)}</b><small>${esc(vLabel(v))} · in archivio ${num(v.qty)}</small></div><div class="q">${num(c)}<small>contati</small></div>` };
  }
  if (UI.mode === 'sale' && !UI.instant) {
    addCart(p, v, UI.qty); feedback('ok');
    showCurrent(p.id, v.id, `Nel carrello ×${UI.cart.find((l) => l.vid === v.id)?.q || UI.qty}`, 'info'); setQty(1);
    return camResult(p, v, 'Aggiunto al carrello');
  }
  if (!UI.instant) { feedback('ok'); showCurrent(p.id, v.id, 'Scegli l\'operazione', 'info'); if (fromCam) return { close: true }; return null; }
  return doOp(p.id, v.id, UI.mode, UI.qty);
}

function doOp(pid, vid, type, qty, opts) {
  try {
    const r = stockOp(pid, vid, type, qty, opts);
    if (!r) { showCurrent(pid, vid, 'Nessuna variazione', 'info'); return null; }
    feedback(type === 'sale' || type === 'damage' ? 'ok' : 'add');
    const msg = type === 'adjust' ? `Giacenza corretta a ${r.v.qty}` : `${TYPES[type]} ${Math.abs(r.m.ch)} pz · ora ${r.v.qty}`;
    showCurrent(pid, vid, msg, 'ok', true);
    UI.session.unshift(r.m.id); renderSession();
    if (type === 'sale' && r.v.qty <= minOf(r.v)) toast(`${r.v.qty <= 0 ? 'Esaurito' : 'Scorta bassa'}: ${esc(fullName(r.p, r.v))} (${r.v.qty})`, '');
    setQty(1);
    return camResult(r.p, r.v, `${TYPES[type]} ${Math.abs(r.m.ch)} pz`);
  } catch (e) {
    feedback('err');
    showCurrent(pid, vid, esc(e.message), 'bad');
    const p = S.products.get(pid), v = p?.variants.find((x) => x.id === vid);
    return p && v ? camResult(p, v, esc(e.message), false) : { ok: false, html: esc(e.message) };
  }
}

/* ---------- prodotto corrente ---------- */
function showCurrent(pid, vid, msg, tone, flash) {
  const p = S.products.get(pid); const v = p?.variants.find((x) => x.id === vid);
  if (!p || !v) { $('#current').innerHTML = ''; UI.current = null; return; }
  UI.current = { pid, vid };
  const lv = lvl(v);
  const sibs = p.variants.length > 1 ? `<div class="sibs">${p.variants.map((x) => `<button class="sib" type="button" data-vid="${esc(x.id)}" aria-current="${x.id === vid}">${esc(vLabel(x) || 'Variante')}${stockPill(x)}</button>`).join('')}</div>` : '';
  $('#current').innerHTML = `<div class="card cur ${flash ? 'flash' : ''} ${tone === 'bad' ? 'bad' : ''}">
    ${msg ? `<span class="flag ${tone || 'info'}">${tone === 'ok' ? ICON.check : tone === 'bad' ? ICON.warn : ICON.info}${msg}</span>` : ''}
    <div class="curtop">${thumbHtml(p, v, 'lg')}
      <div class="grow"><div class="curname">${esc(p.title)}</div>${vLabel(v) ? `<span class="vtag">${esc(vLabel(v))}</span>` : ''}
        <div class="small" style="margin-top:6px"><b>${money(v.price)}</b> <span class="muted mono tiny">${esc(v.barcode)}</span></div>${v.loc ? `<div class="tiny muted">Posizione ${esc(v.loc)}</div>` : ''}</div>
      <div class="bigstock ${lv}"><b>${num(v.qty)}</b><small>${lv === 'out' ? 'esaurito' : 'in magazzino'}</small></div></div>
    ${sibs}
    <div class="two"><button class="btn sale xl" data-op="sale" type="button">− Vendi</button><button class="btn load xl" data-op="load" type="button">+ Aggiungi</button></div>
    <div class="row wrap"><button class="btn sm" data-op="cart" type="button">Al carrello</button><button class="btn sm" data-op="return" type="button">Reso</button><button class="btn sm" data-op="damage" type="button">Scarto</button><button class="btn sm" data-op="adjust" type="button">Rettifica</button><button class="btn sm ghost" data-op="open" type="button">Scheda ›</button></div>
  </div>`;
  $$('#current [data-vid]').forEach((b) => { b.onclick = () => showCurrent(pid, b.dataset.vid); });
  $$('#current [data-op]').forEach((b) => {
    b.onclick = () => {
      const op = b.dataset.op;
      const cp = S.products.get(pid), cv = cp?.variants.find((x) => x.id === vid); if (!cv) return;
      if (op === 'open') return productSheet(pid);
      if (op === 'cart') { addCart(cp, cv, UI.qty); setQty(1); feedback('ok'); return; }
      if (op === 'adjust') return adjustSheet(pid, vid);
      doOp(pid, vid, op, UI.qty);
    };
  });
}

/* ---------- carrello ---------- */
function addCart(p, v, q) {
  const l = UI.cart.find((x) => x.vid === v.id);
  if (l) l.q += q; else UI.cart.unshift({ pid: p.id, vid: v.id, q, price: v.price });
  if (UI.mode !== 'sale' || UI.instant) { UI.mode = 'sale'; UI.instant = false; renderModes(); } else renderCart();
  saveUiState();
}
function cartLines() {
  return UI.cart.map((l) => { const p = S.products.get(l.pid); const v = p?.variants.find((x) => x.id === l.vid); return p && v ? { ...l, p, v } : null; }).filter(Boolean);
}
function renderCart() {
  const box = $('#cart');
  const lines = cartLines();
  if (!lines.length && !(UI.mode === 'sale' && !UI.instant)) { box.innerHTML = ''; return; }
  const sub = lines.reduce((s, l) => s + l.q * l.price, 0);
  const disc = Math.min(sub, Math.max(0, UI.discPct ? sub * UI.disc / 100 : UI.disc || 0));
  const tot = sub - disc;
  box.innerHTML = `<div class="card stack"><div class="row"><h3 class="grow">Carrello</h3>${lines.length ? '<button class="btn sm ghost" id="cClear" type="button">Svuota</button>' : ''}</div>
    ${lines.length ? `<div>${lines.map((l, i) => `<div class="vrow">${thumbHtml(l.p, l.v, 'sm')}<div class="grow"><div class="name">${esc(l.p.title)}</div><div class="sub">${esc(vLabel(l.v) ? vLabel(l.v) + ' · ' : '')}<button class="btn sm ghost" style="min-height:24px;padding:0 4px;font-size:12px" data-price="${i}" type="button">${money(l.price)} ✎</button> · disp. ${l.v.qty}</div></div>
      <div class="stepper sm" data-i="${i}"><button type="button" data-d="-1" aria-label="Meno">−</button><input type="number" inputmode="numeric" value="${l.q}" aria-label="Quantità"><button type="button" data-d="1" aria-label="Più">+</button></div></div>`).join('')}</div>
      <div class="row"><span class="muted grow small">Subtotale · ${lines.reduce((s, l) => s + l.q, 0)} pezzi</span><span class="num">${money(sub)}</span></div>
      <div class="row"><span class="muted grow small">Sconto</span><input class="in num" id="cDisc" inputmode="decimal" style="width:90px;height:38px;text-align:right" value="${UI.disc || ''}" placeholder="0"><select class="in" id="cDiscT" style="width:70px;height:38px"><option value="eur" ${!UI.discPct ? 'selected' : ''}>${CUR === 'EUR' ? '€' : CUR}</option><option value="pct" ${UI.discPct ? 'selected' : ''}>%</option></select></div>
      <div class="row"><b class="grow">Totale</b><b class="num" style="font-size:28px;letter-spacing:-.02em">${money(tot)}</b></div>
      <div class="row"><select class="in" id="cPay" style="flex:1"><option>Contanti</option><option>Carta</option><option>Bonifico</option><option>Satispay</option><option>Altro</option></select>
        <button class="btn sale" id="cOk" type="button" style="flex:1.5">Conferma vendita</button></div>`
      : '<div class="muted small">Scansiona i prodotti venduti: si aggiungono qui. Poi conferma la vendita.</div>'}</div>`;
  $$('.stepper', box).forEach((st) => {
    const i = +st.dataset.i;
    const set = (val) => { const l = UI.cart.find((x) => x.vid === lines[i].vid); l.q = Math.max(0, Math.trunc(val) || 0); UI.cart = UI.cart.filter((x) => x.q > 0); renderCart(); saveUiState(); };
    st.onclick = (e) => { if (e.target.dataset.d) set(lines[i].q + Number(e.target.dataset.d)); };
    st.querySelector('input').onchange = (e) => { const v = e.target.value; setTimeout(() => set(v), 0); };
  });
  $$('[data-price]', box).forEach((b) => {
    b.onclick = () => {
      const l = UI.cart.find((x) => x.vid === lines[+b.dataset.price].vid);
      const sh = sheet(`<div class="shead"><h2>Prezzo di vendita</h2>${xBtn}</div><div class="stack"><label class="field"><span>Prezzo unitario</span><input id="pv" inputmode="decimal" value="${String(l.price).replace('.', ',')}"></label><button class="btn primary xl" id="pvOk" type="button">Applica</button></div>`);
      const i = sh.el.querySelector('#pv'); setTimeout(() => i.select(), 80);
      sh.el.querySelector('#pvOk').onclick = () => { l.price = Math.max(0, toNum(i.value)); sh.close(); renderCart(); saveUiState(); };
    };
  });
  const dIn = $('#cDisc');
  if (dIn) {
    dIn.onchange = () => { UI.disc = Math.max(0, toNum(dIn.value)); setTimeout(renderCart, 0); };
    $('#cDiscT').onchange = (e) => { UI.discPct = e.target.value === 'pct'; setTimeout(renderCart, 0); };
    $('#cPay').value = UI.pay || 'Contanti';
    $('#cPay').onchange = (e) => { UI.pay = e.target.value; };
  }
  $('#cClear') && ($('#cClear').onclick = () => { UI.cart = []; UI.disc = 0; renderCart(); saveUiState(); });
  $('#cOk') && ($('#cOk').onclick = () => checkout(lines, sub, disc));
}
function checkout(lines, sub, disc) {
  for (const l of lines) {
    if (l.v.qty - l.q < 0 && !S.cfg.neg) { feedback('err'); toast(esc(`Giacenza insufficiente: “${fullName(l.p, l.v)}” ne ha ${l.v.qty}`), 'bad'); return; }
  }
  const sale = uid(), pay = $('#cPay').value;
  const k = sub > 0 ? (sub - disc) / sub : 1; // lo sconto si distribuisce sulle righe
  for (const l of lines) {
    const r = stockOp(l.pid, l.vid, 'sale', l.q, { price: Math.round(l.price * k * 100) / 100, pay, sale, note: pay + (disc ? ` · sconto ${money(disc)}` : '') });
    if (r) UI.session.unshift(r.m.id);
  }
  feedback('add');
  toast(`Vendita registrata · <b>${money(sub - disc)}</b>`, 'ok');
  UI.cart = []; UI.disc = 0; $('#current').innerHTML = ''; UI.current = null;
  renderCart(); renderSession(); saveUiState();
}

/* ---------- conteggio inventario ---------- */
function renderCount() {
  const box = $('#countBox');
  if (UI.mode !== 'count' && !UI.count.size) { box.innerHTML = ''; return; }
  const rows = [...UI.count.entries()].map(([vid, c]) => { const p = S.products.get(c.pid); const v = p?.variants.find((x) => x.id === vid); return p && v ? { p, v, n: c.n } : null; }).filter(Boolean);
  const diffs = rows.filter((r) => r.n !== r.v.qty).length;
  box.innerHTML = `<div class="card stack"><div class="row"><h3 class="grow">Conteggio inventario</h3>${rows.length ? `<span class="tag count">${rows.length} articoli</span>` : ''}</div>
    ${rows.length ? `<div>${rows.map((r, i) => `<div class="vrow">${thumbHtml(r.p, r.v, 'sm')}<div class="grow"><div class="name">${esc(r.p.title)}</div><div class="sub">${esc(vLabel(r.v))} · archivio ${r.v.qty}${r.n !== r.v.qty ? ` · <b style="color:var(--warn)">diff. ${r.n - r.v.qty > 0 ? '+' : ''}${r.n - r.v.qty}</b>` : ' · ok'}</div></div>
      <div class="stepper sm" data-c="${i}"><button type="button" data-d="-1" aria-label="Meno">−</button><input type="number" inputmode="numeric" value="${r.n}" aria-label="Contati"><button type="button" data-d="1" aria-label="Più">+</button></div></div>`).join('')}</div>
      <p class="tiny muted">Vengono corretti solo gli articoli contati. ${diffs ? `${diffs} con differenze.` : 'Nessuna differenza.'}</p>
      <div class="two"><button class="btn" id="cntClear" type="button">Azzera</button><button class="btn primary" id="cntApply" type="button" ${diffs ? '' : 'disabled'}>Applica rettifiche</button></div>`
      : '<div class="muted small">Scansiona ogni pezzo sullo scaffale: qui vedi quanti ne hai contati e la differenza con l\'archivio. Alla fine applichi le rettifiche.</div>'}</div>`;
  $$('[data-c]', box).forEach((st) => {
    const r = rows[+st.dataset.c];
    const set = (val) => { const n = Math.max(0, Math.trunc(val) || 0); UI.count.set(r.v.id, { pid: r.p.id, n }); renderCount(); saveUiState(); };
    st.onclick = (e) => { if (e.target.dataset.d) set(r.n + Number(e.target.dataset.d)); };
    st.querySelector('input').onchange = (e) => { const v = e.target.value; setTimeout(() => set(v), 0); };
  });
  $('#cntClear') && ($('#cntClear').onclick = () => confirmSheet('Azzerare il conteggio?', 'Azzera', () => { UI.count.clear(); renderCount(); saveUiState(); }));
  $('#cntApply') && ($('#cntApply').onclick = () => {
    let n = 0;
    for (const r of rows) if (r.n !== r.v.qty) { try { const x = stockOp(r.p.id, r.v.id, 'count', r.n, { note: 'Conteggio inventario' }); if (x) { n++; UI.session.unshift(x.m.id); } } catch (e) { toast(esc(e.message), 'bad'); } }
    UI.count.clear(); feedback('add'); toast(`${n} giacenze corrette`, 'ok'); renderCount(); renderSession(); saveUiState();
  });
}

/* ---------- operazioni della sessione ---------- */
function mvRow(m) {
  const pend = S.pend.moves.has(m.id);
  return `<div class="mv ${m.u ? 'undone' : ''}"><span class="tag ${m.type}">${TYPES[m.type] || esc(m.type)}</span>
    <div class="grow"><div class="t">${esc(m.t)}</div><div class="tiny muted">${timeOf(m.at)} · ${m.b} → ${m.a}${m.type === 'sale' ? ' · ' + money(m.pr * -m.ch) : ''}${m.n ? ' · ' + esc(m.n) : ''}</div></div>
    ${pend ? '<span class="unsaved" title="Da salvare"></span>' : ''}
    <span class="ch ${m.ch < 0 ? 'neg' : 'pos'}">${m.ch > 0 ? '+' : ''}${m.ch}</span>
    ${!m.u && m.type !== 'undo' && m.type !== 'import' ? `<button class="iconbtn" data-undo="${esc(m.id)}" type="button" aria-label="Annulla operazione" style="width:36px;height:36px">${ICON.undo}</button>` : ''}</div>`;
}
function bindUndo(root, after) {
  $$('[data-undo]', root).forEach((b) => {
    b.onclick = () => {
      try { const r = undoMove(b.dataset.undo); feedback('add'); toast('Operazione annullata', 'ok'); if (UI.current?.vid === r.v.id) showCurrent(r.p.id, r.v.id, 'Operazione annullata', 'info'); render(); after?.(); }
      catch (e) { feedback('err'); toast(esc(e.message), 'bad'); }
    };
  });
}
function renderSession() {
  const b = $('#session');
  const list = UI.session.map((id) => S.moves.get(id)).filter(Boolean).slice(0, 25);
  if (!list.length) { b.innerHTML = ''; return; }
  b.innerHTML = `<div class="section-title">Questa sessione</div><div class="list" style="margin-top:8px">${list.map(mvRow).join('')}</div>`;
  bindUndo(b);
}

/* ---------- fogli rapidi ---------- */
function adjustSheet(pid, vid) {
  const p = S.products.get(pid), v = p.variants.find((x) => x.id === vid);
  const sh = sheet(`<div class="shead"><h2>Rettifica giacenza</h2>${xBtn}</div><div class="stack">
    <div class="row">${thumbHtml(p, v, 'sm')}<div class="grow"><b>${esc(p.title)}</b><div class="muted small">${esc(vLabel(v))} · ora ${v.qty}</div></div></div>
    <label class="field"><span>Quantità reale</span><input id="adjV" type="number" inputmode="numeric" value="${v.qty}"></label>
    <label class="field"><span>Motivo (facoltativo)</span><input id="adjN" placeholder="Es. conteggio, rottura, regalo…"></label>
    <button class="btn primary xl" id="adjOk" type="button">Applica rettifica</button></div>`);
  const i = sh.el.querySelector('#adjV'); setTimeout(() => i.select(), 80);
  sh.el.querySelector('#adjOk').onclick = () => { sh.close(); doOp(pid, vid, 'adjust', toInt(i.value), { note: sh.el.querySelector('#adjN').value.trim() || 'Rettifica' }); render(); };
}
function pickVariant(list, onPick, title = 'Quale articolo?') {
  const sh = sheet(`<div class="shead"><h2>${esc(title)}</h2>${xBtn}</div><div class="list">${list.slice(0, 60).map(({ p, v }, i) => `<button class="li" data-i="${i}" type="button">${thumbHtml(p, v, 'sm')}<div class="grow"><div class="t">${esc(p.title)}</div><div class="s">${esc(vLabel(v) || v.barcode)}</div></div>${stockPill(v)}</button>`).join('')}</div>`);
  $$('[data-i]', sh.el).forEach((b) => { b.onclick = () => { sh.close(); onPick(list[+b.dataset.i]); }; });
}
function attachCode(code) {
  const sh = sheet(`<div class="shead"><h2>Associa il codice</h2>${xBtn}</div><div class="stack"><p class="muted small">Il codice <b class="mono">${esc(code)}</b> verrà assegnato all'articolo che scegli (sostituisce il suo codice attuale).</p>
    <div class="searchbox"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input id="atQ" placeholder="Cerca prodotto" autocomplete="off"></div><div class="list" id="atL"></div></div>`);
  const q = sh.el.querySelector('#atQ'), L = sh.el.querySelector('#atL');
  const draw = () => {
    const r = q.value.trim() ? searchVariants(q.value, 40) : [...S.products.values()].slice(0, 40).flatMap((p) => p.variants.map((v) => ({ p, v })));
    L.innerHTML = r.map(({ p, v }, i) => `<button class="li" data-i="${i}" type="button">${thumbHtml(p, v, 'sm')}<div class="grow"><div class="t">${esc(p.title)}</div><div class="s">${esc(vLabel(v))} ${esc(v.barcode)}</div></div></button>`).join('') || '<div class="empty">Nessun prodotto</div>';
    $$('[data-i]', L).forEach((b) => {
      b.onclick = () => {
        const { p, v } = r[+b.dataset.i];
        const np = { ...p, variants: p.variants.map((x) => (x.id === v.id ? { ...x, barcode: code } : x)) };
        setProduct(np, `Codice ${code} assegnato a ${fullName(p, v)}`);
        sh.close(); feedback('add'); toast('Codice associato', 'ok'); showCurrent(p.id, v.id, 'Codice associato', 'ok');
      };
    });
  };
  q.oninput = draw; draw();
}

function saveUiState() {
  try { localStorage.setItem('mg_ui', JSON.stringify({ cart: UI.cart, count: [...UI.count], session: UI.session.slice(0, 40), disc: UI.disc, discPct: UI.discPct })); } catch { /* */ }
}
function loadUiState() {
  try {
    const d = JSON.parse(localStorage.getItem('mg_ui') || '{}');
    UI.cart = Array.isArray(d.cart) ? d.cart : []; UI.count = new Map(Array.isArray(d.count) ? d.count : []);
    UI.session = Array.isArray(d.session) ? d.session : []; UI.disc = d.disc || 0; UI.discPct = !!d.discPct;
  } catch { /* */ }
}
