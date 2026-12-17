'use strict';
/* Lettura di codici a barre e QR: fotocamera dal vivo, foto, lettore Bluetooth/USB. */

const ZX_FORMATS = () => { const F = ZXing.BarcodeFormat; return [F.EAN_13, F.EAN_8, F.UPC_A, F.UPC_E, F.CODE_128, F.CODE_39, F.CODE_93, F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX]; };
let zxReader = null, zxReaderHard = null;
function zxDecode(canvas, hard) {
  const Z = window.ZXing;
  let r = hard ? zxReaderHard : zxReader;
  if (!r) {
    r = new Z.MultiFormatReader();
    const h = new Map(); h.set(Z.DecodeHintType.POSSIBLE_FORMATS, ZX_FORMATS()); if (hard) h.set(Z.DecodeHintType.TRY_HARDER, true);
    r.setHints(h);
    if (hard) zxReaderHard = r; else zxReader = r;
  }
  try { return r.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)))).getText(); }
  catch { return null; } finally { r.reset(); }
}
let nativeDet;
async function nativeDetector() {
  if (nativeDet !== undefined) return nativeDet;
  nativeDet = null;
  if ('BarcodeDetector' in window) {
    try {
      const fm = await window.BarcodeDetector.getSupportedFormats();
      if (fm.includes('ean_13') || fm.includes('qr_code')) nativeDet = new window.BarcodeDetector({ formats: fm });
    } catch { /* non disponibile */ }
  }
  return nativeDet;
}

/* ---------- da una foto ---------- */
async function decodeImageFile(file) {
  const img = await loadImage(file);
  const det = await nativeDetector();
  if (det) { try { const r = await det.detect(img); if (r[0]?.rawValue) return r[0].rawValue; } catch { /* passa a ZXing */ } }
  await need('zxing');
  const W = img.width, H = img.height;
  for (const crop of [1, 0.55]) for (const max of [1100, 1700, 700]) for (const rot of [0, 1]) {
    const cw = W * crop, ch = H * crop, sx = (W - cw) / 2, sy = (H - ch) / 2;
    const k = Math.min(1, max / Math.max(cw, ch)), w = Math.round(cw * k), h = Math.round(ch * k);
    const c = document.createElement('canvas'); c.width = rot ? h : w; c.height = rot ? w : h;
    const x = c.getContext('2d', { willReadFrequently: true });
    if (rot) { x.translate(h, 0); x.rotate(Math.PI / 2); }
    x.drawImage(img, sx, sy, cw, ch, 0, 0, w, h);
    const t = zxDecode(c, true); if (t) return t;
    await sleep(0);
  }
  return null;
}

