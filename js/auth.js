'use strict';
/*
 * Accesso del proprietario: nome utente e password per entrare nel gestionale.
 * Chi non ha fatto l'accesso viene portato al negozio online (negozio.html).
 * La password non viene salvata: solo la sua impronta (PBKDF2-SHA256 con sale casuale).
 * Al primo accesso con le credenziali iniziali l'app obbliga a scegliere una password nuova.
 */
const Auth = {
  DEF_USER: 'eldra', DEF_PASS: 'root1',
  done: null,
  configured() { return !!(S.cfg.auth && S.cfg.auth.hash); },
  sid() { try { return localStorage.getItem('mg_sid') || ''; } catch { return ''; } },
  logged() { return this.configured() && !!this.sid() && this.sid() === S.cfg.auth.sid; },
  newSid() { const s = toB64(crypto.getRandomValues(new Uint8Array(18))); try { localStorage.setItem('mg_sid', s); } catch { /* */ } return s; },
  fails() { return toInt(pref('authfails') || 0); },
  waitUntil() { return toInt(pref('authwait') || 0); },

  // attende l'accesso; restituisce 'session' (già dentro) o 'fresh' (appena entrato)
  gate() {
    if (this.logged()) return Promise.resolve('session');
    return new Promise((resolve) => { this.done = resolve; this.form(); });
  },
  enter() {
    $('#auth').hidden = true; $('#auth').innerHTML = '';
    document.body.classList.remove('locked');
    const r = this.done; this.done = null; r?.('fresh');
  },
  frame(inner) {
    const a = $('#auth');
    a.innerHTML = `<div class="authbox">
      <div class="abrand"><div class="aw">${esc(SHOP_SIGN().name)}</div><div class="ac">${esc(SHOP_SIGN().city)}</div><div class="al"></div><div class="at">Area riservata</div></div>
      ${inner}
      <a class="btn ghost block" href="negozio.html">← Vai al negozio</a></div>`;
    a.hidden = false; document.body.classList.add('locked');
    bindShow(a);
    return a;
  },
  wait() { const w = this.waitUntil() - Date.now(); return w > 0 ? Math.ceil(w / 1000) : 0; },

  form() {
    const a = this.frame(`<form class="stack" id="auForm" autocomplete="on">
      <label class="field"><span>Nome utente</span><input id="auUser" autocomplete="username" autocapitalize="off" spellcheck="false" required></label>
      ${pwField('auPass', 'Password', 'current-password')}
      <div class="err" id="auErr"></div>
      <button class="btn primary xl block" id="auGo" type="submit">Entra</button>
      <button class="btn ghost sm" id="auForgot" type="button">Ho dimenticato la password</button></form>`);
    const err = a.querySelector('#auErr');
    setTimeout(() => a.querySelector('#auUser').focus(), 150);
    a.querySelector('#auForm').onsubmit = async (e) => {
      e.preventDefault();
      const w = this.wait(); if (w) { err.textContent = `Troppi tentativi: riprova tra ${w} s`; return; }
      const user = a.querySelector('#auUser').value.trim().toLowerCase(), pass = a.querySelector('#auPass').value;
      const go = a.querySelector('#auGo'); go.disabled = true; go.textContent = 'Verifico…';
      let ok = false, first = false;
      try {
        if (!this.configured()) { ok = user === this.DEF_USER && pass === this.DEF_PASS; first = ok; }
        else if (user === S.cfg.auth.user) ok = (await pinHash(pass, S.cfg.auth.salt, S.cfg.auth.it)).hash === S.cfg.auth.hash;
      } finally { go.disabled = false; go.textContent = 'Entra'; }
      if (!ok) {
        const f = this.fails() + 1; pref('authfails', String(f));
        if (f >= 5) pref('authwait', String(Date.now() + Math.min(600, 30 * 2 ** (f - 5)) * 1000));
        feedback('err'); a.querySelector('#auPass').value = '';
        err.textContent = f >= 5 ? `Troppi tentativi: riprova tra ${this.wait()} s` : 'Nome utente o password non corretti';
        return;
      }
      pref('authfails', '0'); pref('authwait', '0');
      if (first) { this.setup(); return; }
      this.newSid(); await saveCfg({ auth: { ...S.cfg.auth, sid: this.sid() } });
      this.enter();
    };
    a.querySelector('#auForgot').onclick = () => this.forgot();
  },

  // primo accesso: password nuova obbligatoria
  setup() {
    const a = this.frame(`<div class="stack">
      <div class="note small">Primo accesso: scegli la <b>tua</b> password. Quella iniziale la conoscono tutti, quindi da adesso non vale più.</div>
      <label class="field"><span>Nome utente</span><input id="suUser" value="${this.DEF_USER}" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
      ${pwField('suP1', 'Nuova password (almeno 6 caratteri)')}${pwField('suP2', 'Ripeti la password')}
      <div class="err" id="suErr"></div>
      <button class="btn primary xl block" id="suGo" type="button">Salva ed entra</button></div>`);
    const g = (id) => a.querySelector('#' + id);
    setTimeout(() => g('suP1').focus(), 150);
    g('suGo').onclick = async () => {
      const r = await this.save(g('suUser').value, g('suP1').value, g('suP2').value);
      if (r) { g('suErr').textContent = r; feedback('err'); return; }
      toast('Password impostata. Tienila al sicuro.', 'ok');
      this.enter();
    };
  },
  // salva nome utente e password; restituisce un messaggio d'errore o ''
  async save(user, p1, p2) {
    user = String(user || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,32}$/.test(user)) return 'Il nome utente: da 3 a 32 caratteri, solo lettere, numeri, punto, trattino';
    if (p1.length < 6) return 'La password deve avere almeno 6 caratteri';
    if (p1 !== p2) return 'Le due password non coincidono';
    if (p1 === this.DEF_PASS) return 'Scegli una password diversa da quella iniziale';
    const h = await pinHash(p1);
    await saveCfg({ auth: { user, ...h, sid: this.newSid() } });
    return '';
  },

  forgot() {
    const a = this.frame(`<div class="stack forgot">
      <p class="small">La password non si può recuperare: è questo che impedisce agli altri di entrare nel gestionale.</p>
      <p class="small muted">Puoi cancellare il magazzino di questo telefono e ricominciare con le credenziali iniziali, poi ripristinare un backup da <b>Altro → Apri backup</b>. Il negozio online non viene toccato.</p>
      <label class="field"><span>Per cancellare tutto scrivi CANCELLA</span><input id="fgTxt2" autocomplete="off" autocapitalize="characters"></label>
      <button class="btn sale" id="fgWipe2" type="button" disabled>Cancella tutto e ricomincia</button>
      <button class="btn" id="fgBack2" type="button">Torna all'accesso</button></div>`);
    const t = a.querySelector('#fgTxt2'), w = a.querySelector('#fgWipe2');
    t.oninput = () => { w.disabled = t.value.trim().toUpperCase() !== 'CANCELLA'; };
    a.querySelector('#fgBack2').onclick = () => this.form();
    w.onclick = async () => {
      await wipeAll(); await saveCfg({ auth: null, pin: null, gh: null, pubHash: '' });
      ['authfails', 'authwait', 'pinfails', 'pinwait'].forEach((k) => pref(k, '0'));
      try { localStorage.removeItem('mg_ui'); localStorage.removeItem('mg_sid'); } catch { /* */ }
      toast(`Magazzino cancellato. Entra con “${this.DEF_USER}” e la password iniziale.`);
      this.form();
    };
  },

  logout() {
    confirmSheet('Uscire dal gestionale?', 'Esci', async () => {
      if (pendingCount()) await commit().catch(() => writeDraft());
      try { localStorage.removeItem('mg_sid'); } catch { /* */ }
      await saveCfg({ auth: { ...S.cfg.auth, sid: '' } });
      location.replace('negozio.html');
    }, { danger: false, detail: 'Per rientrare servono nome utente e password.' });
  },
};

