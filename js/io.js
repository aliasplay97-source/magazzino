'use strict';
/* ALTRO: Shopify, backup, CSV, impostazioni, installazione. */

const slugify = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'prodotto';
const stripHtml = (h) => { const d = new DOMParser().parseFromString(String(h || ''), 'text/html'); return (d.body.textContent || '').replace(/\s+\n/g, '\n').trim(); };

/* ---------- Shopify: importazione ---------- */
$('#shopIn').addEventListener('change', async (e) => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  try {
    const rows = parseCsv(await file.text());
    if (rows.length < 2) throw new Error('Il file è vuoto');
    const H = rows[0].map((h) => h.trim().toLowerCase());
    const col = (...n) => { for (const x of n) { const i = H.indexOf(x.toLowerCase()); if (i >= 0) return i; } return -1; };
    const C = {
      handle: col('Handle', 'URL handle'), title: col('Title'), body: col('Body (HTML)', 'Description'), vendor: col('Vendor'), type: col('Type', 'Product type'),
      o1n: col('Option1 Name', 'Option1 name'), o1: col('Option1 Value', 'Option1 value'), o2n: col('Option2 Name', 'Option2 name'), o2: col('Option2 Value', 'Option2 value'),
      o3n: col('Option3 Name', 'Option3 name'), o3: col('Option3 Value', 'Option3 value'), sku: col('Variant SKU', 'SKU'), bc: col('Variant Barcode', 'Barcode'),
      price: col('Variant Price', 'Price'), qty: col('Variant Inventory Qty', 'Inventory quantity', 'On hand (current)', 'Available'), cost: col('Cost per item', 'Cost per item'),
      img: col('Image Src', 'Product image URL'), vimg: col('Variant Image', 'Variant image URL'),
    };
    if (C.handle < 0) throw new Error('Non sembra un CSV di prodotti Shopify: manca la colonna Handle');
    const groups = new Map();
    for (const r of rows.slice(1)) {
      const v = (k) => (C[k] >= 0 ? String(r[C[k]] ?? '').trim() : '');
      const h = v('handle'); if (!h) continue;
      if (!groups.has(h)) groups.set(h, { meta: null, names: [], rows: [], img: '' });
      const g = groups.get(h);
      if (v('title') && !g.meta) { g.meta = { title: v('title'), vendor: v('vendor'), type: v('type'), body: v('body') }; g.names = [v('o1n'), v('o2n'), v('o3n')]; }
      if (!g.img && /^https:\/\//.test(v('img'))) g.img = v('img');
      if (v('o1') || v('sku') || v('price') || v('bc')) g.rows.push({ opts: [v('o1'), v('o2'), v('o3')], sku: v('sku').replace(/^'/, ''), bc: v('bc').replace(/^'/, ''), price: v('price'), cost: v('cost'), qty: v('qty'), vimg: /^https:\/\//.test(v('vimg')) ? v('vimg') : '' });
    }
    let created = 0, updated = 0, nVar = 0, qtyCh = 0;
    for (const [h, g] of groups) {
      if (!g.rows.length) continue;
      const meta = g.meta || { title: h };
      const isDefault = g.rows.length === 1 && (!g.rows[0].opts[0] || g.rows[0].opts[0] === 'Default Title');
      const names = isDefault ? [] : g.names.map((n, i) => n || (g.rows.some((r) => r.opts[i]) ? `Opzione ${i + 1}` : '')).filter(Boolean);
      // prodotto esistente: stesso handle oppure stesso codice
      let p = [...S.products.values()].find((x) => x.handle === h);
      if (!p) for (const r of g.rows) { const f = (r.bc && findCode(r.bc)) || (r.sku && findCode(r.sku)); if (f) { p = f.p; break; } }
      const old = p ? JSON.parse(JSON.stringify(p)) : null;
      const taken = new Set(), tskus = new Set();
      const variants = g.rows.map((r) => {
        const opts = isDefault ? [] : r.opts.slice(0, names.length);
        const ov = old?.variants.find((x) => (r.bc && x.barcode === r.bc) || (r.sku && x.sku === r.sku) || (x.opts.join('|') === opts.join('|')));
        nVar++;
        return { id: ov?.id || uid(), opts, sku: r.sku || ov?.sku || '', barcode: r.bc || ov?.barcode || '', price: r.price !== '' ? toNum(r.price) : ov?.price || 0,
          cost: r.cost !== '' ? toNum(r.cost) : ov?.cost || 0, qty: ov?.qty || 0, min: ov?.min ?? null, loc: ov?.loc || '', img: ov?.img || r.vimg || '', _q: r.qty };
      });
      // codici mancanti generati
      variants.forEach((v) => { if (v.barcode) taken.add(v.barcode); if (v.sku) tskus.add(v.sku); });
      variants.forEach((v) => { if (!v.barcode) { v.barcode = newBarcode(taken); taken.add(v.barcode); } if (!v.sku) { v.sku = newSku(tskus); tskus.add(v.sku); } });
      const pid = old?.id || uid();
      const np = normProduct({ ...(old || {}), id: pid, handle: h, title: meta.title, vendor: meta.vendor || old?.vendor || '', cat: meta.type || old?.cat || '',
        notes: old?.notes || stripHtml(meta.body).slice(0, 1000), img: old?.img || g.img, options: names, variants: variants.map(({ _q, ...v }) => v), created: old?.created });
      // le varianti esistenti non presenti nel file restano
      if (old) for (const ov of old.variants) if (!np.variants.some((x) => x.id === ov.id)) np.variants.push(ov);
      setProduct(np, null);
      // quantità dal file
      for (const v of variants) {
        if (v._q === '' || v._q === undefined) continue;
        const q = toInt(v._q);
        if (q !== np.variants.find((x) => x.id === v.id).qty) { stockOp(pid, v.id, 'import', q, { note: 'Da Shopify' }); qtyCh++; }
      }
      old ? updated++ : created++;
    }
    touch(`Import Shopify: ${created} nuovi, ${updated} aggiornati`);
    feedback('add');
    toast(`Shopify: ${created} prodotti nuovi, ${updated} aggiornati · ${nVar} articoli${qtyCh ? ` · ${qtyCh} quantità` : ''}`, 'ok');
    render();
  } catch (err) { feedback('err'); toast(esc(err.message), 'bad'); }
});

/* ---------- Shopify: esportazione ---------- */
$('#shopOut').addEventListener('click', () => {
  if (!S.products.size) { toast('Non ci sono prodotti'); return; }
  const head = ['Handle', 'Title', 'Body (HTML)', 'Vendor', 'Type', 'Tags', 'Published', 'Option1 Name', 'Option1 Value', 'Option2 Name', 'Option2 Value', 'Option3 Name', 'Option3 Value',
    'Variant SKU', 'Variant Grams', 'Variant Inventory Tracker', 'Variant Inventory Qty', 'Variant Inventory Policy', 'Variant Fulfillment Service', 'Variant Price', 'Variant Compare At Price',
    'Variant Requires Shipping', 'Variant Taxable', 'Variant Barcode', 'Image Src', 'Image Position', 'Variant Image', 'Cost per item', 'Status'];
  const used = new Set(), rows = [];
  let localImgs = 0;
  for (const p of [...S.products.values()].sort((a, b) => a.title.localeCompare(b.title, 'it'))) {
    let h = p.handle || slugify(p.title); if (!p.handle) { let k = 2; while (used.has(h)) h = slugify(p.title) + '-' + k++; }
    used.add(h);
    const multi = hasVariants(p);
    const names = multi ? p.options : ['Title'];
    const pimg = /^https:\/\//.test(p.img) ? p.img : '';
    if (p.img && !pimg) localImgs++;
    p.variants.forEach((v, i) => {
      const first = i === 0;
      const ov = multi ? v.opts : ['Default Title'];
      rows.push([h, first ? p.title : '', first ? esc(p.notes).replace(/\n/g, '<br>') : '', first ? p.vendor : '', first ? p.cat : '', '', first ? 'TRUE' : '',
        first ? names[0] || '' : '', ov[0] || '', first ? names[1] || '' : '', ov[1] || '', first ? names[2] || '' : '', ov[2] || '',
        v.sku, '0', 'shopify', Math.max(0, v.qty), 'deny', 'manual', Number(v.price || 0).toFixed(2), '', 'TRUE', 'TRUE', v.barcode,
        first ? pimg : '', first && pimg ? '1' : '', /^https:\/\//.test(v.img) ? v.img : '', v.cost ? Number(v.cost).toFixed(2) : '', first ? 'active' : '']);
    });
  }
  deliverFile(`shopify-prodotti-${dayKey()}.csv`, toCsv([head, ...rows], ','), 'text/csv');
  if (localImgs) setTimeout(() => toast(`${localImgs} foto scattate con l'app non vanno nel CSV: in Shopify caricale dalla scheda prodotto.`), 1200);
});

/* ---------- CSV prodotti (Excel) ---------- */
$('#prodCsv').addEventListener('click', () => {
  const rows = [];
  for (const p of S.products.values()) for (const v of p.variants) rows.push([p.title, vLabel(v), p.cat, p.vendor, v.sku, v.barcode, String(v.price).replace('.', ','), String(v.cost || 0).replace('.', ','), v.qty, minOf(v), v.loc, (Math.max(0, v.qty) * v.price).toFixed(2).replace('.', ',')]);
  deliverFile(`prodotti-${dayKey()}.csv`, toCsv([['Prodotto', 'Variante', 'Categoria', 'Fornitore', 'SKU', 'Codice a barre', 'Prezzo', 'Costo', 'Giacenza', 'Scorta minima', 'Posizione', 'Valore'], ...rows]), 'text/csv');
});

/* ---------- backup ---------- */
const pwField = (id, label, ac = 'new-password') => `<label class="field"><span>${label}</span><div class="pwrow"><input id="${id}" type="password" autocomplete="${ac}" autocapitalize="off" spellcheck="false"><button type="button" data-show="${id}">Mostra</button></div></label>`;
const bindShow = (root) => root.querySelectorAll('[data-show]').forEach((b) => { b.onclick = () => { const i = root.querySelector('#' + b.dataset.show); const show = i.type === 'password'; i.type = show ? 'text' : 'password'; b.textContent = show ? 'Nascondi' : 'Mostra'; }; });

$('#backupBtn').addEventListener('click', () => {
  if (pendingCount()) { toast('Prima salva le modifiche in sospeso: il backup contiene solo i dati salvati', '', { label: 'Salva ora', run: async () => { await doSave(); $('#backupBtn').click(); } }); return; }
  const sh = sheet(`<div class="shead"><h2>Salva backup</h2>${xBtn}</div><div class="stack">
    <p class="muted small">Un unico file con prodotti, varianti, foto e movimenti. Con la password il file è <b>cifrato</b>: senza la password nessuno può leggerlo, nemmeno se lo riceve per errore.</p>
    <label class="toggle"><input type="checkbox" id="bkPw" checked><span>Proteggi con una password</span></label>
    <div class="stack" id="bkPwBox">${pwField('bkP1', 'Password (almeno 6 caratteri)')}${pwField('bkP2', 'Ripeti la password')}
      <p class="tiny muted">La password non si può recuperare: se la perdi, il file non si apre più. A chi mandi il backup comunica la password a voce o con un altro mezzo, non nello stesso messaggio.</p></div>
    <button class="btn primary xl" id="bkSave" type="button">Salva sul telefono</button>
    <button class="btn" id="bkSend" type="button">Invia a qualcuno</button></div>`);
  const g = (id) => sh.el.querySelector('#' + id);
  bindShow(sh.el);
  g('bkPw').onchange = () => { g('bkPwBox').hidden = !g('bkPw').checked; };
  const run = async (share) => {
    let pass = '';
    if (g('bkPw').checked) {
      pass = g('bkP1').value;
      if (pass.length < 6) { toast('La password deve avere almeno 6 caratteri', 'bad'); g('bkP1').focus(); return; }
      if (pass !== g('bkP2').value) { toast('Le due password non coincidono', 'bad'); g('bkP2').focus(); return; }
    }
    const btns = [g('bkSave'), g('bkSend')]; btns.forEach((b) => { b.disabled = true; }); const lbl = g(share ? 'bkSend' : 'bkSave'); const txt = lbl.textContent; lbl.textContent = 'Preparo il file…';
    try {
      const d = await exportArchive();
      const name = `magazzino-backup-${dayKey()}`;
      const ok = pass
        ? await deliverFile(name + '.mgz', await encryptBackup(d, pass), 'application/octet-stream', { title: 'Backup magazzino (protetto)', ...(share ? { share: true } : {}) })
        : await deliverFile(name + '.json', JSON.stringify(d), 'application/json', { title: 'Backup magazzino', ...(share ? { share: true } : {}) });
      if (ok) { sh.close(); await saveCfg({ lastBackup: Date.now() }); renderAltro(); toast(pass ? 'Backup protetto creato' : 'Backup creato', 'ok'); }
    } catch (e) { toast(esc(e.message), 'bad'); }
    finally { if (lbl.isConnected) { btns.forEach((b) => { b.disabled = false; }); lbl.textContent = txt; } }
  };
  g('bkSave').onclick = () => run(false);
  g('bkSend').onclick = () => run(true);
});

function askBackupPassword(u8) {
  return new Promise((resolve) => {
    let done = false;
    const sh = sheet(`<div class="shead"><h2>Backup protetto</h2>${xBtn}</div><div class="stack">
      <p class="muted small">Questo file è cifrato. Inserisci la password scelta da chi l'ha creato.</p>
      ${pwField('rpP', 'Password', 'off')}
      <button class="btn primary xl" id="rpOk" type="button">Apri</button></div>`, { onClose: () => { if (!done) resolve(null); } });
    const inp = sh.el.querySelector('#rpP'), ok = sh.el.querySelector('#rpOk');
    bindShow(sh.el);
    setTimeout(() => inp.focus(), 100);
    const go = async () => {
      if (!inp.value) return;
      ok.disabled = true; ok.textContent = 'Apro…';
      try { const d = await decryptBackup(u8, inp.value); done = true; sh.close(); resolve(d); }
      catch (e) { feedback('err'); toast(esc(e.message), 'bad'); inp.select(); }
      finally { if (ok.isConnected) { ok.disabled = false; ok.textContent = 'Apri'; } }
    };
    ok.onclick = go;
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } };
  });
}

$('#restoreIn').addEventListener('change', async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  let d;
  try {
    const u8 = new Uint8Array(await f.arrayBuffer());
    if (isEncryptedBackup(u8)) { d = await askBackupPassword(u8); if (!d) return; }
    else d = JSON.parse(new TextDecoder().decode(u8));
    if (d?.app !== 'magazzino' || !Array.isArray(d.products)) throw new Error();
  } catch { toast('Questo file non è un backup di Magazzino', 'bad'); return; }
  const nv = d.products.reduce((s, p) => s + (p.variants?.length || 1), 0);
  const sh = sheet(`<div class="shead"><h2>Apri backup</h2>${xBtn}</div><div class="stack">
    <div class="note">Backup del ${esc(new Date(d.at).toLocaleString('it-IT'))}: <b>${d.products.length}</b> prodotti, <b>${nv}</b> articoli, <b>${(d.moves || []).length}</b> movimenti, <b>${Object.keys(d.images || {}).length}</b> foto.</div>
    <button class="btn primary xl" id="rsRep" type="button">Sostituisci tutto il magazzino</button>
    <button class="btn" id="rsMerge" type="button">Unisci: aggiungi e aggiorna i prodotti</button>
    <p class="tiny muted">“Sostituisci” cancella i dati attuali di questo telefono e mette quelli del file. “Unisci” tiene i tuoi dati e aggiunge o aggiorna i prodotti del file. Il PIN di questo telefono resta quello attuale.</p></div>`);
  const go = async (mode) => {
    sh.close();
    try { await importArchive(d, mode); UI.session = []; UI.cart = []; UI.count.clear(); saveUiState(); toast('Backup caricato', 'ok'); applyTheme(); render(); }
    catch (err) { toast(esc(err.message), 'bad'); }
  };
  sh.el.querySelector('#rsRep').onclick = () => confirmSheet('Sostituire tutto il magazzino con il backup?', 'Sostituisci', () => go('replace'), { detail: 'I dati attuali di questo telefono vengono cancellati.' });
  sh.el.querySelector('#rsMerge').onclick = () => go('merge');
});
$('#wipeBtn').addEventListener('click', () => confirmSheet('Cancellare tutto il magazzino?', 'Cancella tutto', () => {
  confirmSheet('Sei sicuro? Non si può annullare.', 'Sì, cancella', async () => { await wipeAll(); UI.session = []; UI.cart = []; UI.count.clear(); saveUiState(); toast('Magazzino svuotato'); render(); });
}, { detail: 'Prodotti, foto, varianti e movimenti di questo telefono verranno eliminati. Fai prima un backup.' }));

/* ---------- impostazioni ---------- */
function applyTheme() {
  if (S.cfg.theme) document.documentElement.dataset.theme = S.cfg.theme; else delete document.documentElement.dataset.theme;
  $('#storeName').textContent = S.cfg.store || 'Magazzino';
  document.title = S.cfg.store ? `${S.cfg.store} · Magazzino` : 'Magazzino';
}
async function renderAltro() {
  $('#sStore').value = S.cfg.store || ''; $('#sCur').value = S.cfg.cur || 'EUR'; $('#sMin').value = S.cfg.min ?? 2; $('#sPrefix').value = S.cfg.prefix || '200';
  $('#sSave').value = S.cfg.save || 'auto'; $('#sTheme').value = S.cfg.theme || '';
  $('#sNeg').checked = !!S.cfg.neg; $('#sSound').checked = S.cfg.sound !== false; $('#sVibe').checked = S.cfg.vibe !== false;
  $('#authUser').textContent = S.cfg.auth?.user || '—';
  renderPubState(); renderSfState();
  const pin = !!S.cfg.pin?.hash;
  $('#pinState').textContent = pin ? 'Attivo: l\'app chiede il PIN per aprirsi' : 'Non attivo: chiunque prenda il telefono può aprire l\'app';
  $('#pinBtn').textContent = pin ? 'Cambia' : 'Imposta PIN';
  $('#lockAfterRow').hidden = !pin; $('#lockNow').hidden = !pin;
  $('#sLockAfter').value = String(toInt(S.cfg.lockAfter));
  const lb = S.cfg.lastBackup;
  const days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
  $('#backupInfo').innerHTML = lb ? `Ultimo backup: <b>${days === 0 ? 'oggi' : days === 1 ? 'ieri' : days + ' giorni fa'}</b>.${days > 7 ? ' <span style="color:var(--warn)">Ti consiglio di farne uno nuovo.</span>' : ''}` : '<span style="color:var(--warn)">Nessun backup ancora.</span> I dati sono salvati solo su questo telefono: fai un backup ogni tanto.';
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  $('#installBtn').hidden = !!standalone;
  $('#installText').textContent = standalone ? 'L\'app è installata. Con “Condividi link” mandi ai clienti il link del negozio online.' : 'Aggiungi l\'app alla schermata Home: si apre a tutto schermo e funziona anche senza internet.';
  let info = `Magazzino ${APP_VERSION}`;
  try {
    const est = await navigator.storage?.estimate?.();
    if (est) info += ` · spazio usato ${(est.usage / 1048576).toFixed(1)} MB`;
    if (await navigator.storage?.persisted?.()) info += ' · archivio protetto';
  } catch { /* */ }
  $('#appInfo').textContent = info;
}
$('#sSaveBtn').addEventListener('click', async () => {
  const prev = S.cfg.save;
  await saveCfg({ store: $('#sStore').value.trim(), cur: $('#sCur').value, min: Math.max(0, toInt($('#sMin').value)), prefix: $('#sPrefix').value.replace(/\D/g, '').slice(0, 5) || '200',
    save: $('#sSave').value, theme: $('#sTheme').value, neg: $('#sNeg').checked, sound: $('#sSound').checked, vibe: $('#sVibe').checked });
  applyTheme(); toast('Impostazioni applicate', 'ok');
  if (prev !== 'auto' && S.cfg.save === 'auto' && pendingCount()) await doSave();
  render();
});

/* ---------- installazione e condivisione ---------- */
let installEvt = null;
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
addEventListener('appinstalled', () => { installEvt = null; toast('App installata', 'ok'); renderAltro(); });
$('#installBtn').addEventListener('click', async () => {
  if (installEvt) { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; return; }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  sheet(`<div class="shead"><h2>Installa l'app</h2>${xBtn}</div><div class="stack">${ios
    ? '<ol class="small" style="padding-left:20px;margin:0;line-height:1.7"><li>Apri questa pagina con <b>Safari</b>.</li><li>Tocca il pulsante <b>Condividi</b> (il quadrato con la freccia).</li><li>Scegli <b>Aggiungi alla schermata Home</b>, poi <b>Aggiungi</b>.</li></ol>'
    : '<ol class="small" style="padding-left:20px;margin:0;line-height:1.7"><li>Apri il menu del browser <b>⋮</b> in alto a destra.</li><li>Tocca <b>Installa app</b> oppure <b>Aggiungi a schermata Home</b>.</li></ol>'}
    <p class="tiny muted">Una volta installata, l'app ha la sua icona, si apre a tutto schermo e funziona anche offline.</p></div>`);
});
$('#shareApp').addEventListener('click', async () => {
  const url = new URL('negozio.html', location.href).href;
  if (navigator.share) { try { await navigator.share({ title: `${SHOP_SIGN().name} ${SHOP_SIGN().city}`.trim(), text: 'Entra nel nostro negozio online', url }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  try { await navigator.clipboard.writeText(url); toast('Link copiato', 'ok'); } catch { toast(esc(url)); }
});
