'use strict';
/*
 * Blocco con PIN: protegge l'app da chi prende in mano il telefono.
 * Il PIN non viene salvato: si conserva solo una sua impronta (PBKDF2-SHA256 con sale casuale).
 * Dopo 5 tentativi sbagliati l'app attende sempre di più prima di accettarne altri.
 */
const Lock = {
  locked: false, entry: '', hiddenAt: 0, busy: false,
  enabled() { return !!(S.cfg.pin && S.cfg.pin.hash) && (typeof Auth === 'undefined' || Auth.logged()); },
  fails() { return toInt(pref('pinfails') || 0); },
  waitUntil() { return toInt(pref('pinwait') || 0); },

  show() {
    if (!this.enabled()) return;
    this.locked = true; this.entry = '';
    if (!$('#scanner').hidden) Scanner.close();
    document.activeElement?.blur?.();
    $('#lockTitle').textContent = S.cfg.store || 'Magazzino';
    this.keypadMode();
    $('#lock').hidden = false;
    this.draw();
  },
  hide() { this.locked = false; this.entry = ''; $('#lock').hidden = true; },

  keypadMode() {
    $('#keypad').hidden = false; $('#lockDots').hidden = false; $('#lockForgot').hidden = false;
    $('#lockBox .forgot')?.remove();
    this.message();
  },
  message(text) {
    const wait = this.waitUntil() - Date.now();
    $('#lockMsg').textContent = text || (wait > 0 ? `Troppi tentativi: riprova tra ${Math.ceil(wait / 1000)} s` : 'Inserisci il PIN');
    if (wait > 0 && !text) { clearTimeout(this.t); this.t = setTimeout(() => this.locked && this.message(), 1000); }
  },
  draw() {
    const n = Math.max(4, this.entry.length);
    $('#lockDots').innerHTML = Array.from({ length: n }, (_, i) => `<i class="${i < this.entry.length ? 'on' : ''}"></i>`).join('');
  },
  async key(k) {
    if (!this.locked || this.busy) return;
    if (this.waitUntil() > Date.now()) { this.message(); return; }
    if (k === 'del') this.entry = this.entry.slice(0, -1);
    else if (k === 'ok') { await this.check(); return; }
    else if (this.entry.length < 8) this.entry += k;
    this.draw();
    // con la lunghezza del PIN impostato prova da solo
    if (this.entry.length === (S.cfg.pin.len || 0)) await this.check();
  },
  async check() {
    if (this.entry.length < 4) { this.message('Il PIN ha almeno 4 cifre'); return; }
    this.busy = true;
    try {
      const h = await pinHash(this.entry, S.cfg.pin.salt, S.cfg.pin.it);
      if (h.hash === S.cfg.pin.hash) { pref('pinfails', '0'); pref('pinwait', '0'); this.hide(); feedback('ok'); return; }
      const f = this.fails() + 1; pref('pinfails', String(f));
      if (f >= 5) pref('pinwait', String(Date.now() + Math.min(600, 30 * 2 ** (f - 5)) * 1000));
      this.entry = ''; this.draw(); feedback('err');
      const d = $('#lockDots'); d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake');
      this.message(f >= 5 ? undefined : `PIN sbagliato${f >= 3 ? ` · ${5 - f} tentativi prima dell'attesa` : ''}`);
    } finally { this.busy = false; }
  },

  forgot() {
    $('#keypad').hidden = true; $('#lockDots').hidden = true; $('#lockForgot').hidden = true;
    $('#lockMsg').textContent = '';
    const box = document.createElement('div'); box.className = 'forgot stack'; box.style.width = '100%';
    box.innerHTML = `<p class="small">Il PIN non si può recuperare: è questo che impedisce agli altri di entrare.</p>
      <p class="small muted">Puoi cancellare il magazzino di questo telefono e ricominciare, poi ripristinare un backup con <b>Altro → Apri backup</b>.</p>
      <label class="field"><span>Per cancellare tutto scrivi CANCELLA</span><input id="fgTxt" autocomplete="off" autocapitalize="characters"></label>
      <button class="btn sale" id="fgWipe" type="button" disabled>Cancella tutto e ricomincia</button>
      <button class="btn ghost" id="fgBack" type="button">Torna al PIN</button>`;
    $('#lockBox').append(box);
    const t = box.querySelector('#fgTxt'), w = box.querySelector('#fgWipe');
    t.oninput = () => { w.disabled = t.value.trim().toUpperCase() !== 'CANCELLA'; };
    box.querySelector('#fgBack').onclick = () => this.keypadMode();
    w.onclick = async () => {
      await wipeAll(); await saveCfg({ pin: null }); pref('pinfails', '0'); pref('pinwait', '0');
      UI.session = []; UI.cart = []; UI.count.clear(); saveUiState();
      this.hide(); toast('Magazzino cancellato. Puoi ripristinare un backup da Altro.'); render();
    };
  },
};

$('#keypad').addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) Lock.key(b.dataset.k); });
$('#lockForgot').addEventListener('click', () => Lock.forgot());
document.addEventListener('keydown', (e) => {
  if (!Lock.locked || e.target.closest?.('.forgot')) return;
  e.stopImmediatePropagation(); // il lettore di codici non deve agire sotto il blocco
  // un lettore di codici "scrive" molto più veloce di una persona: quelle raffiche non contano come tentativi
  const now = performance.now(), gap = now - (Lock.lastKey || 0); Lock.lastKey = now;
  if (gap < 35) { Lock.burst = true; Lock.entry = ''; Lock.draw(); }
  else if (gap > 250) Lock.burst = false;
  if (Lock.burst) { e.preventDefault(); return; }
  if (/^\d$/.test(e.key)) { e.preventDefault(); Lock.key(e.key); }
  else if (e.key === 'Backspace') { e.preventDefault(); Lock.key('del'); }
  else if (e.key === 'Enter') { e.preventDefault(); Lock.key('ok'); }
}, true);