// insegna del negozio (anche per chi non ha ancora impostato nulla)
function SHOP_SIGN() {
  const s = S.cfg.shop || {};
  return { name: s.name || 'ELDRA', city: s.city || 'Milano', tagline: s.tagline || 'Bigiotteria · Incisioni · Accessori', by: s.by ?? 'by Luke4316', wa: s.wa || '' };
}

function credentialsSheet() {
  const sh = sheet(`<div class="shead"><h2>Nome utente e password</h2>${xBtn}</div><div class="stack">
    ${pwField('crOld', 'Password attuale', 'current-password')}
    <label class="field"><span>Nome utente</span><input id="crUser" value="${esc(S.cfg.auth?.user || '')}" autocomplete="username" autocapitalize="off" spellcheck="false"></label>
    ${pwField('crP1', 'Nuova password (almeno 6 caratteri)')}${pwField('crP2', 'Ripeti la nuova password')}
    <button class="btn primary xl" id="crOk" type="button">Salva</button>
    <p class="tiny muted">Per cambiare solo il nome utente, riscrivi la password attuale nei due campi della nuova.</p></div>`);
  const g = (id) => sh.el.querySelector('#' + id);
  bindShow(sh.el);
  g('crOk').onclick = async () => {
    const h = await pinHash(g('crOld').value, S.cfg.auth.salt, S.cfg.auth.it);
    if (h.hash !== S.cfg.auth.hash) { feedback('err'); toast('La password attuale non è corretta', 'bad'); return; }
    const r = await Auth.save(g('crUser').value, g('crP1').value, g('crP2').value);
    if (r) { feedback('err'); toast(esc(r), 'bad'); return; }
    sh.close(); feedback('add'); toast('Credenziali aggiornate', 'ok'); renderAltro();
  };
}
$('#credBtn').addEventListener('click', credentialsSheet);
$('#logoutBtn').addEventListener('click', () => Auth.logout());
