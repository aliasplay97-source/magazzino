'use strict';
/*
 * Negozio online: pubblica i prodotti "in vendita" nel file catalogo.json del sito (GitHub Pages).
 * I clienti vedono solo nome, foto, prezzo e varianti disponibili: mai quantità, costi, codici o note.
 * Il telefono del proprietario scrive nel repository con un token GitHub che resta solo su questo telefono.
 */
const Pub = {
  busy: false, timer: 0, again: false, last: '', err: '',
  cfg() { return S.cfg.gh || {}; },
  ready() { return !!(this.cfg().token && this.cfg().repo); },
  defaultRepo() {
    const m = location.hostname.match(/^([^.]+)\.github\.io$/);
    const seg = location.pathname.split('/').filter(Boolean)[0];
    return m && seg && !seg.includes('.') ? `${m[1]}/${seg}` : '';
  },
};

const pubImgPath = (key) => `catalogo/img/${String(key).replace(/[^\w-]/g, '')}.jpg`;
const pubImg = (key) => (!key ? '' : /^https:\/\//.test(key) ? key : S.imgUrls.has(key) || String(key).startsWith('img_') ? pubImgPath(key) : '');

function buildCatalog() {
  const sign = SHOP_SIGN();
  const items = [];
  for (const p of [...S.products.values()].sort((a, b) => a.title.localeCompare(b.title, 'it'))) {
    if (!p.pub) continue;
    const vars = p.variants.filter((v) => v.qty > 0);
    if (!vars.length) continue; // esaurito: non si vede
    items.push({
      id: p.id, t: p.title, c: p.cat, z: zoneOf(p), img: pubImg(p.img), o: p.options.slice(0, vars[0].opts.length),
      v: vars.map((v) => ({ id: v.id, o: v.opts, p: Math.round(v.price * 100) / 100, img: pubImg(v.img) })),
    });
  }
  // negozio chiuso: il catalogo pubblicato non contiene prodotti
  if (S.cfg.shop?.open === false) items.length = 0;
  return { app: 'negozio', v: 1, cur: S.cfg.cur || 'EUR', open: S.cfg.shop?.open !== false, shop: { name: sign.name, city: sign.city, tagline: sign.tagline, by: sign.by, wa: sign.wa.replace(/\D/g, ''), ...(S.cfg.ok?.pub ? { ok: S.cfg.ok.pub } : {}) }, items };
}
async function sha256hex(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc8(s)))].map((b) => b.toString(16).padStart(2, '0')).join(''); }

