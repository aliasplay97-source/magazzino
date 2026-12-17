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
  return { app: 'negozio', v: 1, cur: S.cfg.cur || 'EUR', shop: { name: sign.name, city: sign.city, tagline: sign.tagline, by: sign.by, wa: sign.wa.replace(/\D/g, '') }, items };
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
      const nc = await ghApi(`/repos/${repo}/git/commits`, { method: 'POST', body: { message: `Negozio online: ${cat.items.length} prodotti`, tree: nt.sha, parents: [ref.object.sha] } });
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
    <p class="tiny muted">Alla cassa del negozio online il cliente può mandarti l'ordine su WhatsApp a questo numero.</p>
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
    if (!repo && !token) { sh.close(); toast('Insegna salvata', 'ok'); renderAltro(); return; }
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
