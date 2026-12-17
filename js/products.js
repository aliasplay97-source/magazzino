'use strict';
/* PRODOTTI: elenco, scheda, varianti, modulo di modifica. */

const PV = { q: '', f: 'all', cat: '', sort: 'name', limit: 120 };

function productLevel(p) {
  if (p.variants.some((v) => v.qty <= 0)) return 'out';
  if (p.variants.some((v) => v.qty <= minOf(v))) return 'low';
  return 'ok';
}
function priceRange(p) {
  const ps = p.variants.map((v) => v.price); const a = Math.min(...ps), b = Math.max(...ps);
  return a === b ? money(a) : `${money(a)} – ${money(b)}`;
}

function renderProducts() {
  $$('#pFilter .chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.f === PV.f)));
  const cats = [...new Set([...S.products.values()].map((p) => p.cat).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
  $('#pCats').innerHTML = cats.length > 1 ? [`<button class="chip" data-c="" type="button" aria-pressed="${!PV.cat}">Tutte le categorie</button>`, ...cats.map((c) => `<button class="chip" data-c="${esc(c)}" type="button" aria-pressed="${PV.cat === c}">${esc(c)}</button>`)].join('') : '';
  let list = [...S.products.values()];
  if (PV.q) { const ids = new Set(searchVariants(PV.q, 100000).map((x) => x.p.id)); list = list.filter((p) => ids.has(p.id)); }
  if (PV.cat) list = list.filter((p) => p.cat === PV.cat);
  if (PV.f === 'low') list = list.filter((p) => p.variants.some((v) => v.qty > 0 && v.qty <= minOf(v)));
  if (PV.f === 'out') list = list.filter((p) => p.variants.some((v) => v.qty <= 0));
  if (PV.f === 'pub') list = list.filter((p) => p.pub);
  const sorters = {
    name: (a, b) => a.title.localeCompare(b.title, 'it'),
    stock: (a, b) => Math.min(...a.variants.map((v) => v.qty)) - Math.min(...b.variants.map((v) => v.qty)),
    recent: (a, b) => b.upd - a.upd,
    value: (a, b) => b.variants.reduce((s, v) => s + Math.max(0, v.qty) * v.price, 0) - a.variants.reduce((s, v) => s + Math.max(0, v.qty) * v.price, 0),
  };
  list.sort(sorters[PV.sort] || sorters.name);
  const nv = list.reduce((s, p) => s + p.variants.length, 0);
  $('#pCount').textContent = `${num(list.length)} prodotti · ${num(nv)} articoli`;
  const box = $('#pList');
  if (!list.length) {
    box.innerHTML = `<div class="empty">${ICON.box}<div>${S.products.size ? 'Nessun prodotto corrisponde.' : 'Ancora nessun prodotto.<br>Tocca <b>Nuovo</b> oppure importa il CSV di Shopify da <b>Altro</b>.'}</div></div>`;
    return;
  }
  box.innerHTML = list.slice(0, PV.limit).map((p) => {
    const many = p.variants.length > 1;
    const outN = p.variants.filter((v) => v.qty <= 0).length;
    const tot = totalQty(p);
    return `<button class="prow" data-id="${esc(p.id)}" type="button">${thumbHtml(p, null)}
      <div class="grow"><div class="t">${esc(p.title)}${p.pub ? ' <span class="tag pub">online</span>' : ''}</div>
        <div class="s">${priceRange(p)}${p.cat ? ' · ' + esc(p.cat) : ''}${many ? ` · ${p.variants.length} varianti` : p.variants[0].barcode ? ' · <span class="mono">' + esc(p.variants[0].barcode) + '</span>' : ''}</div>
        ${many ? `<div class="vs">${p.variants.slice(0, 8).map((v) => `<span class="vchip ${v.qty <= 0 ? 'out' : ''}">${esc(vLabel(v) || '—')}${stockPill(v)}</span>`).join('')}${p.variants.length > 8 ? `<span class="vchip">+${p.variants.length - 8}</span>` : ''}</div>` : ''}
        ${outN && many ? `<div class="tiny" style="color:var(--sale);font-weight:650;margin-top:6px">${outN === 1 ? '1 variante esaurita' : outN + ' varianti esaurite'}</div>` : ''}
      </div>
      <div class="ptot"><b class="${''}" style="color:${productLevel(p) === 'out' && !many ? 'var(--sale)' : productLevel(p) === 'low' && !many ? 'var(--warn)' : 'inherit'}">${num(tot)}</b><small>pezzi</small></div></button>`;
  }).join('') + (list.length > PV.limit ? `<button class="btn block" id="pMore" type="button">Mostra altri ${num(list.length - PV.limit)}</button>` : '');
  $$('[data-id]', box).forEach((b) => { b.onclick = () => productSheet(b.dataset.id); });
  $('#pMore') && ($('#pMore').onclick = () => { PV.limit += 200; renderProducts(); });
}
$('#pSearch').addEventListener('input', (e) => { PV.q = e.target.value.trim(); PV.limit = 120; renderProducts(); });
$('#pFilter').addEventListener('click', (e) => { const b = e.target.closest('[data-f]'); if (b) { PV.f = b.dataset.f; renderProducts(); } });
$('#pCats').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { PV.cat = b.dataset.c; renderProducts(); } });
$('#pSort').addEventListener('change', (e) => { PV.sort = e.target.value; renderProducts(); });
$('#newProd').addEventListener('click', () => editProduct(null));

/* ---------- scheda prodotto ---------- */
let openProductSheet = null;
function productSheet(id) {
  const p = S.products.get(id); if (!p) return;
  openProductSheet?.close();
  const moves = [...S.moves.values()].filter((m) => m.pid === id).sort((a, b) => b.at - a.at).slice(0, 15);
  const sold30 = [...S.moves.values()].filter((m) => m.pid === id && m.type === 'sale' && !m.u && m.at > Date.now() - 30 * 864e5).reduce((s, m) => s - m.ch, 0);
  const tot = totalQty(p);
  const sh = sheet(`<div class="shead"><h2>${esc(p.title)}</h2>${xBtn}</div>
    <div class="stack">
      ${imgSrc(p.img) ? `<img class="thumb xl" src="${esc(imgSrc(p.img))}" alt="">` : ''}
      <div class="three">
        <div class="kpi"><span>Pezzi</span><b>${num(tot)}</b></div>
        <div class="kpi"><span>Prezzo</span><b style="font-size:17px">${priceRange(p)}</b></div>
        <div class="kpi"><span>Venduti 30 gg</span><b>${num(sold30)}</b></div>
      </div>
      ${[p.cat, p.vendor].filter(Boolean).length ? `<div class="muted small">${[p.cat, p.vendor].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
      <div class="card" style="padding:4px 14px">
        ${p.variants.map((v) => `<div class="vrow">
          <button class="row grow" data-v="${esc(v.id)}" type="button" style="border:0;background:none;padding:0;text-align:left">${thumbHtml(p, v, 'sm')}
            <div class="grow"><div class="name">${esc(vLabel(v) || 'Articolo unico')}</div><div class="sub"><span class="mono">${esc(v.barcode)}</span>${v.loc ? ' · ' + esc(v.loc) : ''} · ${money(v.price)}</div></div>${stockPill(v)}</button>
          <button class="iconbtn" data-q="-1" data-vq="${esc(v.id)}" type="button" aria-label="Vendi uno" style="color:var(--sale)">−</button>
          <button class="iconbtn" data-q="1" data-vq="${esc(v.id)}" type="button" aria-label="Aggiungi uno" style="color:var(--load)">+</button></div>`).join('')}
      </div>
      <p class="tiny muted" style="margin-top:-4px">− vende un pezzo, + ne carica uno. Tocca una riga per codici, etichetta e storico.</p>
      <div class="card row pubrow"><div class="grow"><b>Negozio online</b><div class="tiny muted">${p.pub ? `In vendita · ${esc(ZONE_BY_ID[zoneOf(p)].name)}${tot > 0 ? '' : ' · <span style="color:var(--sale)">non visibile: esaurito</span>'}${Pub.ready() ? '' : ' · <span style="color:var(--warn)">lo vedi solo tu: collega il negozio</span>'}` : 'Non in vendita online'}</div></div>
        <label class="toggle" aria-label="In vendita online"><input type="checkbox" id="psPub" ${p.pub ? 'checked' : ''}></label></div>
      <div class="two"><button class="btn" id="psEdit" type="button">${ICON.edit}Modifica</button><button class="btn" id="psLabels" type="button">${ICON.tag}Etichette</button></div>
      <div class="two"><button class="btn" id="psDup" type="button">${ICON.copy}Duplica</button><button class="btn danger" id="psDel" type="button">${ICON.trash}Elimina</button></div>
      ${p.notes ? `<div class="note">${esc(p.notes)}</div>` : ''}
      <div><div class="section-title" style="margin-bottom:12px">Ultimi movimenti</div>${moves.length ? `<div class="list">${moves.map(mvRow).join('')}</div>` : '<div class="muted small">Nessun movimento</div>'}</div>
    </div>`, { onClose: () => { if (openProductSheet === sh) openProductSheet = null; } });
  openProductSheet = sh;
  const el = sh.el;
  $$('[data-v]', el).forEach((b) => { b.onclick = () => variantSheet(id, b.dataset.v); });
  $$('[data-vq]', el).forEach((b) => {
    b.onclick = () => {
      const type = b.dataset.q === '1' ? 'load' : 'sale';
      try { const r = stockOp(id, b.dataset.vq, type, 1); if (r) { UI.session.unshift(r.m.id); feedback(type === 'load' ? 'add' : 'ok'); toast(`${TYPES[type]} · ${esc(vLabel(r.v) || r.p.title)} ora ${r.v.qty}`, 'ok'); productSheet(id); render(); } }
      catch (e) { feedback('err'); toast(esc(e.message), 'bad'); }
    };
  });
  bindUndo(el, () => productSheet(id));
  el.querySelector('#psPub').onchange = (e) => {
    setProduct({ ...p, pub: e.target.checked, upd: Date.now() }, `${e.target.checked ? 'Messo in vendita online' : 'Tolto dal negozio online'}: ${p.title}`);
    if (e.target.checked && !Pub.ready()) toast('Messo in vendita. Per farlo vedere ai clienti collega il negozio online', '', { label: 'Collega', run: shopSetupSheet });
    else toast(e.target.checked ? 'In vendita nel negozio online' : 'Tolto dal negozio online', 'ok');
    productSheet(id); render();
  };
  el.querySelector('#psEdit').onclick = () => editProduct(id);
  el.querySelector('#psLabels').onclick = () => labelsDialog(p.variants.map((v) => ({ p, v })));
  el.querySelector('#psDup').onclick = () => { sh.close(); editProduct(null, { from: p }); };
  el.querySelector('#psDel').onclick = () => confirmSheet(`Eliminare “${esc(p.title)}”?`, 'Elimina', () => {
    removeProduct(id); sh.close(); toast('Prodotto eliminato'); render();
  }, { detail: `Vengono eliminate anche le sue ${p.variants.length} varianti. Lo storico dei movimenti resta. Puoi ancora annullare finché non salvi.` });
}

/* ---------- scheda variante: codici, etichetta, operazioni ---------- */
function variantSheet(pid, vid) {
  const p = S.products.get(pid), v = p?.variants.find((x) => x.id === vid); if (!v) return;
  const code = codeOf(v);
  const moves = [...S.moves.values()].filter((m) => m.vid === vid).sort((a, b) => b.at - a.at).slice(0, 12);
  const lv = lvl(v);
  const sh = sheet(`<div class="shead"><h2>${esc(vLabel(v) || p.title)}</h2>${xBtn}</div>
    <div class="stack">
      <div class="curtop">${thumbHtml(p, v, 'lg')}<div class="grow"><div class="curname">${esc(p.title)}</div>${vLabel(v) ? `<span class="vtag">${esc(vLabel(v))}</span>` : ''}<div class="small" style="margin-top:6px"><b>${money(v.price)}</b>${v.cost ? ` <span class="muted">· costo ${money(v.cost)}</span>` : ''}</div></div>
        <div class="bigstock ${lv}"><b>${num(v.qty)}</b><small>scorta min. ${minOf(v)}</small></div></div>
      <div class="row"><div class="stepper" id="vsQ"><button type="button" data-d="-1" aria-label="Meno">−</button><input type="number" inputmode="numeric" value="1" aria-label="Quantità"><button type="button" data-d="1" aria-label="Più">+</button></div>
        <button class="btn sale grow" data-op="sale" type="button">− Vendi</button><button class="btn load grow" data-op="load" type="button">+ Aggiungi</button></div>
      <div class="row wrap"><button class="btn sm" data-op="return" type="button">Reso</button><button class="btn sm" data-op="damage" type="button">Scarto</button><button class="btn sm" data-op="adjust" type="button">Rettifica</button><button class="btn sm" data-op="cart" type="button">Al carrello</button></div>
      <div class="card stack">
        <div class="codes"><canvas id="cBar" aria-label="Codice a barre"></canvas><canvas id="cQr" aria-label="QR code"></canvas></div>
        <div class="tiny muted">Codice <span class="mono">${esc(code)}</span>${v.sku ? ` · SKU <span class="mono">${esc(v.sku)}</span>` : ''}. Il QR contiene lo stesso codice: la pistola o la fotocamera leggono indifferentemente l'uno o l'altro.</div>
        <div class="two"><button class="btn sm" id="vsBar" type="button">${ICON.share}Codice a barre</button><button class="btn sm" id="vsQr" type="button">${ICON.share}QR code</button></div>
        <button class="btn sm" id="vsLbl" type="button">${ICON.tag}Etichetta PDF</button>
      </div>
      <div><div class="section-title" style="margin-bottom:12px">Movimenti</div>${moves.length ? `<div class="list">${moves.map(mvRow).join('')}</div>` : '<div class="muted small">Nessun movimento</div>'}</div>
    </div>`);
  const el = sh.el;
  drawCode(el.querySelector('#cBar'), code, 'bar').catch(() => {});
  drawCode(el.querySelector('#cQr'), code, 'qr').catch(() => {});
  const qi = el.querySelector('#vsQ input');
  el.querySelector('#vsQ').onclick = (e) => { if (e.target.dataset.d) qi.value = Math.max(1, (+qi.value || 1) + Number(e.target.dataset.d)); };
  $$('[data-op]', el).forEach((b) => {
    b.onclick = () => {
      const op = b.dataset.op;
      if (op === 'adjust') { sh.close(); return adjustSheet(pid, vid); }
      if (op === 'cart') { const cp = S.products.get(pid); addCart(cp, cp.variants.find((x) => x.id === vid), Math.max(1, +qi.value || 1)); toast('Aggiunto al carrello', 'ok'); return; }
      try {
        const r = stockOp(pid, vid, op, Math.max(1, +qi.value || 1));
        if (r) { UI.session.unshift(r.m.id); feedback(op === 'sale' || op === 'damage' ? 'ok' : 'add'); toast(`${TYPES[op]} registrato · ora ${r.v.qty}`, 'ok'); }
        sh.close(); if (openProductSheet) productSheet(pid); variantSheet(pid, vid); render();
      } catch (e) { feedback('err'); toast(esc(e.message), 'bad'); }
    };
  });
  bindUndo(el, () => { sh.close(); if (openProductSheet) productSheet(pid); variantSheet(pid, vid); });
  const safe = code.replace(/[^\w-]/g, '_');
  el.querySelector('#vsBar').onclick = async () => deliverFile(`barcode-${safe}.png`, await codePng(code, 'bar'), 'image/png');
  el.querySelector('#vsQr').onclick = async () => deliverFile(`qr-${safe}.png`, await codePng(code, 'qr'), 'image/png');
  el.querySelector('#vsLbl').onclick = () => labelsDialog([{ p, v }]);
}

/* ---------- modulo prodotto con opzioni e varianti ---------- */
function combos(options) {
  const opts = options.filter((o) => o.name.trim() && o.values.length);
  if (!opts.length) return [];
  return opts.reduce((acc, o) => acc.flatMap((a) => o.values.map((val) => [...a, val])), [[]]);
}
function editProduct(id, preset = {}) {
  const src = id ? S.products.get(id) : preset.from || null;
  if (id && !src) return;
  const base = src ? JSON.parse(JSON.stringify(src)) : { title: '', cat: '', vendor: '', notes: '', img: '', options: [], variants: [{ id: uid(), opts: [], qty: 0, price: 0, cost: 0, min: null, barcode: preset.barcode || '', sku: '', loc: '', img: '' }] };
  if (!id && src) { // duplicato
    base.id = undefined; base.title = src.title + ' (copia)'; base.handle = '';
    base.variants = base.variants.map((v) => ({ ...v, id: uid(), barcode: '', sku: '', qty: 0 }));
  }
  const D = {
    id, title: base.title, cat: base.cat, vendor: base.vendor, notes: base.notes, img: base.img, handle: base.handle || '', pub: !!base.pub, zone: base.zone || '',
    options: base.options.map((name, i) => ({ name, values: [...new Set(base.variants.map((v) => v.opts[i]).filter(Boolean))] })),
    variants: base.variants.map((v) => ({ ...v, isNew: !id, init: !id ? v.qty || 0 : 0 })),
    defPrice: base.variants[0]?.price || 0, defCost: base.variants[0]?.cost || 0,
  };
  if (!id) D.variants.forEach((v) => { v.init = 0; v.qty = 0; });
  const newImgs = new Set();
  let saved = false, dirty = false;
  const cats = [...new Set([...S.products.values()].map((p) => p.cat).filter(Boolean))];
  const vendors = [...new Set([...S.products.values()].map((p) => p.vendor).filter(Boolean))];

  const sh = sheet(`<div class="shead"><button class="iconbtn" data-close type="button" aria-label="Chiudi">${ICON.x}</button><h2>${id ? 'Modifica prodotto' : 'Nuovo prodotto'}</h2><button class="btn primary sm" id="fSave" type="button">Fatto</button></div>
    <div class="stack" id="fBody"></div>
    <datalist id="dlCats">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist><datalist id="dlVend">${vendors.map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`,
  { full: true,
    guard: () => {
      if (saved || !dirty) return true;
      confirmSheet('Uscire senza confermare?', 'Esci senza salvare', () => sh.close(false, true), { detail: 'Le modifiche a questo prodotto andranno perse.' });
      return false;
    },
    onClose: () => { if (!saved) newImgs.forEach((k) => { idbDel('images', k).catch(() => {}); S.pend.imgs.delete(k); const u = S.imgUrls.get(k); if (u) URL.revokeObjectURL(u); S.imgUrls.delete(k); }); } });
  const body = sh.el.querySelector('#fBody');
  body.addEventListener('input', () => { dirty = true; });
  body.addEventListener('click', (e) => { if (e.target.closest('button')) dirty = true; });

  async function choosePhoto(camera) {
    const f = await pickPhoto(camera); if (!f) return null;
    try { const b = await resizeImage(f, 1200, 0.84); const k = await putImage(b); newImgs.add(k); return k; }
    catch (e) { toast(esc(e.message), 'bad'); return null; }
  }

  function syncVariants() {
    const cs = combos(D.options);
    if (!cs.length) {
      // senza opzioni: un solo articolo
      if (D.variants.length !== 1 || D.variants[0].opts.length) {
        const keep = D.variants[0] || { id: uid(), qty: 0, isNew: true, init: 0 };
        D.variants = [{ ...keep, opts: [] }];
      }
      return;
    }
    const old = D.variants;
    const key = (o) => o.join('\u0001');
    const byKey = new Map(old.map((v) => [key(v.opts), v]));
    const wasSingle = old.length === 1 && !old[0].opts.filter(Boolean).length;
    D.variants = cs.map((opts, i) => {
      const hit = byKey.get(key(opts)) || (wasSingle && i === 0 ? old[0] : null)
        // stesso valore ma con un'opzione in più o in meno
        || old.find((v) => v.opts.length && opts.slice(0, v.opts.length).join('\u0001') === key(v.opts) && !cs.some((c) => key(c) === key(v.opts)))
        || old.find((v) => v.opts.length > opts.length && key(v.opts.slice(0, opts.length)) === key(opts));
      return hit ? { ...hit, opts } : { id: uid(), opts, qty: 0, init: 0, isNew: true, price: D.defPrice, cost: D.defCost, min: null, barcode: '', sku: '', loc: '', img: '' };
    });
    // evita che due combinazioni ereditino la stessa variante
    const seen = new Set();
    D.variants = D.variants.map((v) => { if (seen.has(v.id)) return { ...v, id: uid(), qty: 0, init: 0, isNew: true, barcode: '', sku: '' }; seen.add(v.id); return v; });
  }

  function variantFields(v, i, single) {
    return `<div class="two"><label class="field"><span>Prezzo di vendita</span><input data-vf="price" data-i="${i}" inputmode="decimal" value="${v.price ? v.price.toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></label>
        <label class="field"><span>Costo d'acquisto</span><input data-vf="cost" data-i="${i}" inputmode="decimal" value="${v.cost ? v.cost.toFixed(2).replace('.', ',') : ''}" placeholder="0,00"></label></div>
      <div class="two">${v.isNew ? `<label class="field"><span>Pezzi iniziali</span><input data-vf="init" data-i="${i}" type="number" inputmode="numeric" min="0" value="${v.init || ''}" placeholder="0"></label>`
        : `<div class="field"><span>Giacenza</span><div class="in" style="display:flex;align-items:center;height:46px;padding:0 12px;border:1px dashed var(--line2);border-radius:11px"><b class="num">${num(v.qty)}</b><span class="tiny muted" style="margin-left:8px">si cambia con carico o rettifica</span></div></div>`}
        <label class="field"><span>Scorta minima</span><input data-vf="min" data-i="${i}" type="number" inputmode="numeric" min="0" value="${v.min ?? ''}" placeholder="${toInt(S.cfg.min)}"></label></div>
      <label class="field"><span>Codice a barre</span><div class="with"><input class="mono" data-vf="barcode" data-i="${i}" value="${esc(v.barcode)}" placeholder="Vuoto = generato EAN-13" autocomplete="off" autocapitalize="off"><button class="iconbtn" data-scan="${i}" type="button" aria-label="Leggi con la fotocamera" style="height:46px;width:46px">${ICON.scan}</button></div></label>
      <div class="two"><label class="field"><span>SKU</span><input class="mono" data-vf="sku" data-i="${i}" value="${esc(v.sku)}" placeholder="Automatico" autocomplete="off" autocapitalize="characters"></label>
        <label class="field"><span>Posizione</span><input data-vf="loc" data-i="${i}" value="${esc(v.loc)}" placeholder="Es. A3, vetrina"></label></div>
      ${single ? '' : `<div class="row"><span class="small muted grow">Foto della variante</span>${v.img ? `<img class="thumb sm" src="${esc(imgSrc(v.img))}" alt="">` : ''}<button class="btn sm" data-vimg="${i}" type="button">${ICON.cam}${v.img ? 'Cambia' : 'Aggiungi'}</button>${v.img ? `<button class="btn sm ghost" data-vimgdel="${i}" type="button">Togli</button>` : ''}</div>`}`;
  }

  function draw(openIdx = new Set()) {
    const single = !D.options.length;
    body.innerHTML = `
      <div class="row" style="align-items:flex-start;gap:14px">
        ${D.img ? `<img class="thumb lg" src="${esc(imgSrc(D.img))}" alt="">` : `<span class="thumb lg">${ICON.img}</span>`}
        <div class="stack grow" style="gap:8px"><button class="btn sm" id="fCam" type="button">${ICON.cam}Scatta foto</button><button class="btn sm" id="fGal" type="button">Dalla galleria</button>${D.img ? '<button class="btn sm ghost danger" id="fImgDel" type="button">Togli foto</button>' : ''}</div>
      </div>
      <label class="field"><span>Nome del prodotto *</span><input id="fTitle" value="${esc(D.title)}" placeholder="Es. Bracciale con cuore" autocomplete="off"></label>
      <div class="two"><label class="field"><span>Categoria</span><input id="fCat" list="dlCats" value="${esc(D.cat)}" placeholder="Es. Bracciali" autocomplete="off"></label>
        <label class="field"><span>Marca / fornitore</span><input id="fVend" list="dlVend" value="${esc(D.vendor)}" autocomplete="off"></label></div>

      <div class="section-title">Varianti</div>
      <div class="optbox">
        <p class="small muted">Aggiungi un'opzione (es. <b>Colore cuore</b>) e i suoi valori (es. <b>Rosa</b>, <b>Bianco</b>): ogni combinazione diventa un articolo con la sua giacenza, il suo prezzo e il suo codice.</p>
        ${D.options.map((o, oi) => `<div class="stack" style="gap:8px">
          <div class="row"><input class="in grow" data-oname="${oi}" value="${esc(o.name)}" placeholder="${['Es. Colore', 'Es. Taglia', 'Es. Materiale'][oi]}" autocomplete="off"><button class="iconbtn" data-odel="${oi}" type="button" aria-label="Togli opzione">${ICON.trash}</button></div>
          <div class="taginput" data-otags="${oi}">${o.values.map((val, vi) => `<span class="tv">${esc(val)}<button type="button" data-vdel="${oi}:${vi}" aria-label="Togli ${esc(val)}">${ICON.x}</button></span>`).join('')}<input data-oval="${oi}" placeholder="Scrivi un valore e premi Invio" enterkeyhint="enter" autocomplete="off"></div></div>`).join('')}
        ${D.options.length < 3 ? `<button class="btn sm" id="fAddOpt" type="button">${ICON.plus}${D.options.length ? 'Aggiungi un\'altra opzione' : 'Aggiungi varianti (colore, taglia…)'}</button>` : ''}
      </div>

      ${single ? `<div class="stack">${variantFields(D.variants[0], 0, true)}</div>` : `
        <div class="row"><span class="small grow"><b>${D.variants.length}</b> articoli</span><button class="btn sm ghost" id="fBulk" type="button">Stesso prezzo a tutti</button></div>
        <div class="stack" style="gap:8px">${D.variants.map((v, i) => `<details class="vcard" data-vc="${i}" ${openIdx.has(i) ? 'open' : ''}><summary>${ICON.chev}${v.img ? `<img class="thumb sm" src="${esc(imgSrc(v.img))}" alt="">` : ''}<div class="grow"><b>${esc(vLabel(v))}</b><div class="tiny muted">${money(v.price)} · ${v.isNew ? (v.init ? v.init + ' pz iniziali' : 'nuova') : num(v.qty) + ' pz'}${v.barcode ? ' · ' + esc(v.barcode) : ''}</div></div>${v.isNew ? '<span class="tag load">nuova</span>' : ''}</summary>
          <div class="vbody">${variantFields(v, i, false)}</div></details>`).join('')}</div>`}

      <div class="section-title">Negozio online</div>
      <div class="optbox">
        <label class="toggle"><input type="checkbox" id="fPub" ${D.pub ? 'checked' : ''}><span>In vendita nel negozio online</span></label>
        <label class="field"><span>Dove si trova nel negozio</span><select id="fZone"><option value="">Automatico: ${esc(ZONE_BY_ID[zoneOf({ cat: D.cat, title: D.title })].name)}</option>${SHOP_ZONES.map((z) => `<option value="${z.id}" ${D.zone === z.id ? 'selected' : ''}>${esc(z.name)}</option>`).join('')}</select></label>
        <p class="tiny muted">I clienti vedono foto, nome, prezzo e le varianti disponibili, una volta sola: mai le quantità, i costi o le note.</p>
      </div>

      <label class="field"><span>Note</span><textarea id="fNotes" placeholder="Materiali, misure, note interne…">${esc(D.notes)}</textarea></label>
      <button class="btn primary xl block" id="fSave2" type="button">${id ? 'Conferma modifiche' : 'Crea prodotto'}</button>
      ${S.cfg.save === 'manual' ? '<p class="tiny muted center" style="margin-top:-4px">Dopo la conferma, ricorda di premere <b>Salva</b> in alto per scriverlo nell\'archivio.</p>' : ''}`;
    bind();
  }

  function readTop() {
    const g = (s) => body.querySelector(s);
    if (g('#fTitle')) { D.title = g('#fTitle').value; D.cat = g('#fCat').value; D.vendor = g('#fVend').value; D.notes = g('#fNotes').value; D.pub = g('#fPub').checked; D.zone = g('#fZone').value; }
  }
  const openSet = () => new Set($$('details.vcard[open]', body).map((d) => +d.dataset.vc));

  function bind() {
    body.querySelector('#fCam').onclick = async () => { readTop(); const k = await choosePhoto(true); if (k) { D.img = k; draw(openSet()); } };
    body.querySelector('#fGal').onclick = async () => { readTop(); const k = await choosePhoto(false); if (k) { D.img = k; draw(openSet()); } };
    body.querySelector('#fImgDel') && (body.querySelector('#fImgDel').onclick = () => { readTop(); D.img = ''; draw(openSet()); });
    ['#fTitle', '#fCat', '#fVend', '#fNotes'].forEach((s) => body.querySelector(s).addEventListener('input', readTop));
    ['#fPub', '#fZone'].forEach((s) => body.querySelector(s).addEventListener('change', () => { dirty = true; readTop(); }));
    $$('[data-vf]', body).forEach((inp) => inp.addEventListener('input', () => {
      const v = D.variants[+inp.dataset.i], f = inp.dataset.vf;
      if (f === 'price' || f === 'cost') v[f] = Math.max(0, toNum(inp.value));
      else if (f === 'init') v.init = Math.max(0, toInt(inp.value));
      else if (f === 'min') v.min = inp.value === '' ? null : Math.max(0, toInt(inp.value));
      else v[f] = inp.value.trim();
      if (f === 'price' && D.variants.length === 1) D.defPrice = v.price;
    }));
    $$('[data-vf="barcode"]', body).forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); }));
    $$('[data-scan]', body).forEach((b) => {
      b.onclick = async () => {
        readTop(); const i = +b.dataset.scan; const c = await scanOnce('Leggi il codice del prodotto');
        if (c) { D.variants[i].barcode = c.trim(); toast('Codice letto: ' + esc(c), 'ok'); draw(new Set([...openSet(), i])); }
      };
    });
    $$('[data-vimg]', body).forEach((b) => { b.onclick = async () => { readTop(); const i = +b.dataset.vimg; const k = await choosePhoto(true); if (k) { D.variants[i].img = k; draw(new Set([...openSet(), i])); } }; });
    $$('[data-vimgdel]', body).forEach((b) => { b.onclick = () => { readTop(); const i = +b.dataset.vimgdel; D.variants[i].img = ''; draw(new Set([...openSet(), i])); }; });
    // opzioni
    body.querySelector('#fAddOpt') && (body.querySelector('#fAddOpt').onclick = () => {
      readTop(); D.options.push({ name: '', values: [] }); draw(openSet());
      setTimeout(() => body.querySelector(`[data-oname="${D.options.length - 1}"]`)?.focus(), 50);
    });
    $$('[data-oname]', body).forEach((inp) => inp.addEventListener('input', () => { D.options[+inp.dataset.oname].name = inp.value; }));
    $$('[data-oname]', body).forEach((inp) => inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); body.querySelector(`[data-oval="${inp.dataset.oname}"]`)?.focus(); } }));
    $$('[data-odel]', body).forEach((b) => { b.onclick = () => { readTop(); D.options.splice(+b.dataset.odel, 1); syncVariants(); draw(); }; });
    $$('[data-vdel]', body).forEach((b) => {
      b.onclick = () => { readTop(); const [oi, vi] = b.dataset.vdel.split(':').map(Number); D.options[oi].values.splice(vi, 1); syncVariants(); draw(); };
    });
    $$('[data-oval]', body).forEach((inp) => {
      const add = () => {
        const parts = inp.value.split(',').map((x) => x.trim()).filter(Boolean); if (!parts.length) return;
        inp.value = ''; // evita una seconda aggiunta quando il campo perde il fuoco durante il ridisegno
        readTop(); const o = D.options[+inp.dataset.oval];
        if (!o.name.trim()) o.name = ['Colore', 'Taglia', 'Materiale'][+inp.dataset.oval] || 'Opzione';
        for (const x of parts) if (!o.values.some((y) => y.toLowerCase() === x.toLowerCase())) o.values.push(x);
        syncVariants(); draw();
        setTimeout(() => body.querySelector(`[data-oval="${inp.dataset.oval}"]`)?.focus(), 30);
      };
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); } });
      inp.addEventListener('blur', () => { if (inp.isConnected && inp.value.trim()) setTimeout(add, 0); });
    });
    $$('.taginput', body).forEach((t) => t.addEventListener('click', (e) => { if (e.target === t) t.querySelector('input').focus(); }));
    body.querySelector('#fBulk') && (body.querySelector('#fBulk').onclick = () => {
      readTop();
      const s2 = sheet(`<div class="shead"><h2>Stesso prezzo a tutti</h2>${xBtn}</div><div class="stack"><div class="two"><label class="field"><span>Prezzo</span><input id="bP" inputmode="decimal" placeholder="Lascia vuoto per non cambiare"></label><label class="field"><span>Costo</span><input id="bC" inputmode="decimal" placeholder="Lascia vuoto"></label></div><button class="btn primary xl" id="bOk" type="button">Applica a ${D.variants.length} articoli</button></div>`);
      s2.el.querySelector('#bOk').onclick = () => {
        const pv = s2.el.querySelector('#bP').value.trim(), cv = s2.el.querySelector('#bC').value.trim();
        D.variants.forEach((v) => { if (pv) v.price = Math.max(0, toNum(pv)); if (cv) v.cost = Math.max(0, toNum(cv)); });
        if (pv) D.defPrice = toNum(pv); if (cv) D.defCost = toNum(cv);
        s2.close(); draw(openSet());
      };
    });
    sh.el.querySelector('#fSave').onclick = () => submit();
    body.querySelector('#fSave2').onclick = () => submit();
  }

  function submit(confirmed) {
    readTop();
    // valori scritti ma non ancora confermati con Invio
    $$('[data-oval]', body).forEach((inp) => { if (inp.value.trim()) { const o = D.options[+inp.dataset.oval]; inp.value.split(',').map((x) => x.trim()).filter(Boolean).forEach((x) => { if (!o.values.includes(x)) o.values.push(x); }); } });
    D.options = D.options.filter((o) => o.name.trim() && o.values.length);
    syncVariants();
    if (!D.title.trim()) { toast('Scrivi il nome del prodotto', 'bad'); body.querySelector('#fTitle')?.focus(); return; }
    // codici: unici nel modulo e nell'archivio
    const pid = id || uid();
    const taken = new Set();
    for (const v of D.variants) {
      for (const f of ['barcode', 'sku']) {
        const c = (v[f] || '').trim(); if (!c) continue;
        const other = findCode(c);
        if ((other && other.p.id !== pid) || taken.has(c.toUpperCase())) { toast(`${f === 'sku' ? 'SKU' : 'Codice a barre'} “${esc(c)}” già usato${other && other.p.id !== pid ? ' da “' + esc(other.p.title) + '”' : ' in questo prodotto'}`, 'bad'); draw(); return; }
        taken.add(c.toUpperCase());
      }
    }
    const tk = new Set(), ts = new Set();
    D.variants.forEach((v) => { if (v.barcode) tk.add(v.barcode); if (v.sku) ts.add(v.sku); });
    const old = id ? S.products.get(id) : null;
    const lost = old ? old.variants.filter((ov) => ov.qty > 0 && !D.variants.some((v) => v.id === ov.id)) : [];
    if (lost.length && confirmed !== true) {
      confirmSheet(lost.length === 1 ? 'Togliere una variante con pezzi in magazzino?' : `Togliere ${lost.length} varianti con pezzi in magazzino?`, 'Togli e conferma', () => submit(true),
        { detail: lost.map((v) => `${esc(vLabel(v) || 'Articolo')}: ${v.qty} pz`).join(' · ') + '. Spariranno dal magazzino.' });
      return;
    }
    const variants = D.variants.map((v) => {
      const bc = v.barcode || newBarcode(tk); tk.add(bc);
      const sku = v.sku || newSku(ts); ts.add(sku);
      return { id: v.id, opts: v.opts, sku, barcode: bc, price: v.price || 0, cost: v.cost || 0, qty: v.isNew ? 0 : (old?.variants.find((x) => x.id === v.id)?.qty ?? v.qty), min: v.min, loc: v.loc || '', img: v.img || '' };
    });
    // immagini sostituite o tolte
    if (old) {
      if (old.img && old.img !== D.img) dropImage(old.img);
      for (const ov of old.variants) { const nv = variants.find((x) => x.id === ov.id); if (ov.img && (!nv || nv.img !== ov.img)) dropImage(ov.img); }
    }
    const np = normProduct({ ...(old || {}), id: pid, title: D.title.trim(), cat: D.cat.trim(), vendor: D.vendor.trim(), notes: D.notes.trim(), img: D.img, handle: D.handle, pub: D.pub, zone: D.zone,
      options: D.options.map((o) => o.name.trim()), variants, created: old?.created || Date.now() });
    saved = true;
    setProduct(np, `${id ? 'Modificato' : 'Nuovo prodotto'}: ${np.title}`);
    for (const v of D.variants) if (v.isNew && v.init > 0) { try { stockOp(pid, v.id, 'load', v.init, { note: 'Giacenza iniziale' }); } catch { /* */ } }
    sh.close(); feedback('add');
    toast(id ? 'Modifiche pronte da salvare' : `Prodotto creato · ${variants.length} ${variants.length === 1 ? 'articolo' : 'articoli'}`, 'ok');
    if (np.pub && !Pub.ready()) setTimeout(() => toast('Per far vedere i prodotti ai clienti collega il negozio online', '', { label: 'Collega', run: shopSetupSheet }), 1500);
    render();
    productSheet(pid);
  }

  if (!D.options.length && D.variants.length > 1) { // dati incoerenti: ricostruisci un'opzione
    D.options = [{ name: 'Variante', values: D.variants.map((v, i) => vLabel(v) || `Variante ${i + 1}`) }];
    D.variants.forEach((v, i) => { v.opts = [D.options[0].values[i]]; });
  }
  draw();
  if (!id) setTimeout(() => body.querySelector('#fTitle')?.focus(), 120);
}