// blocco quando l'app va in secondo piano
document.addEventListener('visibilitychange', () => {
  if (!Lock.enabled()) return;
  if (document.hidden) {
    Lock.hiddenAt = Date.now();
    if (!toInt(S.cfg.lockAfter)) Lock.show(); // subito: nasconde i dati anche nell'anteprima delle app aperte
  } else if (!Lock.locked && Date.now() - Lock.hiddenAt >= toInt(S.cfg.lockAfter) * 60000) Lock.show();
});

/* ---------- impostazione del PIN ---------- */
function pinSheet() {
  const has = Lock.enabled();
  const pw = (id, label) => `<label class="field"><span>${label}</span><input id="${id}" type="password" inputmode="numeric" autocomplete="off" maxlength="8" pattern="[0-9]*"></label>`;
  const sh = sheet(`<div class="shead"><h2>${has ? 'PIN di blocco' : 'Imposta il PIN'}</h2>${xBtn}</div><div class="stack">
    <p class="muted small">Da 4 a 8 cifre. Servirà per aprire l'app su questo telefono. Se lo dimentichi non si può recuperare: tieni un backup aggiornato.</p>
    ${has ? pw('pOld', 'PIN attuale') : ''}${pw('pNew', has ? 'Nuovo PIN' : 'PIN')}${pw('pNew2', 'Ripeti il PIN')}
    <button class="btn primary xl" id="pOk" type="button">${has ? 'Cambia PIN' : 'Attiva il PIN'}</button>
    ${has ? '<button class="btn danger" id="pOff" type="button">Togli il PIN</button>' : ''}</div>`);
  const g = (id) => sh.el.querySelector('#' + id);
  setTimeout(() => (g('pOld') || g('pNew')).focus(), 100);
  const verifyOld = async () => {
    if (!has) return true;
    const h = await pinHash(g('pOld').value, S.cfg.pin.salt, S.cfg.pin.it);
    if (h.hash !== S.cfg.pin.hash) { feedback('err'); toast('Il PIN attuale non è corretto', 'bad'); return false; }
    return true;
  };
  g('pOk').onclick = async () => {
    const a = g('pNew').value, b = g('pNew2').value;
    if (!/^\d{4,8}$/.test(a)) { toast('Il PIN deve avere da 4 a 8 cifre', 'bad'); return; }
    if (a !== b) { toast('I due PIN non coincidono', 'bad'); return; }
    if (!(await verifyOld())) return;
    const h = await pinHash(a);
    await saveCfg({ pin: { ...h, len: a.length } });
    pref('pinfails', '0'); pref('pinwait', '0');
    sh.close(); feedback('add'); toast(has ? 'PIN cambiato' : 'PIN attivato: l\'app lo chiederà alla riapertura', 'ok'); renderAltro();
  };
  g('pOff') && (g('pOff').onclick = async () => {
    if (!(await verifyOld())) return;
    await saveCfg({ pin: null }); sh.close(); toast('PIN tolto'); renderAltro();
  });
}
$('#pinBtn').addEventListener('click', pinSheet);
$('#lockNow').addEventListener('click', () => { if (Lock.enabled()) Lock.show(); else pinSheet(); });
$('#sLockAfter').addEventListener('change', async (e) => { await saveCfg({ lockAfter: toInt(e.target.value) }); toast('Impostazione salvata', 'ok'); });
