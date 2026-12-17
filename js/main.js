'use strict';
/* Avvio, navigazione, offline. */

const VIEWS = { cassa: 'Cassa', prodotti: 'Prodotti', report: 'Report', storico: 'Storico', altro: 'Altro' };

function route() {
  const oh = /^#ordine=([\w-]+)$/.exec(location.hash);
  if (oh && typeof openOrder === 'function' && S.cfg) { history.replaceState(history.state, '', location.pathname + '#altro'); setTimeout(() => openOrder(oh[1]), 50); }
  const v = location.hash.slice(1);
  UI.view = VIEWS[v] ? v : 'cassa';
  Object.keys(VIEWS).forEach((k) => { $('#v-' + k).hidden = k !== UI.view; });
  $$('#tabs a').forEach((a) => (a.dataset.v === UI.view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  $('#viewName').textContent = VIEWS[UI.view];
  render();
  scrollTo(0, 0);
}
function render() {
  renderSaveState();
  if (UI.view === 'cassa') {
    renderModes(); renderSession();
    if (UI.current) { const p = S.products.get(UI.current.pid); if (p && p.variants.some((v) => v.id === UI.current.vid)) { if (!$('#current').firstChild) showCurrent(UI.current.pid, UI.current.vid); } else { $('#current').innerHTML = ''; UI.current = null; } }
  }
  if (UI.view === 'prodotti') renderProducts();
  if (UI.view === 'report') renderReport();
  if (UI.view === 'storico') renderMoves();
  if (UI.view === 'altro') renderAltro();
}
addEventListener('hashchange', route);
// foto non raggiungibili (es. link Shopify senza connessione): mostra il segnaposto
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName === 'IMG' && t.classList.contains('thumb')) { const s = document.createElement('span'); s.className = t.className; s.innerHTML = ICON.img; t.replaceWith(s); }
}, true);
addEventListener('store:change', () => {
  renderSaveState();
  // aggiorna l'elenco visibile senza perdere la posizione
  if (UI.view === 'prodotti') renderProducts();
  if (UI.view === 'storico') renderMoves();
  if (UI.view === 'cassa') { renderCart(); renderCount(); }
});

// lettore esterno: funziona da qualunque schermata
Wedge.onCode = async (code) => {
  if (Lock.locked || !$('#auth').hidden || !$('#scanner').hidden) return;
  const top = sheetStack[sheetStack.length - 1];
  if (top?.form) { feedback('err'); toast('Chiudi la scheda aperta prima di leggere un codice', 'bad'); return; }
  if (sheetStack.length) await closeAllSheets();
  if (UI.view !== 'cassa') location.hash = '#cassa';
  handleCode(code);
};

// la stessa app aperta in due schede dello stesso telefono: avvisa, perché le modifiche non salvate di una non si vedono nell'altra
try {
  const bc = new BroadcastChannel('magazzino');
  bc.onmessage = (e) => {
    if (e.data === 'hello') bc.postMessage('here');
    if (e.data === 'hello' || e.data === 'here') toast('L\'app è aperta anche in un\'altra scheda: usane una sola per non perdere modifiche', 'bad');
  };
  bc.postMessage('hello');
} catch { /* */ }

// prima di chiudere: avvisa se ci sono modifiche non salvate (restano comunque nella bozza)
addEventListener('beforeunload', (e) => { if (pendingCount()) { writeDraft(); e.preventDefault(); e.returnValue = ''; } });
// con il salvataggio automatico, uscendo dall'app si salva subito quello che manca
document.addEventListener('visibilitychange', () => { if (document.hidden && pendingCount()) { if (S.cfg.save === 'auto') commit().catch(() => writeDraft()); else writeDraft(); } });

async function boot() {
  // chi non ha fatto l'accesso va al negozio online (il gestionale si apre con ?accedi)
  let hasSid = false; try { hasSid = !!localStorage.getItem('mg_sid'); } catch { /* */ }
  // il link di un ordine del negozio online porta al gestionale anche senza accesso (si chiede la password)
  const orderHash = /^#ordine=([\w-]+)$/.exec(location.hash)?.[1] || '';
  if (!hasSid && !orderHash && !/[?&]accedi\b/.test(location.search)) { location.replace('negozio.html'); return; }
  UI.mode = MODES[pref('mode')] ? pref('mode') : 'sale';
  UI.instant = pref('instant') !== '0';
  const lf = pref('lfmt'), lc = pref('lcode'); if (lf) $('#lFmt').value = lf; if (lc) $('#lCode').value = lc;
  loadUiState();
  Wedge.init();
  try {
    await loadAll();
  } catch (e) {
    document.querySelector('main').innerHTML = `<div class="empty">${ICON.warn}<h2>Archivio non disponibile</h2><p class="muted">${esc(e.message)}</p><p class="small muted">Se usi la navigazione in incognito, apri l'app in una finestra normale.</p></div>`;
    return;
  }
  applyTheme();
  const how = await Auth.gate();
  if (/[?&]accedi\b/.test(location.search)) history.replaceState(history.state, '', location.pathname + location.hash);
  if (how === 'session' && Lock.enabled()) Lock.show();
  const restored = await applyDraft();
  if (orderHash) history.replaceState(history.state, '', location.pathname + '#altro');
  route();
  if (restored && S.cfg.save === 'auto') { await commit().catch(() => {}); render(); }
  else if (restored) toast(restored === 1 ? 'Ritrovata 1 modifica non salvata dall\'ultima volta' : `Ritrovate ${restored} modifiche non salvate dall'ultima volta`, '', { label: 'Rivedi', run: pendingSheet });
  // chiede al browser di non cancellare l'archivio quando manca spazio
  try { if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* */ }
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
  await ensureOwnerKey();
  schedulePublish(4000); // se il negozio online è rimasto indietro
  if (location.hash === '#collega') { location.hash = '#altro'; setTimeout(shopSetupSheet, 350); }
  if (orderHash) setTimeout(() => openOrder(orderHash), 350);
  // promemoria backup
  if (S.products.size && (!S.cfg.lastBackup || Date.now() - S.cfg.lastBackup > 14 * 864e5) && !sessionStorage.getItem('mg_bk')) {
    sessionStorage.setItem('mg_bk', '1');
    setTimeout(() => toast('Ricordati di fare un backup del magazzino', '', { label: 'Vai', run: () => { location.hash = '#altro'; } }), 2500);
  }
}
boot();