async function ghApi(path, { method = 'GET', body } = {}) {
  const { token } = Pub.cfg();
  let r;
  try {
    r = await fetch('https://api.github.com' + path, {
      method, cache: 'no-store',
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch { throw Object.assign(new Error('Nessuna connessione: riprovo appena torna internet'), { offline: true }); }
  if (r.ok) return r.status === 204 ? null : r.json();
  const e = await r.json().catch(() => ({}));
  const msg = r.status === 401 ? 'Token non valido o scaduto: creane uno nuovo'
    : r.status === 403 || r.status === 404 ? 'Il token non può scrivere nel repository: controlla i permessi (Contents: lettura e scrittura)'
      : `GitHub ha risposto ${r.status}${e.message ? ': ' + e.message : ''}`;
  throw Object.assign(new Error(msg), { status: r.status });
}

// una sola modifica (commit) con catalogo.json e le foto nuove; toglie le foto non più usate
async function publishNow({ force = false } = {}) {
  if (!Pub.ready()) throw new Error('Collega prima il negozio online');
  if (Pub.busy) { Pub.again = true; return 'busy'; }
  Pub.busy = true; Pub.err = ''; renderPubState();
  try {
    const cat = buildCatalog();
    const hash = await sha256hex(JSON.stringify(cat));
    if (!force && hash === S.cfg.pubHash) return 'same';
    const { repo, branch = 'main' } = Pub.cfg();
    for (let attempt = 0; ; attempt++) {
      const ref = await ghApi(`/repos/${repo}/git/ref/heads/${branch}`);
      const base = await ghApi(`/repos/${repo}/git/commits/${ref.object.sha}`);
      const tree = await ghApi(`/repos/${repo}/git/trees/${base.tree.sha}?recursive=1`);
      const have = new Set(tree.tree.filter((t) => t.type === 'blob').map((t) => t.path));
      const want = new Set();
      for (const it of cat.items) for (const u of [it.img, ...it.v.map((v) => v.img)]) if (u && u.startsWith('catalogo/img/')) want.add(u);
      const entries = [];
      for (const path of want) {
        if (have.has(path)) continue;
        const key = path.slice('catalogo/img/'.length, -4);
        const blob = await idbGet('images', key).catch(() => null);
        if (!blob) continue;
        const small = await resizeImage(blob, 640, 0.8);
        const b64 = toB64(new Uint8Array(await small.arrayBuffer()));
        const bl = await ghApi(`/repos/${repo}/git/blobs`, { method: 'POST', body: { content: b64, encoding: 'base64' } });
        entries.push({ path, mode: '100644', type: 'blob', sha: bl.sha });
      }
      // foto che non servono più
      for (const path of have) if (path.startsWith('catalogo/img/') && !want.has(path)) entries.push({ path, mode: '100644', type: 'blob', sha: null });
      // foto che non si sono potute caricare: niente immagine
      const okImg = (u) => !u || !u.startsWith('catalogo/img/') || have.has(u) || entries.some((e) => e.path === u && e.sha);
      for (const it of cat.items) { if (!okImg(it.img)) it.img = ''; it.v.forEach((v) => { if (!okImg(v.img)) v.img = ''; }); }
      cat.at = new Date().toISOString();
      entries.push({ path: 'catalogo.json', mode: '100644', type: 'blob', content: JSON.stringify(cat) });
      const nt = await ghApi(`/repos/${repo}/git/trees`, { method: 'POST', body: { base_tree: base.tree.sha, tree: entries } });
      const nc = await ghApi(`/repos/${repo}/git/commits`, { method: 'POST', body: { message: cat.open ? `Negozio online: ${cat.items.length} prodotti` : 'Negozio online: chiuso', tree: nt.sha, parents: [ref.object.sha] } });
      try { await ghApi(`/repos/${repo}/git/refs/heads/${branch}`, { method: 'PATCH', body: { sha: nc.sha } }); break; }
      catch (e) { if (e.status === 422 && attempt < 2) continue; throw e; } // qualcuno ha scritto nel frattempo: riprova
    }
    await saveCfg({ pubHash: hash, pubAt: Date.now() });
    return 'done';
  } catch (e) { Pub.err = e.message; throw e; }
  finally {
    Pub.busy = false; renderPubState();
    if (Pub.again) { Pub.again = false; schedulePublish(2000); }
  }
}

// dopo ogni salvataggio: aggiorna il negozio se qualcosa di visibile è cambiato
function schedulePublish(ms = 15000) {
  if (!Pub.ready()) return;
  clearTimeout(Pub.timer);
  Pub.timer = setTimeout(async () => {
    try { const r = await publishNow(); if (r === 'done') toast('Negozio online aggiornato', 'ok'); }
    catch (e) { if (!e.offline) toast('Negozio online non aggiornato: ' + esc(e.message), 'bad', { label: 'Riprova', run: () => schedulePublish(0) }); }
  }, ms);
}
addEventListener('store:saved', () => schedulePublish());
addEventListener('online', () => { if (Pub.err) schedulePublish(1000); });

function renderPubState() {
  const el = $('#pubState'); if (!el) return;
  const n = [...S.products.values()].filter((p) => p.pub).length;
  const vis = buildCatalog().items.length;
  const repo = Pub.cfg().repo;
  el.innerHTML = !Pub.ready()
    ? '<span style="color:var(--warn)">Non collegato.</span> Collega il negozio per pubblicare i prodotti.'
    : Pub.busy ? 'Pubblicazione in corso…'
      : Pub.err ? `<span style="color:var(--sale)">${esc(Pub.err)}</span>`
        : `${S.cfg.pubAt ? `Aggiornato ${new Date(S.cfg.pubAt).toLocaleString('it-IT', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Mai pubblicato'} · ${esc(repo)}`;
  const open = S.cfg.shop?.open !== false;
  $('#pubOpenSw').checked = open; $('#pubOpenSw').disabled = Pub.busy;
  $('#pubOpenLbl').textContent = open ? 'Negozio aperto' : 'Negozio chiuso';
  $('#pubOpenSub').textContent = open ? 'I clienti con il link possono entrare' : 'Chi apre il link trova la porta chiusa';
  $('#pubLink').textContent = shopUrl().replace(/^https?:\/\//, '');
  if (!open) { const k = [...S.products.values()].filter((p) => p.pub && p.variants.some((v) => v.qty > 0)).length; $('#pubCount').innerHTML = `Chiuso ai clienti · <b>${k}</b> ${k === 1 ? 'prodotto pronto' : 'prodotti pronti'} per quando riapri`; return; }
  $('#pubCount').innerHTML = `<b>${vis}</b> ${vis === 1 ? 'prodotto visibile' : 'prodotti visibili'} ai clienti${n > vis ? ` · ${n - vis} in vendita ma ${n - vis === 1 ? 'esaurito' : 'esauriti'}` : ''}`;
  $('#pubNow').hidden = !Pub.ready(); $('#pubSetup').textContent = Pub.ready() ? 'Impostazioni' : 'Collega il negozio';
}

function shopSetupSheet() {
  const g0 = Pub.cfg(), sign = SHOP_SIGN();
  const sh = sheet(`<div class="shead"><h2>Negozio online</h2>${xBtn}</div><div class="stack">
    <div class="section-title">Insegna</div>
    <div class="two"><label class="field"><span>Nome</span><input id="ssName" value="${esc(sign.name)}"></label><label class="field"><span>Città</span><input id="ssCity" value="${esc(sign.city)}"></label></div>
    <label class="field"><span>Sottotitolo</span><input id="ssTag" value="${esc(sign.tagline)}"></label>
    <label class="field"><span>Firma</span><input id="ssBy" value="${esc(sign.by)}" placeholder="Facoltativa"></label>
    <label class="field"><span>WhatsApp per gli ordini</span><input id="ssWa" value="${esc(sign.wa)}" inputmode="tel" placeholder="Es. +39 333 1234567"></label>
    <p class="tiny muted">Alla cassa del negozio online il cliente ti manda l'ordine su WhatsApp a questo numero. Tu lo accetti e gli rimandi il link di pagamento Shopify.</p>
    <div class="section-title">Collegamento</div>
    <label class="field"><span>Repository GitHub</span><input id="ssRepo" class="mono" value="${esc(g0.repo || Pub.defaultRepo())}" placeholder="utente/repository" autocapitalize="off" spellcheck="false"></label>
    ${pwField('ssTok', g0.token ? 'Token (già salvato: lascia vuoto per tenerlo)' : 'Token GitHub', 'off')}
    <a class="btn" id="ssGh" target="_blank" rel="noopener">Apri GitHub e crea il token</a>
    <details class="vcard"><summary>${ICON.chev}<b class="grow">Come creo il token, passo passo</b></summary><div class="vbody"><ol class="small" style="padding-left:18px;margin:0;line-height:1.65">
      <li>Apri <b>github.com</b> ed entra nel tuo account.</li>
      <li>Foto profilo → <b>Settings</b> → in fondo <b>Developer settings</b> → <b>Personal access tokens</b> → <b>Fine-grained tokens</b> → <b>Generate new token</b>.</li>
      <li>Nome: <i>negozio</i>. Scadenza: <i>1 anno</i>.</li>
      <li><b>Repository access</b>: <i>Only select repositories</i> → scegli <b>${esc((g0.repo || Pub.defaultRepo() || 'il tuo repository').split('/').pop())}</b>.</li>
      <li><b>Permissions</b> → <b>Contents</b>: <i>Read and write</i>.</li>
      <li><b>Generate token</b>, copialo e incollalo qui sopra.</li></ol>
      <p class="tiny muted" style="margin-top:8px">Il token resta solo su questo telefono e non finisce nei backup. Può scrivere soltanto in quel repository.</p></div></details>
    <button class="btn primary xl" id="ssOk" type="button">Salva e pubblica</button>
    ${g0.token ? '<button class="btn danger" id="ssOff" type="button">Scollega</button>' : ''}</div>`);
  const g = (id) => sh.el.querySelector('#' + id);
  bindShow(sh.el);
  const ghUrl = () => { const owner = (g('ssRepo').value.trim() || Pub.defaultRepo()).split('/')[0]; return 'https://github.com/settings/personal-access-tokens/new?' + new URLSearchParams({ name: 'Negozio online', description: 'Aggiorna il negozio online dal gestionale', ...(owner ? { target_name: owner } : {}), expires_in: '366', contents: 'write' }); };
  g('ssGh').href = ghUrl(); g('ssRepo').addEventListener('input', () => { g('ssGh').href = ghUrl(); });
  g('ssOk').onclick = async () => {
    const repo = g('ssRepo').value.trim().replace(/^https:\/\/github\.com\//, '').replace(/\/+$/, '');
    const token = g('ssTok').value.trim() || g0.token || '';
    await saveCfg({ shop: { name: g('ssName').value.trim() || 'ELDRA', city: g('ssCity').value.trim(), tagline: g('ssTag').value.trim(), by: g('ssBy').value.trim(), wa: g('ssWa').value.trim() } });
    if (!repo && !token) { sh.close(); toast('Impostazioni salvate', 'ok'); renderAltro(); return; }
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) { toast('Scrivi il repository come utente/nome', 'bad'); return; }
    if (!token) { toast('Incolla il token GitHub', 'bad'); return; }
    const b = g('ssOk'); b.disabled = true; b.textContent = 'Verifico il collegamento…';
    const prev = S.cfg.gh;
    await saveCfg({ gh: { repo, token, branch: 'main' } });
    try {
      const info = await ghApi(`/repos/${repo}`);
      if (info.default_branch) await saveCfg({ gh: { repo, token, branch: info.default_branch } });
      b.textContent = 'Pubblico…';
      await publishNow({ force: true });
      sh.close(); feedback('add'); toast('Negozio online pubblicato: sarà visibile entro un minuto', 'ok'); renderAltro();
    } catch (e) {
      if (e.status === 401 || e.status === 404) await saveCfg({ gh: prev || null });
      toast(esc(e.message), 'bad'); b.disabled = false; b.textContent = 'Salva e pubblica'; renderAltro();
    }
  };
  g('ssOff') && (g('ssOff').onclick = () => confirmSheet('Scollegare il negozio online?', 'Scollega', async () => {
    await saveCfg({ gh: null }); sh.close(); toast('Scollegato: il negozio online resta com\'era, ma non si aggiorna più'); renderAltro();
  }, { detail: 'Il token viene cancellato da questo telefono.' }));
}
$('#pubSetup').addEventListener('click', shopSetupSheet);
$('#pubNow').addEventListener('click', async () => {
  if (pendingCount()) await commit().catch(() => {});
  try { const r = await publishNow({ force: true }); if (r === 'done') toast('Negozio online aggiornato: visibile entro un minuto', 'ok'); }
  catch (e) { toast(esc(e.message), 'bad'); }
});
$('#pubOpen').addEventListener('click', () => { window.open('negozio.html', '_blank'); });

/* ---------- ordini dal negozio online ----------
   Il cliente manda l'ordine su WhatsApp con un link (#ordine=…): aperto qui, scala le quantità dal magazzino.
   Si registra solo con la conferma del proprietario, e una volta sola per ordine. */
const PAY_LABEL = { sf: 'Link Shopify', pp: 'PayPal', bb: 'Bonifico', rt: 'Al ritiro' };
function readOrder(code) {
  try {
    const bin = atob(code.replace(/-/g, '+').replace(/_/g, '/'));
    const d = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    if (!d || typeof d.c !== 'string' || !/^[A-Z0-9-]{4,16}$/.test(d.c) || !Array.isArray(d.i) || !d.i.length || d.i.length > 60) return null;
    d.i = d.i.filter((r) => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'string')
      .map(([pid, vid, q, pr]) => ({ pid, vid, q: Math.max(1, Math.min(99, Math.trunc(+q) || 1)), pr: Number.isFinite(+pr) ? +pr : 0 }));
    return d.i.length ? d : null;
  } catch { return null; }
}
function openOrder(code) {
  const d = readOrder(code);
  if (!d) { toast('Il link dell\'ordine non è valido o è incompleto', 'bad'); return; }
  const sale = 'web-' + d.c;
  const done = [...S.moves.values()].find((m) => m.sale === sale && !m.u);
  const lines = d.i.map((r) => { const p = S.products.get(r.pid), v = p?.variants.find((x) => x.id === r.vid); return { ...r, p, v }; });
  const ok = lines.filter((l) => l.p && l.v), miss = lines.length - ok.length;
  const short = ok.filter((l) => l.v.qty < l.q);
  const tot = ok.reduce((s, l) => s + l.v.price * l.q, 0), told = lines.reduce((s, l) => s + l.pr * l.q, 0);
  const pay = PAY_LABEL[d.m] || 'Link Shopify';
  const sh = sheet(`<div class="shead"><h2>Ordine ${esc(d.c)}</h2>${xBtn}</div><div class="stack">
    <p class="muted small">Carrello di un cliente del negozio online, arrivato su WhatsApp.</p>
    <div class="list">${lines.map((l) => `<div class="mv"><div class="grow"><div class="t">${l.p && l.v ? esc(fullName(l.p, l.v)) : '<i>Prodotto non più in magazzino</i>'}</div>
      <div class="tiny muted">${l.q} × ${money(l.v ? l.v.price : l.pr)}${l.v ? ` · ne hai ${num(l.v.qty)}` : ''}</div></div>${l.v ? stockPill(l.v) : ''}</div>`).join('')}</div>
    <div class="row"><span class="grow">Totale</span><b class="num">${money(tot)}</b></div>
    ${Math.abs(told - tot) > 0.009 ? `<p class="small" style="color:var(--bad)">Il cliente ha visto ${money(told)}: i prezzi sono cambiati nel frattempo.</p>` : ''}
    ${miss ? `<p class="small" style="color:var(--bad)">${miss === 1 ? 'Un prodotto non c\'è più' : miss + ' prodotti non ci sono più'} nel magazzino: ${miss === 1 ? 'non verrà venduto' : 'non verranno venduti'}.</p>` : ''}
    ${short.length && !S.cfg.neg ? `<p class="small" style="color:var(--bad)">Quantità insufficiente per: ${short.map((l) => esc(fullName(l.p, l.v))).join(', ')}.</p>` : ''}
    ${done ? `<p class="small">✓ Accettato e venduto il ${esc(new Date(done.at).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }))}.</p>
      <button class="btn primary xl" id="oPay" type="button">Link di pagamento per il cliente</button>`
      : `<p class="tiny muted">Accettando, la vendita si registra e le quantità scendono. Poi l'app crea il link di pagamento Shopify da mandare al cliente.</p>
    <button class="btn primary xl" id="oOk" type="button" ${!ok.length || (short.length && !S.cfg.neg) ? 'disabled' : ''}>Accetta e vendi</button>`}</div>`);
  const b = sh.el.querySelector('#oOk');
  b && (b.onclick = () => {
    try {
      for (const l of ok) { const r = stockOp(l.pid, l.vid, 'sale', l.q, { pay: pay, sale, note: `Negozio online · ${d.c}` }); if (r) UI.session.unshift(r.m.id); }
    } catch (e) { toast(esc(e.message), 'bad'); return; }
    sh.close(); feedback('add'); toast(`Ordine ${esc(d.c)} accettato · <b>${money(tot)}</b>`, 'ok');
    renderSession();
    setTimeout(() => paySheet(d.c, ok, tot), 250);
  });
  const p = sh.el.querySelector('#oPay');
  p && (p.onclick = () => { sh.close(); setTimeout(() => paySheet(d.c, ok, tot), 250); });
}
// link di pagamento Shopify per un ordine accettato: crea il carrello su Shopify e restituisce il checkout
async function sfCheckout(code, lines) {
  let c = Sf.cfg();
  if (lines.some((l) => !c.map?.[l.vid])) { // prodotti nuovi: riabbino adesso
    const r = await sfMap(c.d, c.k); await saveCfg({ sf: { ...c, map: r.map, miss: r.miss, at: Date.now() } }); c = Sf.cfg();
  }
  const out = lines.filter((l) => !c.map?.[l.vid]);
  if (out.length) throw new Error(`Non trovo in Shopify: ${out.map((l) => fullName(l.p, l.v)).join(', ')}. Controlla che ci siano e che siano nel canale Headless.`);
  const d = await sfQuery(c.d, c.k, 'mutation($l:[CartLineInput!]!,$a:[AttributeInput!],$n:String){cartCreate(input:{lines:$l,attributes:$a,note:$n}){cart{checkoutUrl} userErrors{message}}}',
    { l: lines.map((l) => ({ merchandiseId: c.map[l.vid], quantity: l.q })), a: [{ key: 'Ordine', value: code }], n: `Ordine ${code} dal negozio online` });
  const url = d.cartCreate?.cart?.checkoutUrl;
  if (!url || !/^https:\/\//.test(url)) throw new Error('Shopify: ' + (d.cartCreate?.userErrors?.[0]?.message || 'nessun link di pagamento'));
  return url;
}
function paySheet(code, lines, tot) {
  const sh = sheet(`<div class="shead"><h2>Link di pagamento</h2>${xBtn}</div><div class="stack" id="pyBody"></div>`);
  const box = sh.el.querySelector('#pyBody');
  if (!Sf.ready()) {
    box.innerHTML = `<p class="muted small">Ordine <b>${esc(code)}</b> · ${money(tot)}</p>
      <p class="small">Il link di pagamento si crea con <b>Shopify</b>: funziona appena colleghi i pagamenti Shopify. L'ordine resta venduto: quando hai collegato Shopify riapri il link dell'ordine e tocca <b>Link di pagamento per il cliente</b>.</p>
      <button class="btn primary xl" id="pyConn" type="button">Collega i pagamenti Shopify</button>`;
    box.querySelector('#pyConn').onclick = () => { sh.close(); setTimeout(sfSheet, 250); };
    return;
  }
  const make = async () => {
    box.innerHTML = `<p class="muted small">Ordine <b>${esc(code)}</b> · ${money(tot)}</p><p class="small">Creo il link su Shopify…</p>`;
    try {
      const url = await sfCheckout(code, lines);
      const msg = `Ciao! Il tuo ordine ${code} è confermato.\n` + lines.map((l) => `• ${l.q} × ${fullName(l.p, l.v)} – ${money(l.v.price * l.q)}`).join('\n')
        + `\nTotale: ${money(tot)}\n\nPaga qui con carta, Apple Pay o Google Pay:\n${url}\n\nGrazie da ${SHOP_SIGN().name}!`;
      box.innerHTML = `<p class="muted small">Ordine <b>${esc(code)}</b> · ${money(tot)}</p>
        <div class="field"><span>Link di pagamento</span><input class="mono" id="pyUrl" readonly value="${esc(url)}"></div>
        <a class="btn primary xl" id="pyWa" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">Manda al cliente su WhatsApp</a>
        <div class="two"><button class="btn" id="pyCopy" type="button">${ICON.copy}Copia il messaggio</button>${navigator.share ? '<button class="btn" id="pyShare" type="button">Condividi</button>' : '<button class="btn" id="pyCopyUrl" type="button">Copia il link</button>'}</div>
        <p class="tiny muted">Su WhatsApp scegli la chat del cliente. Il pagamento e l'ordine arrivano nel tuo Shopify con la nota <b>Ordine ${esc(code)}</b>.</p>`;
      const copy = async (t, m) => { try { await navigator.clipboard.writeText(t); toast(m, 'ok'); } catch { toast(esc(t)); } };
      box.querySelector('#pyCopy').onclick = () => copy(msg, 'Messaggio copiato');
      box.querySelector('#pyCopyUrl') && (box.querySelector('#pyCopyUrl').onclick = () => copy(url, 'Link copiato'));
      box.querySelector('#pyShare') && (box.querySelector('#pyShare').onclick = () => navigator.share({ text: msg }).catch(() => {}));
    } catch (e) {
      box.innerHTML = `<p class="muted small">Ordine <b>${esc(code)}</b> · ${money(tot)}</p><p class="small" style="color:var(--bad)">${esc(e.message)}</p>
        <button class="btn primary xl" id="pyAgain" type="button">Riprova</button>`;
      box.querySelector('#pyAgain').onclick = make;
    }
  };
  make();
}
$('#pubOrder').addEventListener('click', () => {
  const sh = sheet(`<div class="shead"><h2>Apri un ordine</h2>${xBtn}</div><div class="stack">
    <p class="muted small">Copia il messaggio dell'ordine che il cliente ti ha mandato su WhatsApp e incollalo qui (basta il link che c'è in fondo).</p>
    <label class="field"><span>Messaggio dell'ordine</span><textarea id="oTxt" rows="5" placeholder="Incolla qui"></textarea></label>
    <button class="btn primary xl" id="oGo" type="button">Apri l'ordine</button></div>`);
  sh.el.querySelector('#oGo').onclick = () => {
    const m = /#ordine=([\w-]+)/.exec(sh.el.querySelector('#oTxt').value);
    if (!m) { toast('Non trovo il link dell\'ordine nel testo', 'bad'); return; }
    sh.close(); openOrder(m[1]);
  };
});

/* ---------- pagamenti con Shopify ----------
   Il negozio online crea il carrello su Shopify (Storefront API, token pubblico) e manda il cliente al checkout di Shopify.
   Qui si abbinano le varianti del magazzino a quelle di Shopify: per SKU, poi per handle + opzioni, poi per nome + opzioni. */
const SF_API = '2026-04';
const Sf = { cfg: () => S.cfg.sf || {}, ready: () => !!(S.cfg.sf?.d && S.cfg.sf?.k) };
async function sfQuery(d, k, query, variables) {
  let r;
  try { r = await fetch(`https://${d}/api/${SF_API}/graphql.json`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': k }, body: JSON.stringify({ query, variables }) }); }
  catch { throw new Error('Shopify non risponde: controlla il dominio e la connessione'); }
  if (r.status === 401 || r.status === 403) throw new Error('Token Storefront non valido: controllalo');
  if (r.status === 404) throw new Error('Negozio Shopify non trovato: controlla il dominio (es. tuonegozio.myshopify.com)');
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error('Shopify: ' + (j.errors?.[0]?.message || 'errore ' + r.status));
  return j.data;
}
const sfK = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const sfOpts = (a) => a.map(sfK).filter((x) => x && x !== 'default title').join('|');
async function sfMap(d, k) {
  const all = []; let after = null;
  for (let page = 0; page < 30; page++) {
    const q = await sfQuery(d, k, 'query($a:String){products(first:100,after:$a){pageInfo{hasNextPage endCursor} nodes{title handle variants(first:100){nodes{id sku selectedOptions{value}}}}}}', { a: after });
    for (const p of q.products.nodes) for (const v of p.variants.nodes) all.push({ id: v.id, sku: sfK(v.sku), h: p.handle, t: sfK(p.title), o: sfOpts(v.selectedOptions.map((o) => o.value)) });
    if (!q.products.pageInfo.hasNextPage) break; after = q.products.pageInfo.endCursor;
  }
  const bySku = new Map(), byKey = new Map();
  for (const v of all) { if (v.sku) bySku.set(v.sku, v.id); byKey.set(`h:${v.h}#${v.o}`, v.id); byKey.set(`t:${v.t}#${v.o}`, v.id); }
  const map = {}, miss = [];
  for (const p of S.products.values()) for (const v of p.variants) {
    const o = sfOpts(v.opts);
    const id = (v.sku && bySku.get(sfK(v.sku))) || (p.handle && byKey.get(`h:${p.handle}#${o}`)) || byKey.get(`t:${sfK(p.title)}#${o}`);
    if (id) map[v.id] = id; else if (p.pub && v.qty > 0) miss.push(fullName(p, v));
  }
  return { map, miss, n: all.length };
}
function renderSfState() {
  const el = $('#sfState'); if (!el) return;
  const c = Sf.cfg();
  if (!Sf.ready()) { el.innerHTML = '<span style="color:var(--warn,#a15c00)">Non collegati.</span> Finché non li colleghi non puoi creare i link di pagamento per gli ordini.'; $('#sfBtn').textContent = 'Collega i pagamenti Shopify'; return; }
  const pub = [...S.products.values()].filter((p) => p.pub), ok = pub.filter((p) => p.variants.some((v) => c.map?.[v.id])).length;
  el.innerHTML = `<b>Collegati</b> a ${esc(c.d)} · ${ok} di ${pub.length} prodotti in vendita si possono pagare${c.miss?.length ? ` · <span style="color:var(--bad)">non trovati in Shopify: ${esc(c.miss.slice(0, 5).join(', '))}${c.miss.length > 5 ? '…' : ''}</span>` : ''}`;
  $('#sfBtn').textContent = 'Pagamenti Shopify';
}
function sfSheet() {
  const c = Sf.cfg();
  const sh = sheet(`<div class="shead"><h2>Pagamenti con Shopify</h2>${xBtn}</div><div class="stack">
    <p class="muted small">Quando accetti un ordine arrivato su WhatsApp, l'app crea il <b>link di pagamento di Shopify</b> da mandare al cliente: paga con carta, Apple Pay o Google Pay, e ordine e incasso arrivano nel tuo Shopify.</p>
    <label class="field"><span>Dominio del negozio Shopify</span><input id="sfD" class="mono" value="${esc(c.d || '')}" placeholder="tuonegozio.myshopify.com" autocapitalize="off" spellcheck="false" inputmode="url"></label>
    ${pwField('sfK', c.k ? 'Token Storefront (già salvato: lascia vuoto per tenerlo)' : 'Token Storefront (pubblico)', 'off')}
    <details class="vcard"><summary>${ICON.chev}<b class="grow">Dove trovo dominio e token</b></summary><div class="vbody"><ol class="small" style="padding-left:18px;margin:0;line-height:1.65">
      <li>Nell'app o nel sito di Shopify installa il canale di vendita <b>Headless</b> (gratis, di Shopify).</li>
      <li>Apri <b>Headless</b> → <b>Crea storefront</b>.</li>
      <li>In <b>Storefront API</b> copia il <b>token di accesso pubblico</b> e incollalo qui.</li>
      <li>Rendi disponibili i prodotti nel canale Headless (dal prodotto: <i>Canali di vendita</i>).</li>
      <li>Il dominio è quello che finisce con <b>.myshopify.com</b> (Impostazioni → Domini).</li></ol>
      <p class="tiny muted" style="margin-top:8px">Il token resta solo su questo telefono: serve a leggere i prodotti e creare il carrello da pagare. I prodotti si abbinano da soli per codice SKU, oppure per nome e varianti.</p></div></details>
    <button class="btn primary xl" id="sfOk" type="button">${Sf.ready() ? 'Salva e riabbina i prodotti' : 'Collega Shopify'}</button>
    ${Sf.ready() ? '<button class="btn danger" id="sfOff" type="button">Scollega</button>' : ''}</div>`);
  const g = (id) => sh.el.querySelector('#' + id);
  bindShow(sh.el);
  g('sfOk').onclick = async () => {
    const d = g('sfD').value.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    const k = g('sfK').value.trim() || c.k || '';
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(d)) { toast('Scrivi il dominio, es. tuonegozio.myshopify.com', 'bad'); return; }
    if (!/^[\w-]{20,100}$/.test(k)) { toast('Incolla il token Storefront', 'bad'); return; }
    const b = g('sfOk'); b.disabled = true; b.textContent = 'Controllo Shopify…';
    try {
      const shop = await sfQuery(d, k, '{shop{name}}');
      b.textContent = 'Abbino i prodotti…';
      const r = await sfMap(d, k);
      await saveCfg({ sf: { d, k, map: r.map, miss: r.miss, at: Date.now() } });
      sh.close(); feedback('add');
      toast(`Collegato a <b>${esc(shop.shop?.name || d)}</b> · ${Object.keys(r.map).length} varianti abbinate${r.miss.length ? ` · ${r.miss.length} non trovate` : ''}`, 'ok');
      renderAltro();
    } catch (e) { toast(esc(e.message), 'bad'); b.disabled = false; b.textContent = 'Collega Shopify'; }
  };
  g('sfOff') && (g('sfOff').onclick = () => confirmSheet('Scollegare i pagamenti Shopify?', 'Scollega', async () => {
    await saveCfg({ sf: null }); sh.close(); toast('Scollegati: non si creano più i link di pagamento'); renderAltro();
  }));
}
$('#sfBtn').addEventListener('click', sfSheet);

/* chiave del proprietario: i clienti cifrano il carrello con quella pubblica, solo questo telefono lo legge */
async function ensureOwnerKey() {
  if (S.cfg.ok?.pub?.x || !crypto?.subtle) return;
  try {
    const kp = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
    const pub = await crypto.subtle.exportKey('jwk', kp.publicKey), priv = await crypto.subtle.exportKey('jwk', kp.privateKey);
    await saveCfg({ ok: { pub: { x: pub.x, y: pub.y }, priv } });
  } catch { /* */ }
}

/* ---------- apertura del negozio e link da condividere ---------- */
const shopUrl = () => new URL('negozio.html', location.href).href;
$('#pubOpenSw').addEventListener('change', async (e) => {
  const open = e.target.checked;
  await saveCfg({ shop: { ...(S.cfg.shop || {}), open } });
  renderPubState();
  if (!Pub.ready()) { toast('Collega prima il negozio online: così il cambio arriva ai clienti', 'bad', { label: 'Collega', run: shopSetupSheet }); return; }
  try {
    const r = await publishNow({ force: true });
    if (r !== 'busy') { feedback('add'); toast(open ? 'Negozio <b>aperto</b>: i clienti possono entrare entro un minuto' : 'Negozio <b>chiuso</b>: entro un minuto la porta è chiusa per tutti', 'ok'); }
  } catch (err) { toast(esc(err.message), 'bad'); }
});
$('#pubCopy').addEventListener('click', async () => { try { await navigator.clipboard.writeText(shopUrl()); toast('Link copiato', 'ok'); } catch { toast(esc(shopUrl())); } });
$('#pubShare').addEventListener('click', async () => {
  const s = SHOP_SIGN();
  if (navigator.share) { try { await navigator.share({ title: `${s.name} ${s.city}`.trim(), text: `Entra nel negozio di ${s.name}`, url: shopUrl() }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(shopUrl()); toast('Link copiato', 'ok'); } catch { toast(esc(shopUrl())); }
});
$('#pubQr').addEventListener('click', async () => {
  const s = SHOP_SIGN();
  const sh = sheet(`<div class="shead"><h2>QR del negozio</h2>${xBtn}</div><div class="stack" style="align-items:center;text-align:center">
    <div class="qrbox"><div class="qrn">${esc(s.name)}</div><canvas id="qrC"></canvas><div class="qrt">Inquadra ed entra nel negozio</div></div>
    <p class="tiny muted mono">${esc(shopUrl().replace(/^https?:\/\//, ''))}</p>
    <div class="two" style="width:100%"><button class="btn primary" id="qrSave" type="button">Salva immagine</button><button class="btn" id="qrShare" type="button">Condividi</button></div>
    <p class="tiny muted">Mostralo sul telefono o stampalo per l'evento. Funziona solo quando il negozio è aperto.</p></div>`);
  const c = sh.el.querySelector('#qrC');
  try { await drawCode(c, shopUrl(), 'qr', 8); } catch { toast('QR non disponibile senza connessione la prima volta', 'bad'); return; }
  c.style.width = 'min(70vw,280px)'; c.style.height = 'auto';
  const png = () => new Promise((r) => c.toBlob(r, 'image/png'));
  sh.el.querySelector('#qrSave').onclick = async () => deliverFile(`qr-negozio-${s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`, await png(), 'image/png');
  sh.el.querySelector('#qrShare').onclick = async () => {
    const f = new File([await png()], 'qr-negozio.png', { type: 'image/png' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: s.name }); } catch { /* */ } } else deliverFile('qr-negozio.png', await png(), 'image/png');
  };
});
