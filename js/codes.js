'use strict';
/* Codici a barre / QR e etichette in PDF. */

function codeOf(v) { return v.barcode || v.sku || v.id; }

async function drawCode(canvas, text, kind, scale) {
  await need('bwip');
  const bc = kind === 'qr' ? 'qrcode' : isEan13(text) ? 'ean13' : /^\d{8}$/.test(text) ? 'ean8' : 'code128';
  const base = { bcid: bc, text, backgroundcolor: 'FFFFFF', paddingwidth: bc === 'qrcode' ? 2 : 6, paddingheight: 3 };
  window.bwipjs.toCanvas(canvas, bc === 'qrcode' ? { ...base, scale: scale || 5, eclevel: 'M' }
    : { ...base, scale: scale || 3, height: 13, includetext: true, ...(bc === 'code128' ? { textxalign: 'center', textyoffset: 1 } : {}) });
  return canvas;
}
async function codePng(text, kind) {
  const c = await drawCode(document.createElement('canvas'), text, kind);
  return await new Promise((r) => c.toBlob(r, 'image/png'));
}

const LABEL_FORMATS = {
  'a4-3x8': { grid: { c: 3, r: 8, w: 70, h: 37, x: 0, y: 0.5 } },
  'a4-4x10': { grid: { c: 4, r: 10, w: 48.5, h: 25.4, x: 8, y: 21.5 } },
  'a4-5x13': { grid: { c: 5, r: 13, w: 38.1, h: 21.2, x: 9.75, y: 10.7 } },
  'r-50x30': { roll: [50, 30] },
  'r-40x25': { roll: [40, 25] },
  'r-62x29': { roll: [62, 29] },
  'r-30x20': { roll: [30, 20] },
};

async function makeLabelsPdf(entries, o) {
  await Promise.all([need('pdf'), need('bwip')]);
  const F = LABEL_FORMATS[o.fmt] || LABEL_FORMATS['a4-3x8'];
  const { jsPDF } = window.jspdf;
  const orient = (r) => (r[0] > r[1] ? 'landscape' : 'portrait');
  const doc = F.roll ? new jsPDF({ unit: 'mm', format: F.roll, orientation: orient(F.roll) }) : new jsPDF({ unit: 'mm', format: 'a4' });
  doc.setProperties({ title: 'Etichette', creator: 'Magazzino' });
  const cache = new Map();
  const img = async (code, kind) => {
    const k = kind + '|' + code;
    if (!cache.has(k)) { const c = await drawCode(document.createElement('canvas'), code, kind); cache.set(k, { url: c.toDataURL('image/png'), ar: c.width / c.height }); }
    return cache.get(k);
  };
  const fit = (im, maxW, maxH) => { let h = maxH, w = h * im.ar; if (w > maxW) { w = maxW; h = w / im.ar; } return [w, h]; };
  const all = entries.flatMap((e) => Array(Math.max(0, e.n)).fill(e));
  let i = 0;
  for (const { p, v } of all) {
    let x, y, w, h;
    if (F.roll) { if (i) doc.addPage(F.roll, orient(F.roll)); [x, y, w, h] = [0, 0, F.roll[0], F.roll[1]]; }
    else {
      const g = F.grid, per = g.c * g.r, k = i % per;
      if (i && !k) doc.addPage();
      x = g.x + (k % g.c) * g.w; y = g.y + Math.floor(k / g.c) * g.h; w = g.w; h = g.h;
    }
    const pad = Math.max(1.4, Math.min(3, h * 0.07));
    const tiny = h < 24;
    const fs = Math.max(5.5, Math.min(9, h / 4.2));
    const lh = fs * 0.36;
    let top = y + pad;
    doc.setTextColor(16, 18, 28);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(fs);
    const title = doc.splitTextToSize(p.title, w - pad * 2).slice(0, tiny ? 1 : 2);
    doc.text(title, x + w / 2, top + lh * 0.9, { align: 'center' }); top += title.length * lh + 0.3;
    const vl = vLabel(v);
    if (vl) { doc.setFont('helvetica', 'normal'); doc.setFontSize(fs * 0.88); doc.text(doc.splitTextToSize(vl, w - pad * 2)[0], x + w / 2, top + lh * 0.85, { align: 'center' }); top += lh * 0.95 + 0.3; }
    const footH = (o.price || o.store) ? fs * 0.42 + 0.8 : 0;
    const bottom = y + h - pad - footH;
    const code = codeOf(v);
    const avail = bottom - top - 0.4;
    if (o.code === 'both') {
      const qr = await img(code, 'qr'), bar = await img(code, 'bar');
      const [qw, qh] = fit(qr, (w - pad * 2) * 0.32, avail);
      const [bw, bh] = fit(bar, (w - pad * 2) - qw - 1.5, avail);
      const tot = bw + 1.5 + qw, sx = x + (w - tot) / 2;
      doc.addImage(bar.url, 'PNG', sx, top + (avail - bh) / 2, bw, bh);
      doc.addImage(qr.url, 'PNG', sx + bw + 1.5, top + (avail - qh) / 2, qw, qh);
    } else {
      const im = await img(code, o.code === 'qr' ? 'qr' : 'bar');
      const [iw, ih] = fit(im, w - pad * 2, avail);
      doc.addImage(im.url, 'PNG', x + (w - iw) / 2, top + (avail - ih) / 2, iw, ih);
    }
    if (footH) {
      const by = y + h - pad;
      if (o.price) {
        doc.setFont('helvetica', 'bold'); doc.setFontSize(fs * 1.12);
        doc.text(money(v.price).replace(/\u00a0/g, ' '), o.store ? x + w - pad : x + w / 2, by, { align: o.store ? 'right' : 'center' });
      }
      if (o.store && S.cfg.store) {
        doc.setFont('helvetica', 'normal'); doc.setFontSize(fs * 0.75); doc.setTextColor(90, 96, 114);
        doc.text(doc.splitTextToSize(S.cfg.store, w * (o.price ? 0.5 : 0.9))[0], o.price ? x + pad : x + w / 2, by, { align: o.price ? 'left' : 'center' });
      }
    }
    i++;
  }
  return doc.output('blob');
}