/* ---------- fotocamera dal vivo ---------- */
const Scanner = {
  stream: null, track: null, opts: null, busy: false, last: { code: '', at: 0 }, lastAny: 0, facing: 'environment', torch: false, raf: 0, canvas: null,

  async open(opts) {
    this.opts = { continuous: true, title: '', ...opts };
    const el = $('#scanner');
    el.hidden = false; document.body.style.overflow = 'hidden';
    $('#scanMode').textContent = this.opts.title || 'Scansione';
    $('#scanResult').innerHTML = ''; $('#scanResult').className = 'scanresult';
    $('#scanMsg').textContent = 'Avvio della fotocamera…';
    $('#scanFrame').classList.toggle('square', !!this.opts.square);
    Layers.open();
    need('zxing').catch(() => {});
    await this.start();
  },

  async start() {
    this.stopStream();
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      $('#scanMsg').innerHTML = 'Fotocamera dal vivo non disponibile qui.<br>Usa il pulsante foto a sinistra.'; return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: this.facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) {
      $('#scanMsg').innerHTML = e.name === 'NotAllowedError' ? 'Permesso fotocamera negato.<br>Abilitalo nelle impostazioni del browser oppure usa la foto.' : 'Fotocamera non disponibile.<br>Usa il pulsante foto a sinistra.';
      return;
    }
    if ($('#scanner').hidden) { this.stopStream(); return; }
    this.track = this.stream.getVideoTracks()[0];
    try { await this.track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }); } catch { /* non supportato */ }
    const caps = this.track.getCapabilities?.() || {};
    $('#scanTorch').hidden = !caps.torch; this.torch = false; $('#scanTorch').classList.remove('on');
    const v = $('#scanVideo'); v.srcObject = this.stream;
    try { await v.play(); } catch { /* autoplay */ }
    $('#scanMsg').textContent = 'Inquadra il codice a barre o il QR';
    this.loop();
  },

  loop() {
    cancelAnimationFrame(this.raf);
    let lastRun = 0;
    const tick = async (ts) => {
      if (!this.stream) return;
      this.raf = requestAnimationFrame(tick);
      if (this.busy || ts - lastRun < 110) return;
      lastRun = ts; this.busy = true;
      try { const code = await this.grab(); if (code) await this.hit(code); }
      catch { /* fotogramma saltato */ }
      this.busy = false;
    };
    this.raf = requestAnimationFrame(tick);
  },

  // ritaglia l'area del mirino dal video e prova a leggerla
  // a fotogrammi alterni: area del mirino, poi tutta l'immagine visibile (codice molto vicino o fuori dal mirino)
  async grab() {
    const v = $('#scanVideo'); const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) return null;
    this.flipFrame = !this.flipFrame;
    const er = v.getBoundingClientRect(), fr = this.flipFrame ? $('#scanFrame').getBoundingClientRect() : er;
    const sc = Math.max(er.width / vw, er.height / vh);
    const ox = (er.width - vw * sc) / 2, oy = (er.height - vh * sc) / 2;
    const pad = this.flipFrame ? 0.18 : 0;
    let sx = (fr.left - er.left - ox) / sc, sy = (fr.top - er.top - oy) / sc, sw = fr.width / sc, sh = fr.height / sc;
    sx -= sw * pad; sy -= sh * pad; sw *= 1 + pad * 2; sh *= 1 + pad * 2;
    sx = Math.max(0, sx); sy = Math.max(0, sy); sw = Math.min(vw - sx, sw); sh = Math.min(vh - sy, sh);
    const k = Math.min(1, 960 / sw, 1280 / sh);
    const c = this.canvas || (this.canvas = document.createElement('canvas'));
    c.width = Math.round(sw * k); c.height = Math.round(sh * k);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(v, sx, sy, sw, sh, 0, 0, c.width, c.height);
    const det = await nativeDetector();
    if (det) { const r = await det.detect(c); return r[0]?.rawValue || null; }
    if (!window.ZXing) return null;
    return zxDecode(c, false);
  },

  async hit(code) {
    const now = Date.now();
    // lo stesso codice viene riletto solo dopo che è uscito dall'inquadratura per almeno 1,5 s
    if (code === this.last.code && now - this.last.at < 1500) { this.last.at = now; return; }
    if (now - this.lastAny < 800) return;
    this.last = { code, at: now }; this.lastAny = now;
    const f = $('#scanFrame'); f.classList.add('hit'); setTimeout(() => f.classList.remove('hit'), 500);
    let res = null;
    try { res = await this.opts.onCode(code); } catch (e) { res = { ok: false, html: esc(e.message) }; feedback('err'); }
    if (!this.opts) return; // chiusa durante la lettura
    if (res?.html !== undefined) { const r = $('#scanResult'); r.innerHTML = res.html; r.className = 'scanresult ' + (res.ok === false ? 'bad' : 'ok'); }
    if (!this.opts.continuous || res?.close) this.close();
  },

  async photo() {
    // libera la fotocamera: su iPhone non può essere usata insieme allo scatto
    this.stopStream();
    const file = await pickPhoto(true);
    if ($('#scanner').hidden) return;
    if (!file) { this.start(); return; }
    $('#scanMsg').textContent = 'Lettura della foto…';
    try {
      const code = await decodeImageFile(file);
      if (!code) { feedback('err'); $('#scanMsg').textContent = 'Nessun codice nella foto: riprova più vicino e con più luce'; return; }
      this.last = { code: '', at: 0 }; this.lastAny = 0;
      $('#scanMsg').textContent = 'Inquadra il codice a barre o il QR';
      await this.hit(code);
    } catch (e) { $('#scanMsg').textContent = e.message; }
    if (!$('#scanner').hidden && !this.stream) this.start();
  },

  async toggleTorch() {
    if (!this.track) return;
    this.torch = !this.torch;
    try { await this.track.applyConstraints({ advanced: [{ torch: this.torch }] }); $('#scanTorch').classList.toggle('on', this.torch); } catch { this.torch = false; }
  },

  flip() { this.facing = this.facing === 'environment' ? 'user' : 'environment'; this.start(); },

  stopStream() {
    cancelAnimationFrame(this.raf);
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    this.stream = null; this.track = null;
    const v = $('#scanVideo'); if (v) v.srcObject = null;
  },

  close(fromPop) {
    if ($('#scanner').hidden) return;
    this.stopStream();
    $('#scanner').hidden = true;
    if (!sheetStack.length) document.body.style.overflow = '';
    const cb = this.opts?.onClose; this.opts = null;
    Layers.closed(fromPop);
    cb?.();
  },
};
$('#scanClose').onclick = () => Scanner.close();
$('#scanTorch').onclick = () => Scanner.toggleTorch();
$('#scanFlip').onclick = () => Scanner.flip();
$('#scanPhoto').onclick = () => Scanner.photo();
document.addEventListener('visibilitychange', () => { if (document.hidden && Scanner.stream) Scanner.close(); });

/* Lettura di un solo codice (per i moduli): fotocamera, si chiude da sola */
function scanOnce(title = 'Leggi il codice') {
  return new Promise((resolve) => {
    let got = null;
    Scanner.open({ title, continuous: false, onCode: async (c) => { got = c; feedback('ok'); return { close: true }; }, onClose: () => resolve(got) });
  });
}

/* ---------- lettore Bluetooth / USB (tastiera) fuori dai campi ---------- */
const Wedge = {
  onCode: null,
  init() {
    let buf = '', last = 0, fast = 0;
    document.addEventListener('keydown', (e) => {
      const t = e.target;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || e.ctrlKey || e.metaKey || e.altKey) { buf = ''; return; }
      const now = performance.now();
      if (now - last > 90) { buf = ''; fast = 0; }
      last = now;
      if (e.key === 'Enter' || e.key === 'Tab') {
        if (buf.length >= 3 && fast >= 3) { e.preventDefault(); this.onCode?.(buf); }
        buf = ''; return;
      }
      if (e.key.length === 1) { buf += e.key; fast++; }
    }, true);
  },
};
