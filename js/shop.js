'use strict';
/*
 * Negozio online: il negozio in 2D, visto dall'alto. Il cliente muove un personaggio tra gli scaffali,
 * guarda i prodotti in vendita, li mette nel cestino e va alla cassa.
 * I prodotti arrivano da catalogo.json, pubblicato dal gestionale del proprietario.
 */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const IMG_SVG = '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/></svg>';
const X_SVG = '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const BACK_SVG = '<svg viewBox="0 0 24 24"><path d="m15 6-6 6 6 6"/></svg>';

/* ---------- mappa ---------- */
const T = 32, COLS = 12, ROWS = 18, WW = COLS * T, WH = ROWS * T;
const now = new Date();
const XMAS = now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() <= 6);
// zone: prodotti. cassa: pagamento. deco: solo arredo.
const F = [
  { id: 'staff', deco: true, x: 0, y: 2, w: 5, h: 2, lift: 0 },
  { id: 'pianta', deco: true, x: 5, y: 2, w: 1, h: 1, lift: 34 },
  { id: 'borse', zone: 'borse', x: 6, y: 2, w: 3, h: 1, lift: 32 },
  { id: 'orologi', zone: 'orologi', x: 0, y: 4, w: 3, h: 1, lift: 22 },
  { id: 'cassa', zone: 'cassa', x: 3, y: 4, w: 2, h: 1, lift: 22 },
  { id: 'portachiavi', zone: 'portachiavi', x: 10, y: 4, w: 1, h: 1, lift: 26 },
  { id: 'collane', zone: 'collane', x: 11, y: 5, w: 1, h: 4, lift: 8 },
  { id: 'uomo', zone: 'uomo', x: 0, y: 6, w: 1, h: 4, lift: 8 },
  { id: 'profumi', zone: 'profumi', x: 4, y: 7, w: 4, h: 2, lift: 12 },
  { id: 'occhiali', zone: 'occhiali', x: 11, y: 10, w: 1, h: 1, lift: 6 },
  { id: 'bracciali', zone: 'bracciali', x: 4, y: 11, w: 4, h: 2, lift: 12 },
  { id: 'gioielli', zone: 'gioielli', x: 11, y: 11, w: 1, h: 2, lift: 10 },
  { id: 'vetrina', zone: 'vetrina', x: 10, y: 14, w: 2, h: 2, lift: 40 },
  { id: 'pianta2', deco: true, x: 0, y: 14, w: 1, h: 1, lift: 34 },
];
F.forEach((o) => { o.X = o.x * T; o.Y = o.y * T; o.W = o.w * T; o.H = o.h * T; });
const DOOR = { x0: 5, x1: 6, y: 17 };
const grid = Array.from({ length: ROWS }, (_, y) => Array.from({ length: COLS }, () => (y < 2 || y >= 17 ? 1 : 0)));
for (const o of F) for (let y = o.y; y < o.y + o.h; y++) for (let x = o.x; x < o.x + o.w; x++) grid[y][x] = 1;
const free = (tx, ty) => tx >= 0 && ty >= 0 && tx < COLS && ty < ROWS && !grid[ty][tx];

/* ---------- stato ---------- */
const DEF_SHOP = { name: 'ELDRA', city: 'Milano', tagline: 'Bigiotteria · Incisioni · Accessori', by: 'by Luke4316', wa: '' };
let CAT = { items: [], shop: DEF_SHOP, cur: 'EUR' }, BYZ = {}, ITEM = new Map(), catLoaded = false;
const LOOKS = [['#1f2a44', '#2b2622'], ['#7a2e3b', '#3a2a1e'], ['#2f5d50', '#1d1a17'], ['#b5873a', '#4a3020'], ['#5b4b8a', '#2b2622'], ['#c4c0b8', '#6b4a2e']];
const me = { x: 6 * T, y: 17.4 * T, dir: 'up', phase: 0, path: [], target: null, look: LOOKS[Math.floor(Math.random() * LOOKS.length)], name: 'Tu' };
try { const l = JSON.parse(localStorage.getItem('eldra_look') || 'null'); if (Array.isArray(l)) me.look = l; else localStorage.setItem('eldra_look', JSON.stringify(me.look)); } catch { /* */ }
const clerk = { x: 2.4 * T, y: 3.35 * T, dir: 'down', phase: 0, look: ['#18171a', '#231c17'], beard: true };
const others = new Map(); // altri clienti collegati in questo momento
let atTill = false, liveSent = 0, liveMoving = false;
const lookIdx = () => Math.max(0, LOOKS.findIndex((l) => l[0] === me.look[0] && l[1] === me.look[1]));
let bubble = null, inside = false, keys = new Set();
let cart = []; try { cart = JSON.parse(localStorage.getItem('eldra_cart') || '[]'); } catch { cart = []; }

const money = (n) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: CAT.cur || 'EUR' }).format(n || 0);
const priceOf = (it) => { const ps = it.v.map((v) => v.p); const a = Math.min(...ps), b = Math.max(...ps); return a === b ? money(a) : 'da ' + money(a); };
const vLab = (it, v) => (v.o || []).filter(Boolean).join(' · ');

/* ---------- canvas ---------- */
const cv = $('#cv'), cx = cv.getContext('2d');
let scale = 1, ox = 0, oy = 0, dpr = 1, floorCache = null, dirty = true;
function resize() {
  dpr = Math.min(3, window.devicePixelRatio || 1);
  const w = innerWidth, h = innerHeight;
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const top = 64, bottom = 10;
  scale = Math.min(w / WW, (h - top - bottom) / WH);
  ox = (w - WW * scale) / 2; oy = top + Math.max(0, (h - top - bottom - WH * scale) / 2);
  floorCache = null; dirty = true;
}
addEventListener('resize', resize);

// numeri casuali ripetibili (stesso aspetto a ogni apertura)
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
function box(c, x, y, w, h, r, fill, stroke) { rr(c, x, y, w, h, r); c.fillStyle = fill; c.fill(); if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); } }
function shadow(c, x, y, w, h) { c.fillStyle = 'rgba(60,45,25,.10)'; c.beginPath(); c.ellipse(x + w / 2, y + h - 2, w / 2 + 3, Math.max(5, h * 0.18), 0, 0, Math.PI * 2); c.fill(); }
function slats(c, x, y, w, h, light = '#a27c55', dark = '#3a2a1d', step = 5) {
  c.fillStyle = dark; c.fillRect(x, y, w, h);
  c.fillStyle = light; for (let i = x + 1; i < x + w; i += step) c.fillRect(i, y, step - 2, h);
}

function drawStatic(c) {
  // pavimento in legno chiaro
  c.fillStyle = '#dcd8d1'; c.fillRect(0, 2 * T, WW, 15 * T);
  const r = rng(7);
  for (let y = 2 * T; y < 17 * T; y += 12) {
    let x = -Math.floor(r() * 60);
    while (x < WW) {
      const len = 70 + r() * 70, sh = 214 + Math.floor(r() * 14);
      c.fillStyle = `rgb(${sh},${sh - 3},${sh - 9})`; c.fillRect(x + 1, y + 1, len - 1, 11);
      c.fillStyle = 'rgba(120,110,95,.10)'; for (let k = 0; k < 3; k++) c.fillRect(x + 6 + r() * (len - 12), y + 3 + r() * 6, 10 + r() * 22, 1);
      x += len;
    }
  }
  // luce dal soffitto
  const g = c.createRadialGradient(WW / 2, 8 * T, 20, WW / 2, 8 * T, 9 * T); g.addColorStop(0, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(0, 2 * T, WW, 15 * T);
  // parete di fondo
  c.fillStyle = '#f5f3ef'; c.fillRect(5 * T, 0, 7 * T, 2 * T);
  slats(c, 2 * T, 0, 3 * T, 2 * T);
  c.fillStyle = '#eeece8'; c.fillRect(0, 0, 2 * T, 2 * T);
  c.strokeStyle = '#d6d3cd'; c.lineWidth = 1; for (let x = 21; x < 2 * T; x += 21) { c.beginPath(); c.moveTo(x + .5, 2); c.lineTo(x + .5, 2 * T); c.stroke(); }
  c.fillStyle = '#b9b4ab'; c.fillRect(2 * T - 18, 30, 2, 18); c.fillRect(2 * T - 39, 30, 2, 18);
  c.fillStyle = '#2b2620'; c.fillRect(0, 0, WW, 4);
  c.fillStyle = '#cfcac2'; c.fillRect(0, 2 * T - 3, WW, 3);
  // porta "vietato entrare"
  box(c, WW - 50, 8, 40, 2 * T - 10, 2, '#dfe1e3', '#c2c5c9'); box(c, WW - 39, 24, 18, 7, 1, '#fff', '#c9c9c9');
  c.fillStyle = '#c8283a'; c.beginPath(); c.arc(WW - 36, 27.5, 2, 0, 7); c.fill();
  // orologio da parete
  const ckx = 9.8 * T, cky = 30;
  c.fillStyle = '#1e1c1a'; c.beginPath(); c.arc(ckx, cky, 13, 0, 7); c.fill();
  c.strokeStyle = '#c7a55a'; c.lineWidth = 1.5; c.beginPath(); c.arc(ckx, cky, 9.5, 0, 7); c.stroke();
  c.beginPath(); c.moveTo(ckx, cky); c.lineTo(ckx + 5, cky - 4); c.moveTo(ckx, cky); c.lineTo(ckx - 1, cky - 8); c.stroke();
  // insegna sul fondo
  c.fillStyle = '#2c2721'; c.font = '600 15px Cormorant, Georgia, serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  c.fillText((CAT.shop?.name || 'ELDRA').toUpperCase().split('').join(' '), 7.5 * T, 14);
  // cartello "non si fa credito"
  const sx = 3.85 * T - 46; box(c, sx, 10, 46, 22, 2, '#fff', '#222'); c.fillStyle = '#111'; c.font = '800 6.5px Inter, sans-serif';
  c.fillText('NON SI FA', sx + 23, 17.5); c.fillText('CREDITO', sx + 23, 25.5);
  // pareti laterali
  c.fillStyle = '#c9c4bb'; c.fillRect(0, 2 * T, 3, 15 * T); c.fillRect(WW - 3, 2 * T, 3, 15 * T);
  // facciata: vetrina e porta
  c.fillStyle = '#26231f'; c.fillRect(0, 17 * T, WW, T);
  const glass = (x, w) => { const gg = c.createLinearGradient(x, 17 * T, x + w, 18 * T); gg.addColorStop(0, '#3c4550'); gg.addColorStop(.5, '#59636e'); gg.addColorStop(1, '#353d47'); c.fillStyle = gg; c.fillRect(x, 17 * T + 6, w, T - 12); };
  glass(6, 5 * T - 14); glass(7 * T + 8, 5 * T - 14);
  c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(30, 17 * T + 8, 3, T - 16); c.fillRect(8 * T, 17 * T + 8, 3, T - 16);
  // zerbino
  c.fillStyle = '#2f2f2f'; c.fillRect(DOOR.x0 * T + 4, 16.55 * T, 2 * T - 8, 0.45 * T);
  c.fillStyle = '#3b3b3b'; for (let x = DOOR.x0 * T + 7; x < (DOOR.x1 + 1) * T - 6; x += 4) c.fillRect(x, 16.55 * T + 3, 2, 0.45 * T - 6);
  c.fillStyle = '#e9e4da'; c.fillRect(DOOR.x0 * T, 17 * T, 2 * T, T);
  c.fillStyle = '#dcd5c8'; c.fillRect(DOOR.x0 * T, 17 * T + 18, 2 * T, 2);
  // insegna luminosa nella vetrina
  { box(c, 9.2 * T, 17 * T + 9, 34, 14, 2, '#141018'); c.fillStyle = '#ff8be6'; c.font = '800 8px Inter, sans-serif'; c.fillText('SALE', 9.2 * T + 17, 17 * T + 16.5); c.strokeStyle = 'rgba(160,80,255,.85)'; c.lineWidth = 1.2; rr(c, 9.2 * T + .5, 17 * T + 9.5, 33, 13, 2); c.stroke(); }
}

/* ---------- arredi ---------- */
const BAG = ['#3b2418', '#5b1f2a', '#1d1b1a', '#6b4a2e', '#8a6b4c'];
function bag(c, x, y, w, h, col) {
  c.strokeStyle = col; c.lineWidth = 1.6; c.beginPath(); c.arc(x + w / 2, y + 1, w * 0.28, Math.PI, 0); c.stroke();
  box(c, x, y, w, h, 3, col); c.fillStyle = 'rgba(255,255,255,.18)'; c.fillRect(x + 2, y + 2, w - 4, 2);
  c.fillStyle = '#c9a85a'; c.fillRect(x + w / 2 - 1.5, y + h * 0.35, 3, 3);
}
function bust(c, x, y, s = 1, col = '#f6f2ea', chain = '#c9a85a') {
  c.fillStyle = col; c.beginPath(); c.moveTo(x - 7 * s, y + 8 * s); c.quadraticCurveTo(x - 6 * s, y - 1 * s, x - 2.5 * s, y - 2 * s); c.lineTo(x - 2 * s, y - 9 * s); c.lineTo(x + 2 * s, y - 9 * s); c.lineTo(x + 2.5 * s, y - 2 * s); c.quadraticCurveTo(x + 6 * s, y - 1 * s, x + 7 * s, y + 8 * s); c.closePath(); c.fill();
  c.strokeStyle = 'rgba(0,0,0,.08)'; c.lineWidth = 1; c.stroke();
  c.strokeStyle = chain; c.lineWidth = 1.2 * s; c.beginPath(); c.arc(x, y - 3 * s, 4 * s, 0.15 * Math.PI, 0.85 * Math.PI); c.stroke();
  c.fillStyle = chain; c.beginPath(); c.arc(x, y + 1.5 * s, 1.3 * s, 0, 7); c.fill();
}
function tinsel(c, x0, y0, x1, y1) {
  if (!XMAS) return;
  const n = Math.max(4, Math.hypot(x1 - x0, y1 - y0) / 4);
  for (let i = 0; i <= n; i++) { const t = i / n; const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t + Math.sin(t * Math.PI * 3) * 2; c.fillStyle = i % 2 ? '#e8c55a' : '#c99a2e'; c.beginPath(); c.arc(x, y, 2.2, 0, 7); c.fill(); }
}
function santaHat(c, x, y, s = 1) {
  if (!XMAS) return;
  c.fillStyle = '#c62a2a'; c.beginPath(); c.moveTo(x - 7 * s, y); c.quadraticCurveTo(x - 2 * s, y - 15 * s, x + 6 * s, y - 13 * s); c.quadraticCurveTo(x + 4 * s, y - 6 * s, x + 7 * s, y); c.closePath(); c.fill();
  box(c, x - 8 * s, y - 2 * s, 16 * s, 4 * s, 2 * s, '#fafafa'); c.fillStyle = '#fafafa'; c.beginPath(); c.arc(x + 6 * s, y - 13 * s, 2.4 * s, 0, 7); c.fill();
}
function plant(c, x, y, w) {
  box(c, x + w / 2 - 8, y - 12, 16, 13, 3, '#d8b54c'); c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + w / 2 - 6, y - 10, 3, 9);
  const r = rng(x * 7 + y);
  for (let i = 0; i < 14; i++) {
    const a = -Math.PI / 2 + (r() - 0.5) * 2.6, l = 12 + r() * 16;
    c.strokeStyle = i % 3 ? '#3f7a3a' : '#5c9a48'; c.lineWidth = 3; c.lineCap = 'round';
    c.beginPath(); c.moveTo(x + w / 2, y - 12); c.quadraticCurveTo(x + w / 2 + Math.cos(a) * l * 0.4, y - 12 + Math.sin(a) * l * 0.9, x + w / 2 + Math.cos(a) * l, y - 12 + Math.sin(a) * l); c.stroke();
  }
}
const glassTop = (c, x, y, w, h) => {
  box(c, x, y, w, h, 3, 'rgba(214,235,238,.55)', 'rgba(150,175,180,.9)');
  c.fillStyle = 'rgba(255,255,255,.5)'; c.fillRect(x + 4, y + 3, w * 0.4, 2);
};

const DRAW = {
  borse(c, o) {
    const x = o.X + 2, y = o.Y - o.lift, w = o.W - 4, h = o.H + o.lift - 4;
    shadow(c, o.X, o.Y + 4, o.W, o.H - 4);
    const cols = 3, rows = 2, cw = w / cols, ch = h / rows;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const bx = x + i * cw + 1, by = y + j * ch + 1;
      box(c, bx, by, cw - 2, ch - 2, 2, '#fbfbfa', '#dcdad6');
      box(c, bx + 3, by + 3, cw - 8, ch - 8, 1, (i + j) % 2 ? '#47703f' : '#3c6436');
      bag(c, bx + 6, by + ch * 0.38, cw - 14, ch * 0.42, BAG[(i * 2 + j) % BAG.length]);
    }
  },
  pianta(c, o) { plant(c, o.X, o.Y + o.H - 4, o.W); },
  pianta2(c, o) { plant(c, o.X, o.Y + o.H - 4, o.W); },
  staff(c, o) {
    // vetrinetta dei profumi illuminata
    const x = o.X + o.W - 30, y = o.Y - 26;
    box(c, x, y, 26, 54, 3, '#1d1c1c'); box(c, x + 3, y + 3, 20, 46, 2, 'rgba(255,248,225,.85)');
    for (let r = 0; r < 4; r++) for (let k = 0; k < 2; k++) { box(c, x + 6 + k * 9, y + 7 + r * 11, 6, 8, 1, ['#d6b86a', '#7a1f2d', '#e9e2cf', '#2a2a2a'][(r + k) % 4]); }
    // mobili bianchi a sinistra
    box(c, o.X + 2, o.Y - 10, 2 * T - 4, 2 * T + 4, 3, '#efede9', '#d9d6d0');
    // albero di Natale sul bancone posteriore
    if (XMAS) { c.fillStyle = '#2f6b3a'; c.beginPath(); c.moveTo(3.4 * T, o.Y + 6); c.lineTo(3.4 * T - 7, o.Y + 22); c.lineTo(3.4 * T + 7, o.Y + 22); c.fill(); c.fillStyle = '#e0b54a'; c.beginPath(); c.arc(3.4 * T, o.Y + 5, 2, 0, 7); c.fill(); }
  },
  cassa(c, o) { counter(c, o, true); },
  orologi(c, o) { counter(c, o, false); },
  portachiavi(c, o) {
    const x = o.X + 3, y = o.Y + 2;
    shadow(c, o.X, o.Y + 6, o.W, o.H - 6);
    box(c, x, y + 8, o.W - 6, o.H - 10, 2, '#f8f8f6', '#d9d7d2');
    box(c, x + 9, y - 22, 9, 32, 2, '#a7a39c');
    const col = ['#e7a9c4', '#9aa0a6', '#f4f1ea', '#6fa7a2', '#c9b59a', '#d98bb0'];
    for (let i = 0; i < 6; i++) {
      const bx = x + 4 + (i % 3) * 8, by = y - 16 + Math.floor(i / 3) * 14;
      c.fillStyle = col[i]; c.beginPath(); c.arc(bx, by + 4, 4.2, 0, 7); c.fill();
      c.beginPath(); c.ellipse(bx - 1.6, by - 2, 1.3, 3, -0.2, 0, 7); c.fill(); c.beginPath(); c.ellipse(bx + 1.6, by - 2, 1.3, 3, 0.2, 0, 7); c.fill();
    }
  },
  collane(c, o) { wallShelf(c, o, 'right', false); },
  uomo(c, o) { wallShelf(c, o, 'left', true); },
  profumi(c, o) {
    table(c, o);
    const r = rng(11);
    const cols = ['#161414', '#e8e1d0', '#6e1d29', '#d7c79a', '#2b2b2b'];
    for (let i = 0; i < 9; i++) {
      const x = o.X + 16 + i * 11.5, y = o.Y + 10 + (i % 2) * 18;
      if (i % 3 === 0) { box(c, x - 4, y - 6, 11, 14, 1.5, cols[Math.floor(r() * cols.length)]); if (i % 2) { c.strokeStyle = 'rgba(255,255,255,.45)'; c.lineWidth = 1; for (let k = 0; k < 3; k++) { c.beginPath(); c.moveTo(x - 3, y - 3 + k * 4); c.lineTo(x + 6, y - 5 + k * 4); c.stroke(); } } }
      else { box(c, x - 3, y - 4, 8, 10, 2, 'rgba(245,240,225,.9)', 'rgba(160,150,120,.8)'); box(c, x - 1, y - 7, 4, 3, 1, '#c9a85a'); c.fillStyle = 'rgba(214,170,70,.5)'; c.fillRect(x - 2, y + 1, 6, 4); }
    }
    bust(c, o.X + o.W - 14, o.Y + 22, 1.1);
    santaHat(c, o.X + 30, o.Y + 4, 1); santaHat(c, o.X + o.W - 40, o.Y + 6, 0.9);
  },
  bracciali(c, o) {
    table(c, o);
    const trays = [[o.X + 8, o.Y + 8, 34, 44, '#d2b48c'], [o.X + 46, o.Y + 10, 34, 42, '#b9b6b1'], [o.X + 84, o.Y + 8, 36, 44, '#d2b48c']];
    for (const [x, y, w, h, fr] of trays) {
      box(c, x, y, w, h, 2, fr);
      for (let r = 0; r < 4; r++) {
        box(c, x + 2, y + 3 + r * 10, w - 4, 8, 3, fr === '#d2b48c' ? '#efe4d1' : '#d9d7d4');
        for (let k = 0; k < 3; k++) { c.strokeStyle = (r + k) % 3 ? '#a9adb3' : '#c9a85a'; c.lineWidth = 1.1; c.beginPath(); c.ellipse(x + 7 + k * ((w - 10) / 3), y + 7 + r * 10, 3.5, 2, 0, 0, 7); c.stroke(); }
      }
    }
  },
  occhiali(c, o) {
    box(c, o.X + o.W - 26, o.Y + 1, 24, o.H - 2, 2, '#c9a27a', '#a98258');
    for (let r = 0; r < 4; r++) for (let k = 0; k < 2; k++) {
      const x = o.X + o.W - 21 + k * 11, y = o.Y + 6 + r * 7;
      c.fillStyle = '#1b1a19'; c.beginPath(); c.ellipse(x - 2.2, y, 2.3, 2, 0, 0, 7); c.ellipse(x + 2.2, y, 2.3, 2, 0, 0, 7); c.fill();
    }
  },
  gioielli(c, o) {
    const x = o.X + o.W - 28, y = o.Y - 6, w = 26, h = o.H + 2;
    box(c, x, y, w, h, 2, 'rgba(226,240,243,.85)', '#9fb3b7');
    box(c, x + 2, y + 2, w - 4, 8, 1, '#151515'); c.fillStyle = '#eee'; c.font = '700 5px Inter'; c.textAlign = 'center'; c.fillText('E D A', x + w / 2, y + 6.5);
    for (let r = 0; r < 4; r++) {
      const sy = y + 16 + r * 13; c.fillStyle = 'rgba(255,255,255,.7)'; c.fillRect(x + 2, sy + 6, w - 4, 1.5);
      for (let k = 0; k < 3; k++) { c.fillStyle = ['#b8232f', '#c9a85a', '#f4f1ea', '#d6d6d6'][(r + k) % 4]; c.beginPath(); c.arc(x + 7 + k * 6.5, sy + 2, 2.2, 0, 7); c.fill(); }
    }
    c.fillStyle = 'rgba(255,255,255,.35)'; c.fillRect(x + 4, y + 12, 2, h - 16);
  },
  vetrina(c, o) {
    const x = o.X + 3, y = o.Y - o.lift + 4, w = o.W - 8, h = o.H + o.lift - 8;
    shadow(c, o.X, o.Y + 6, o.W, o.H - 6);
    const cw = w / 2, ch = h / 3;
    for (let i = 0; i < 2; i++) for (let j = 0; j < 3; j++) {
      const bx = x + i * cw, by = y + j * ch;
      box(c, bx + 1, by + 1, cw - 2, ch - 2, 2, '#fbfbfa', '#dcdad6');
      if ((i + j) % 3 === 0) bag(c, bx + 7, by + ch * 0.35, cw - 14, ch * 0.45, BAG[(i + j * 2) % BAG.length]);
      else bust(c, bx + cw / 2, by + ch * 0.62, 0.85);
    }
    tinsel(c, x + w + 1, y + 6, x + w + 1, y + h - 6);
    // lucine
    const t = performance.now() / 600;
    for (let i = 0; i < 9; i++) { const a = 0.4 + 0.6 * Math.abs(Math.sin(t + i * 1.7)); c.fillStyle = `rgba(255,226,150,${a})`; c.beginPath(); c.arc(x - 1, y + 6 + i * (h - 12) / 8, 1.6, 0, 7); c.fill(); }
  },
};
function counter(c, o, isCassa) {
  const x = o.X, y = o.Y - o.lift, w = o.W, h = o.H + o.lift;
  c.fillStyle = 'rgba(60,45,25,.12)'; c.fillRect(x, o.Y + o.H - 2, w, 5);
  slats(c, x, y + 16, w, h - 16);
  box(c, x - 1, y, w + 2, 12, 2, '#f7f7f5', '#dedcd8');
  c.fillStyle = '#e6e3de'; c.fillRect(x - 1, y + 11, w + 2, 5);
  if (isCassa) {
    box(c, x + w - 34, y - 12, 24, 16, 3, '#f2f2f0', '#c9c9c9'); box(c, x + w - 25, y - 9, 12, 6, 1, '#7d8a94'); box(c, x + w - 47, y - 6, 9, 11, 2, '#2a2a2a');
    box(c, x + 6, y + 18, w - 12, 12, 2, 'rgba(255,240,200,.9)');
  } else {
    for (let i = 0; i < 2; i++) {
      const vx = x + 6 + i * (w - 12) / 2, vw = (w - 12) / 2 - 4;
      box(c, vx, y + 17, vw, 14, 2, 'rgba(255,238,190,.95)', '#d9cba6');
      for (let k = 0; k < 4; k++) { c.fillStyle = ['#c9a85a', '#3a5ea8', '#b8232f', '#cfd3d6'][(k + i) % 4]; c.beginPath(); c.arc(vx + 6 + k * (vw - 10) / 3, y + 24, 2.6, 0, 7); c.fill(); c.strokeStyle = '#8b8b8b'; c.lineWidth = .8; c.stroke(); }
    }
    // espositore orecchini sul piano
    c.strokeStyle = '#c9a85a'; c.lineWidth = 1.3; c.strokeRect(x + 12, y - 14, 18, 14);
    for (let k = 0; k < 4; k++) { c.fillStyle = '#d9d9d9'; c.beginPath(); c.arc(x + 15 + k * 4, y - 8, 1.2, 0, 7); c.fill(); }
    box(c, x + w - 34, y - 4, 22, 5, 1, '#1b1b1b');
  }
}
function table(c, o) {
  const x = o.X + 4, y = o.Y + 2, w = o.W - 8, h = o.H - 6;
  c.fillStyle = 'rgba(60,45,25,.10)'; rr(c, x + 3, y + 6, w, h, 4); c.fill();
  c.fillStyle = '#b8bcc0'; [[x + 3, y + 3], [x + w - 6, y + 3], [x + 3, y + h - 6], [x + w - 6, y + h - 6]].forEach(([a, b]) => { c.beginPath(); c.arc(a + 1.5, b + 1.5, 2.4, 0, 7); c.fill(); });
  glassTop(c, x, y - o.lift / 2, w, h);
}
function wallShelf(c, o, side, men) {
  const left = side === 'left';
  const x = left ? o.X + 2 : o.X + 4, w = 26, y = o.Y + 2, h = o.H - 4;
  // specchio sulla parete
  const g = c.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, '#e9eef0'); g.addColorStop(1, '#cfd8db');
  box(c, left ? o.X : o.X + 24, y + 6, 8, h - 12, 1, g);
  box(c, x, y, w, h, 3, '#fbfbfa', '#dedbd6');
  c.fillStyle = 'rgba(255,240,190,.95)'; c.fillRect(left ? x + w - 2 : x, y + 2, 2, h - 4);
  const n = Math.floor(h / 22);
  for (let i = 0; i < n; i++) {
    const cy = y + 16 + i * 22;
    if (men && i === 0) { box(c, x + 6, cy - 10, 14, 16, 4, '#1c1b1b'); continue; }
    bust(c, x + w / 2, cy, 0.95, i % 2 && men ? '#2a2826' : '#f6f2ea', men ? '#d8b24a' : (i % 2 ? '#c9a85a' : '#c0c4c8'));
  }
  tinsel(c, left ? x + w : x, y + 4, left ? x + w : x, y + h - 4);
}

/* ---------- personaggi ---------- */
function person(c, p, label) {
  const { x, y } = p; const [hood, hair] = p.look;
  const walk = p.path?.length || p.moving ? Math.sin(p.phase * 0.35) : 0;
  c.fillStyle = 'rgba(40,30,20,.18)'; c.beginPath(); c.ellipse(x, y, 10, 4, 0, 0, 7); c.fill();
  // gambe
  c.fillStyle = '#2b2d33';
  if (p.dir === 'left' || p.dir === 'right') { box(c, x - 4 + walk * 3, y - 12, 4, 12, 2, '#2b2d33'); box(c, x - walk * 3, y - 12, 4, 12, 2, '#3a3d44'); }
  else { box(c, x - 6, y - 12 + Math.max(0, walk) * 2, 5, 12 - Math.max(0, walk) * 2, 2, '#2b2d33'); box(c, x + 1, y - 12 + Math.max(0, -walk) * 2, 5, 12 - Math.max(0, -walk) * 2, 2, '#2b2d33'); }
  // corpo
  box(c, x - 9, y - 27, 18, 17, 6, hood);
  c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(x - 6, y - 25, 3, 12);
  // braccia
  c.fillStyle = hood;
  if (p.dir === 'left' || p.dir === 'right') { box(c, x - 2 - walk * 2, y - 24, 5, 12, 3, shade(hood)); }
  else { box(c, x - 12, y - 25 + walk * 1.5, 5, 13, 3, shade(hood)); box(c, x + 7, y - 25 - walk * 1.5, 5, 13, 3, shade(hood)); }
  // testa
  const hy = y - 36;
  c.fillStyle = '#f0c9a6'; c.beginPath(); c.arc(x, hy, 9.5, 0, 7); c.fill();
  c.fillStyle = hair;
  if (p.dir === 'up') { c.beginPath(); c.arc(x, hy, 9.8, 0, 7); c.fill(); }
  else {
    c.beginPath(); c.arc(x, hy - 2, 9.8, Math.PI * 1.02, Math.PI * 1.98); c.fill();
    c.fillRect(x - 9.5, hy - 5, 19, 3.5);
    if (p.beard && p.dir === 'down') { c.beginPath(); c.arc(x, hy + 3, 7.5, 0.15 * Math.PI, 0.85 * Math.PI); c.fill(); c.fillStyle = '#f0c9a6'; c.fillRect(x - 3, hy + 2.5, 6, 2); }
    c.fillStyle = '#2a1f19';
    if (p.dir === 'down') { c.fillRect(x - 4.5, hy - 0.5, 2.2, 2.8); c.fillRect(x + 2.3, hy - 0.5, 2.2, 2.8); }
    else { const s = p.dir === 'left' ? -1 : 1; c.fillRect(x + s * 4 - 1, hy - 0.5, 2.2, 2.8); c.fillStyle = hair; c.fillRect(p.dir === 'left' ? x + 3 : x - 9.5, hy - 5, 6.5, 8); }
  }
  if (label) {
    c.font = '700 9px Inter, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const tw = c.measureText(label).width + 12;
    box(c, x - tw / 2, hy - 24, tw, 14, 7, 'rgba(28,25,21,.85)'); c.fillStyle = '#fff'; c.fillText(label, x, hy - 16.5);
  }
}
function shade(hex) { const n = parseInt(hex.slice(1), 16); const f = (v) => Math.max(0, Math.round(v * 0.82)); return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`; }

/* ---------- etichette e miniature dei prodotti ---------- */
const imgCache = new Map();
function img(url) {
  if (!url) return null;
  let i = imgCache.get(url);
  if (!i) { i = new Image(); i.decoding = 'async'; i.onload = () => { dirty = true; }; i.src = url; imgCache.set(url, i); }
  return i.complete && i.naturalWidth ? i : null;
}
function thumbs(c, o) {
  const list = BYZ[o.zone]; if (!list?.length) return;
  const n = Math.min(list.length, o.w * o.h >= 4 ? 5 : 3);
  const vertical = o.h > o.w;
  for (let i = 0; i < n; i++) {
    const it = list[i], im = img(it.img || it.v.find((v) => v.img)?.img);
    const t = (i + 1) / (n + 1);
    const x = vertical ? o.X + o.W / 2 : o.X + o.W * t, y = vertical ? o.Y + o.H * t : o.Y + o.H / 2 - o.lift / 2;
    c.save(); c.beginPath(); c.arc(x, y, 7.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.clip();
    if (im) { const s = Math.max(15 / im.naturalWidth, 15 / im.naturalHeight); c.drawImage(im, x - im.naturalWidth * s / 2, y - im.naturalHeight * s / 2, im.naturalWidth * s, im.naturalHeight * s); }
    else { c.fillStyle = '#efe7d8'; c.fill(); }
    c.restore(); c.strokeStyle = '#fff'; c.lineWidth = 1.8; c.beginPath(); c.arc(x, y, 7.5, 0, 7); c.stroke();
  }
}
function labels(c) {
  c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const o of F) {
    if (!o.zone) continue;
    const isCassa = o.zone === 'cassa', n = BYZ[o.zone]?.length || 0;
    if (!isCassa && !n && catLoaded) continue;
    const name = isCassa ? 'Cassa' : ZONE_BY_ID[o.zone]?.name || o.zone;
    const txt = isCassa ? name : `${name}${n ? ' · ' + n : ''}`;
    c.font = `${isCassa ? 800 : 700} 9.5px Inter, sans-serif`;
    const tw = c.measureText(txt).width + 14;
    let x = o.X + o.W / 2, y = o.Y - o.lift - 9;
    if (o.x === 0) x = Math.max(x, tw / 2 + 4); if (o.x + o.w === COLS) x = Math.min(x, WW - tw / 2 - 4);
    if (o.h > o.w) y = o.Y + 6;
    if ((y < 2 * T - 4 && o.y <= 2) || o.id === 'cassa' || o.id === 'orologi') y = o.Y + o.H + 9; // sul fondo e sul bancone: etichetta sotto
    box(c, x - tw / 2, y - 8, tw, 16, 8, isCassa ? '#1c1915' : 'rgba(255,253,249,.96)', isCassa ? null : 'rgba(185,154,91,.55)');
    c.fillStyle = isCassa ? '#fff' : '#2c2721'; c.fillText(txt, x, y + 0.5);
  }
}

/* ---------- disegno ---------- */
function draw() {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.fillStyle = '#d9d4cb'; cx.fillRect(0, 0, cv.width, cv.height);
  if (!floorCache) {
    floorCache = document.createElement('canvas');
    floorCache.width = Math.ceil(WW * scale * dpr); floorCache.height = Math.ceil(WH * scale * dpr);
    const fc = floorCache.getContext('2d'); fc.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0); drawStatic(fc);
  }
  cx.drawImage(floorCache, Math.round(ox * dpr), Math.round(oy * dpr));
  cx.setTransform(scale * dpr, 0, 0, scale * dpr, ox * dpr, oy * dpr);
  // arredi e persone in ordine di profondità
  const list = F.map((o) => ({ y: o.Y + o.H, o }));
  list.push({ y: clerk.y, p: clerk });
  for (const [id, p] of others) { const c = OWNER ? carts.get(id) : null; list.push({ y: p.y, p, label: c?.length ? `${p.till ? 'Cassa · ' : ''}${money(cartTot(c))}` : (p.till ? 'Alla cassa' : '') }); }
  if (inside) list.push({ y: me.y, p: me, label: me.name });
  list.sort((a, b) => a.y - b.y);
  for (const e of list) {
    if (e.o) { DRAW[e.o.id]?.(cx, e.o); if (e.o.zone && e.o.zone !== 'cassa') thumbs(cx, e.o); }
    else person(cx, e.p, e.label);
  }
  // destinazione
  if (me.target && me.path.length) { const t = me.path[me.path.length - 1]; cx.strokeStyle = 'rgba(28,25,21,.35)'; cx.lineWidth = 1.5; cx.beginPath(); cx.ellipse(t.x, t.y, 8, 3.5, 0, 0, 7); cx.stroke(); }
  labels(cx);
  if (bubble && performance.now() < bubble.until) speech(cx, bubble.p.x, bubble.p.y - 58, bubble.text);
}
function speech(c, x, y, text) {
  c.font = '600 10px Inter, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const w = Math.min(190, c.measureText(text).width + 18);
  x = Math.max(w / 2 + 4, Math.min(WW - w / 2 - 4, x));
  box(c, x - w / 2, y - 12, w, 24, 10, '#fff', 'rgba(0,0,0,.12)');
  c.fillStyle = '#fff'; c.beginPath(); c.moveTo(x - 5, y + 11); c.lineTo(x + 3, y + 18); c.lineTo(x + 5, y + 11); c.fill();
  c.fillStyle = '#1b1813'; c.fillText(text, x, y + 0.5);
}

/* ---------- movimento ---------- */
const tileOf = (px) => Math.floor(px / T);
function bfs(sx, sy) {
  const dist = Array.from({ length: ROWS }, () => new Array(COLS).fill(Infinity)), prev = new Map();
  const q = [[sx, sy]]; dist[sy][sx] = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  while (q.length) {
    const [x, y] = q.shift();
    for (const [dx, dy] of dirs) {
      const nx = x + dx, ny = y + dy;
      if (!free(nx, ny) || dist[ny][nx] !== Infinity) continue;
      if (dx && dy && (!free(x + dx, y) || !free(x, y + dy))) continue; // niente scorciatoie sugli spigoli
      dist[ny][nx] = dist[y][x] + (dx && dy ? 1.4 : 1); prev.set(ny * COLS + nx, y * COLS + x); q.push([nx, ny]);
    }
  }
  return { dist, prev };
}
function lineFree(a, b) {
  const d = Math.hypot(b.x - a.x, b.y - a.y), n = Math.ceil(d / 6);
  for (let i = 0; i <= n; i++) {
    const x = a.x + (b.x - a.x) * i / n, y = a.y + (b.y - a.y) * i / n;
    for (const [ex, ey] of [[-8, 0], [8, 0], [0, -4], [0, 4]]) if (!free(tileOf(x + ex), tileOf(y + ey))) return false;
  }
  return true;
}
function startTile() {
  let sx = tileOf(me.x), sy = tileOf(me.y);
  if (!free(sx, sy)) { sy = Math.min(16, Math.max(2, sy)); if (!free(sx, sy)) sy = 16; }
  return [sx, sy];
}
function routeTo(tx, ty) {
  const [sx, sy] = startTile();
  const { dist, prev } = bfs(sx, sy);
  if (dist[ty]?.[tx] === undefined || dist[ty][tx] === Infinity) return false;
  const tiles = []; let k = ty * COLS + tx;
  while (k !== sy * COLS + sx) { tiles.unshift(k); k = prev.get(k); if (k === undefined) return false; }
  let pts = tiles.map((k2) => ({ x: (k2 % COLS + 0.5) * T, y: (Math.floor(k2 / COLS) + 0.6) * T }));
  // percorso più naturale: salta i punti intermedi quando la linea è libera
  const out = []; let cur = { x: me.x, y: me.y }, i = 0;
  while (i < pts.length) { let j = pts.length - 1; while (j > i && !lineFree(cur, pts[j])) j--; out.push(pts[j]); cur = pts[j]; i = j + 1; }
  me.path = out; dirty = true; return true;
}
function goFloor(wx, wy) {
  let tx = tileOf(wx), ty = tileOf(wy);
  if (!free(tx, ty)) {
    let best = null, bd = Infinity;
    for (let y = 2; y < 17; y++) for (let x = 0; x < COLS; x++) if (free(x, y)) { const d = Math.hypot(x + 0.5 - wx / T, y + 0.5 - wy / T); if (d < bd) { bd = d; best = [x, y]; } }
    if (!best) return; [tx, ty] = best;
  }
  me.target = null; routeTo(tx, ty);
}
function goTo(o, then) {
  const [sx, sy] = startTile(); const { dist } = bfs(sx, sy);
  let best = null, bd = Infinity;
  for (let y = o.y - 1; y <= o.y + o.h; y++) for (let x = o.x - 1; x <= o.x + o.w; x++) {
    const edge = (x === o.x - 1 || x === o.x + o.w) !== (y === o.y - 1 || y === o.y + o.h);
    if (!edge || !free(x, y)) continue;
    const d = dist[y][x] + (y < o.y ? 0.3 : 0); if (d < bd) { bd = d; best = [x, y]; }
  }
  if (!best) return;
  me.target = { o, then };
  if (best[0] === sx && best[1] === sy) { me.path = []; arrive(); return; }
  routeTo(best[0], best[1]);
}
function arrive() {
  const t = me.target; me.target = null; if (!t) return;
  const o = t.o, cxm = o.X + o.W / 2, cym = o.Y + o.H / 2;
  const dx = cxm - me.x, dy = cym - me.y;
  me.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
  dirty = true; t.then?.();
}
let last = performance.now(), lastDraw = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000); last = ts;
  const speed = 120;
  let moved = false;
  if (inside && keys.size) {
    let vx = 0, vy = 0;
    if (keys.has('ArrowLeft') || keys.has('a')) vx--; if (keys.has('ArrowRight') || keys.has('d')) vx++;
    if (keys.has('ArrowUp') || keys.has('w')) vy--; if (keys.has('ArrowDown') || keys.has('s')) vy++;
    if (vx || vy) {
      me.path = []; me.target = null;
      const l = Math.hypot(vx, vy); vx = vx / l * speed * dt; vy = vy / l * speed * dt;
      const ok = (x, y) => free(tileOf(x - 8), tileOf(y)) && free(tileOf(x + 8), tileOf(y)) && free(tileOf(x - 8), tileOf(y - 4)) && free(tileOf(x + 8), tileOf(y - 4));
      if (ok(me.x + vx, me.y)) me.x += vx; if (ok(me.x, me.y + vy)) me.y += vy;
      me.dir = Math.abs(vx) > Math.abs(vy) ? (vx < 0 ? 'left' : 'right') : (vy < 0 ? 'up' : 'down');
      me.phase += speed * dt * 0.33; me.moving = true; moved = true;
    }
  } else me.moving = false;
  if (me.path.length) {
    const t = me.path[0], dx = t.x - me.x, dy = t.y - me.y, d = Math.hypot(dx, dy), step = speed * dt;
    if (d <= step) { me.x = t.x; me.y = t.y; me.path.shift(); if (!me.path.length) arrive(); }
    else { me.x += dx / d * step; me.y += dy / d * step; }
    if (d > 0.5) me.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    me.phase += step * 0.33; moved = true;
  }
  if (moved) nearCassa();
  if (inside) {
    const now = performance.now();
    if ((moved && now - liveSent > 160) || (!moved && liveMoving)) { liveMoving = moved; liveSent = now; Live.move(liveState()); }
  }
  if (stepOthers(dt)) dirty = true;
  if (moved || dirty || ts - lastDraw > 140) { draw(); lastDraw = ts; dirty = false; }
  requestAnimationFrame(frame);
}
/* ---------- clienti collegati ---------- */
function liveState() { return { x: me.x / T, y: me.y / T, dir: me.dir, moving: liveMoving, look: lookIdx(), till: atTill }; }
function stepOthers(dt) {
  let any = false;
  for (const p of others.values()) {
    const dx = p.tx - p.x, dy = p.ty - p.y, d = Math.hypot(dx, dy);
    if (d > 4 * T) { p.x = p.tx; p.y = p.ty; any = true; continue; }
    if (d > 0.5) {
      const step = Math.min(d, Math.max(130, d * 4) * dt);
      p.x += dx / d * step; p.y += dy / d * step; p.phase += step * 0.33; p.moving = true; any = true;
      if (d > 2) p.dir = Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'up' : 'down');
    } else if (p.moving) { p.moving = p.remoteMoving; if (!p.moving) p.dir = p.rdir; any = true; }
  }
  return any;
}
Live.on({
  peer(id, d) {
    let p = others.get(id);
    if (!p) { p = { x: d.x * T, y: d.y * T, dir: d.dir, phase: 0, path: null }; others.set(id, p); if (inside && d.y > 15) p.y = 17.6 * T; }
    p.tx = d.x * T; p.ty = d.y * T; p.rdir = d.dir; p.remoteMoving = d.moving; p.look = LOOKS[d.look % LOOKS.length]; p.till = d.till;
    if (!d.moving && Math.hypot(p.tx - p.x, p.ty - p.y) < 1) p.dir = d.dir;
    dirty = true;
  },
  leave(id) { others.delete(id); if (carts.delete(id)) cartsChanged(); else if (cartsOpen && panelOpen) cartsChanged(); dirty = true; },
  async cart(id, d) {
    if (!OWNER?.key) return;
    if (!d) { carts.delete(id); cartsChanged(); return; }
    try { const rows = await readCart(d); if (rows) { carts.set(id, rows); cartsChanged(); } } catch { /* non cifrato per me */ }
  },
  status({ online, count }) {
    const el = $('#live'); if (!el) return;
    el.hidden = !online || !inside;
    $('#liveN').textContent = count + 1;
    el.setAttribute('aria-label', count ? `${count + 1} persone nel negozio adesso` : 'Sei solo tu nel negozio adesso');
  },
});
$('#live')?.addEventListener('click', () => { const n = Live.count; toast(n ? `${n === 1 ? 'C\'è un\'altra persona' : `Ci sono altre ${n} persone`} nel negozio adesso` : 'Per ora sei solo tu nel negozio'); });
function liveJoin() { if (inside && !document.hidden) { liveSent = performance.now(); Live.join(liveState()); pushCart(); ownerWatch(); } }
function liveLeave() { Live.leave(); others.clear(); carts.clear(); renderOwnerBtn(); $('#live').hidden = true; dirty = true; }
function nearCassa() {
  const d = Math.hypot(me.x - 4 * T, me.y - 5.5 * T);
  if (d < 1.6 * T && (!bubble || performance.now() > bubble.until + 20000)) bubble = { p: clerk, text: cart.length ? 'Ciao! Ti preparo il conto?' : `Ciao! Benvenuto da ${CAT.shop?.name || 'ELDRA'}`, until: performance.now() + 3500 };
}

/* ---------- tocchi ---------- */
function toWorld(e) { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left - ox) / scale, y: (e.clientY - r.top - oy) / scale }; }
cv.addEventListener('pointerdown', (e) => {
  if (!inside) return;
  if (!$('#panel').hidden) { closePanel(); return; }
  const { x, y } = toWorld(e);
  if (y > 17 * T && x >= DOOR.x0 * T && x < (DOOR.x1 + 1) * T) { exitShop(); return; }
  let hit = null;
  for (const o of F) {
    if (!o.zone) continue;
    if (x >= o.X - 6 && x <= o.X + o.W + 6 && y >= o.Y - o.lift - 18 && y <= o.Y + o.H + 6) if (!hit || o.Y + o.H > hit.Y + hit.H) hit = o;
  }
  if (hit) goTo(hit, () => (hit.zone === 'cassa' ? openCheckout() : openZone(hit.zone)));
  else goFloor(x, y);
  $('#hint').hidden = true;
});
addEventListener('keydown', (e) => {
  if (!inside || !$('#panel').hidden || e.target.closest?.('input,textarea')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); e.preventDefault(); $('#hint').hidden = true; }
  if (e.key === 'Enter' || e.key === ' ') { const o = nearestZone(); if (o) { e.preventDefault(); goTo(o, () => (o.zone === 'cassa' ? openCheckout() : openZone(o.zone))); } }
});
addEventListener('keyup', (e) => { keys.delete(e.key.length === 1 ? e.key.toLowerCase() : e.key); });
addEventListener('blur', () => keys.clear());
function nearestZone() {
  let best = null, bd = 1.3 * T;
  for (const o of F) { if (!o.zone) continue; const dx = Math.max(o.X - me.x, 0, me.x - (o.X + o.W)), dy = Math.max(o.Y - me.y, 0, me.y - (o.Y + o.H)); const d = Math.hypot(dx, dy); if (d < bd) { bd = d; best = o; } }
  return best;
}

/* ---------- pannelli ---------- */
let panelOpen = false;
function openPanel(html) {
  cartsOpen = false; $('#pbody').innerHTML = html; $('#pbody').scrollTop = 0;
  if (!panelOpen) { panelOpen = true; history.pushState({ p: 1 }, ''); }
  $('#panel').hidden = false; $('#scrim').hidden = false; $('#ownerNote').hidden = true;
  $('#pbody').querySelectorAll('[data-x]').forEach((b) => { b.onclick = () => closePanel(); });
}
function closePanel(fromPop) {
  if (!panelOpen) return;
  panelOpen = false; cartsOpen = false; $('#panel').hidden = true; $('#scrim').hidden = true; renderOwnerNote();
  if (atTill) { atTill = false; Live.move(liveState()); }
  if (!fromPop) history.back();
}
addEventListener('popstate', () => { if (panelOpen) closePanel(true); });
$('#scrim').addEventListener('click', () => closePanel());
const head = (kick, title) => `<div class="ph"><div class="grow"><div class="kick">${esc(kick)}</div><h2>${esc(title)}</h2></div><button class="x" data-x type="button" aria-label="Chiudi">${X_SVG}</button></div>`;
const cardHtml = (it) => `<button class="card" data-item="${esc(it.id)}" type="button"><div class="im">${it.img || it.v[0]?.img ? `<img src="${esc(it.img || it.v.find((v) => v.img)?.img)}" alt="" loading="lazy">` : IMG_SVG}</div><div class="tx"><div class="t">${esc(it.t)}</div><div class="p">${priceOf(it)}</div></div></button>`;
function bindCards(back) { $('#pbody').querySelectorAll('[data-item]').forEach((b) => { b.onclick = () => openItem(b.dataset.item, back); }); }

function openZone(z) {
  const list = BYZ[z] || [];
  openPanel(`${head('Scaffale', ZONE_BY_ID[z]?.name || z)}${list.length ? `<div class="grid">${list.map(cardHtml).join('')}</div>` : `<div class="empty">${catLoaded ? 'Su questo scaffale non ci sono prodotti in vendita online in questo momento.' : 'Sto caricando i prodotti…'}</div>`}`);
  bindCards(() => openZone(z));
}
function openList() {
  const zones = SHOP_ZONES.filter((z) => BYZ[z.id]?.length);
  openPanel(`${head(CAT.shop?.name || 'ELDRA', 'Tutti i prodotti')}${zones.length ? zones.map((z) => `<div class="sec">${esc(z.name)}</div><div class="grid">${BYZ[z.id].map(cardHtml).join('')}</div>`).join('') : `<div class="empty">${catLoaded ? 'I prodotti in vendita arriveranno presto.' : 'Sto caricando i prodotti…'}</div>`}`);
  bindCards(openList);
}
function openItem(id, back) {
  const it = ITEM.get(id); if (!it) return;
  let sel = it.v.length === 1 ? it.v[0] : null;
  const render = () => {
    const pic = sel?.img || it.img || it.v.find((v) => v.img)?.img;
    openPanel(`<button class="back" id="bk" type="button">${BACK_SVG}Indietro</button>
      <div class="pimg">${pic ? `<img src="${esc(pic)}" alt="">` : IMG_SVG}</div>
      <div class="ptitle">${esc(it.t)}</div>
      <div class="pprice">${sel ? money(sel.p) : priceOf(it)}</div>
      ${it.v.length > 1 ? `<div class="olab">${esc((it.o || []).filter(Boolean).join(' · ') || 'Variante')}</div><div class="chips">${it.v.map((v) => `<button class="chip" data-v="${esc(v.id)}" type="button" aria-pressed="${sel?.id === v.id}">${esc(vLab(it, v) || 'Unica')}</button>`).join('')}</div>` : ''}
      <button class="btn dark" id="add" type="button">${sel || it.v.length === 1 ? 'Metti nel cestino' : 'Scegli una variante'}</button>
      <button class="btn" id="where" type="button">Vai allo scaffale</button>`);
    $('#bk').onclick = () => (back ? back() : closePanel());
    $('#pbody').querySelectorAll('[data-v]').forEach((b) => { b.onclick = () => { sel = it.v.find((v) => v.id === b.dataset.v); render(); }; });
    $('#add').onclick = () => {
      if (!sel) { toast('Scegli prima una variante'); return; }
      const row = cart.find((r) => r.pid === it.id && r.vid === sel.id);
      if (row) row.q = Math.min(9, row.q + 1); else cart.push({ pid: it.id, vid: sel.id, q: 1 });
      saveCart(); toast('Nel cestino'); $('#cartBtn').classList.remove('bump'); void $('#cartBtn').offsetWidth; $('#cartBtn').classList.add('bump');
      if (back) back(); else closePanel();
    };
    $('#where').onclick = () => { closePanel(); const o = F.find((f) => f.zone === it.z) || F.find((f) => f.zone === 'vetrina'); goTo(o, () => openZone(o.zone)); };
  };
  render();
}

/* ---------- cestino e cassa ---------- */
function saveCart() {
  try { localStorage.setItem('eldra_cart', JSON.stringify(cart)); } catch { /* */ }
  pushCart();
  const n = cart.reduce((s, r) => s + r.q, 0); $('#cartN').hidden = !n; $('#cartN').textContent = n;
}
function cartRows() { return cart.map((r) => { const it = ITEM.get(r.pid), v = it?.v.find((x) => x.id === r.vid); return it && v ? { r, it, v } : null; }).filter(Boolean); }
function cartHtml(checkout) {
  const rows = cartRows(), total = rows.reduce((s, x) => s + x.v.p * x.r.q, 0);
  if (!rows.length) return `<div class="empty">Il cestino è vuoto.<br>Avvicinati agli scaffali e tocca un prodotto.</div>`;
  return rows.map(({ r, it, v }) => `<div class="crow">${v.img || it.img ? `<img src="${esc(v.img || it.img)}" alt="">` : '<span class="ph0"></span>'}
      <div class="grow"><div class="t">${esc(it.t)}</div><div class="s">${esc(vLab(it, v))}${vLab(it, v) ? ' · ' : ''}${money(v.p)}</div></div>
      <div class="qty"><button type="button" data-q="-1" data-k="${esc(r.pid + '|' + r.vid)}" aria-label="Uno in meno">−</button><b>${r.q}</b><button type="button" data-q="1" data-k="${esc(r.pid + '|' + r.vid)}" aria-label="Uno in più">+</button></div></div>`).join('')
    + `<div class="tot"><span>Totale</span><b>${money(total)}</b></div>`
    + (checkout ? '' : '<button class="btn dark" id="toCassa" type="button">Vai alla cassa</button>');
}
function bindQty(re) {
  $('#pbody').querySelectorAll('[data-q]').forEach((b) => {
    b.onclick = () => {
      const [pid, vid] = b.dataset.k.split('|'); const row = cart.find((r) => r.pid === pid && r.vid === vid); if (!row) return;
      row.q += +b.dataset.q; if (row.q <= 0) cart = cart.filter((r) => r !== row); if (row.q > 9) row.q = 9;
      saveCart(); re();
    };
  });
}
function openCart() {
  openPanel(`${head('Il tuo', 'Cestino')}${cartHtml(false)}`);
  bindQty(openCart);
  $('#toCassa') && ($('#toCassa').onclick = () => { closePanel(); goTo(F.find((o) => o.zone === 'cassa'), openCheckout); });
}
/* ---------- cassa ----------
   Si paga solo con Shopify collegato: il negozio crea il carrello su Shopify e porta il cliente al suo checkout.
   Finché non è collegato si può solo prenotare su WhatsApp e pagare in negozio. */
const SF_API = '2026-04';
const waNum = () => (CAT.shop?.wa || '').replace(/\D/g, '');
const gidOk = (s) => typeof s === 'string' && /^gid:\/\/shopify\/ProductVariant\/\d{1,20}$/.test(s);
function sfReady() { const sf = CAT.shop?.sf; return !!(sf && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(sf.d) && /^[\w-]{20,100}$/.test(sf.k)); }
async function sfCall(query, variables) {
  const { d, k } = CAT.shop.sf;
  const r = await fetch(`https://${d}/api/${SF_API}/graphql.json`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json', 'X-Shopify-Storefront-Access-Token': k }, body: JSON.stringify({ query, variables }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.errors) throw new Error(j.errors?.[0]?.message || 'Shopify ' + r.status);
  return j.data;
}
// pagamento in corso: al ritorno da Shopify controllo se il carrello è stato pagato (dopo il pagamento Shopify non lo restituisce più)
let paying = null; try { paying = JSON.parse(localStorage.getItem('eldra_pay') || 'null'); if (!paying?.id || Date.now() - paying.at > 864e5) paying = null; } catch { paying = null; }
const savePaying = () => { try { if (paying) localStorage.setItem('eldra_pay', JSON.stringify(paying)); else localStorage.removeItem('eldra_pay'); } catch { /* */ } };
async function checkPaid() {
  if (!paying || !sfReady()) return false;
  try {
    const d = await sfCall('query($id:ID!){cart(id:$id){id}}', { id: paying.id });
    if (d.cart) return false;
    const done = paying; paying = null; savePaying();
    cart = cart.filter((r) => !done.items.some(([pid, vid]) => pid === r.pid && vid === r.vid)); saveCart();
    openPanel(`${head('Cassa', 'Grazie!')}<div class="thx"><b>Pagamento ricevuto</b>Il tuo ordine è arrivato al negozio: trovi la conferma nella mail di Shopify.</div><button class="btn dark" data-x type="button">Torna al negozio</button>`);
    bubble = { p: clerk, text: 'Grazie e a presto!', until: performance.now() + 4000 };
    return true;
  } catch { return false; }
}
async function payShopify(btn) {
  const rows = cartRows();
  btn.disabled = true; btn.textContent = 'Apro il pagamento…';
  try {
    const d = await sfCall('mutation($l:[CartLineInput!]!){cartCreate(input:{lines:$l}){cart{id checkoutUrl} userErrors{message}}}', { l: rows.map(({ r, v }) => ({ merchandiseId: v.s, quantity: r.q })) });
    const c = d.cartCreate?.cart;
    if (!c?.checkoutUrl || !/^https:\/\//.test(c.checkoutUrl)) throw new Error(d.cartCreate?.userErrors?.[0]?.message || 'nessun checkout');
    paying = { id: c.id, at: Date.now(), items: rows.map(({ r }) => [r.pid, r.vid]) }; savePaying();
    location.href = c.checkoutUrl;
  } catch (e) {
    btn.disabled = false; btn.textContent = 'Riprova a pagare';
    toast(/disponibil|stock|sold/i.test(e.message) ? 'Un prodotto non è più disponibile: controlla il cestino' : 'Il pagamento non si apre: riprova tra poco');
  }
}
async function openCheckout() {
  if (!atTill) { atTill = true; Live.move(liveState()); }
  if (await checkPaid()) return;
  const rows = cartRows(), wa = waNum(), total = rows.reduce((s, x) => s + x.v.p * x.r.q, 0);
  const sf = sfReady(), unpaid = rows.filter((x) => !gidOk(x.v.s));
  let act = '';
  if (rows.length) {
    if (sf && !unpaid.length) act = `<button class="btn dark" id="sfPay" type="button"><svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>Paga ${money(total)}</button>
      <p class="fine">Pagamento sicuro con Shopify: carta, Apple Pay, Google Pay.</p>${paying ? '<p class="fine">Hai già pagato? Dopo il pagamento il cestino si svuota da solo quando torni qui.</p>' : ''}`;
    else act = `<div class="note">${sf ? `Questi prodotti non si possono ancora pagare online: <b>${esc(unpaid.map((x) => x.it.t).join(', '))}</b>. Toglili dal cestino per pagare il resto${wa ? ', oppure prenota tutto su WhatsApp' : ''}.` : `Il pagamento online non è ancora attivo.${wa ? ' Puoi prenotare su WhatsApp e pagare in negozio.' : ' Mostra questo conto in negozio: te lo teniamo da parte.'}`}</div>
      ${wa ? `<a class="btn wa" id="waRes" href="https://wa.me/${wa}?text=${encodeURIComponent(reserveMsg(rows, total))}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19Z"/></svg>Prenota su WhatsApp</a>` : ''}`;
    act += '<button class="btn" id="empty" type="button">Svuota il cestino</button>';
  } else act = '<div class="note">Scegli i prodotti dagli scaffali: quando hai finito torna qui alla cassa.</div>';
  openPanel(`${head('Cassa', rows.length ? 'Il tuo conto' : 'Benvenuto!')}${cartHtml(true)}${act}`);
  bindQty(openCheckout);
  $('#empty') && ($('#empty').onclick = () => { cart = []; saveCart(); openCheckout(); });
  $('#sfPay') && ($('#sfPay').onclick = () => payShopify($('#sfPay')));
  bubble = { p: clerk, text: rows.length ? 'Ecco il tuo conto!' : 'Ciao! Fai pure un giro', until: performance.now() + 3000 };
}
// prenotazione su WhatsApp: con un codice e il link per registrarla nel gestionale
function reserveMsg(rows, total) {
  const pre = (CAT.shop?.name || '').replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'ORD';
  const AB = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', c = `${pre}-${[...crypto.getRandomValues(new Uint8Array(5))].map((x) => AB[x % AB.length]).join('')}`;
  const link = new URL('index.html', location.href).href + '#ordine=' + b64u(JSON.stringify({ c, m: 'rt', d: 'r', i: rows.map(({ r, it, v }) => [it.id, v.id, r.q, v.p]) }));
  return `Ciao! Vorrei prenotare da ${CAT.shop?.name || 'ELDRA'} (ordine ${c}):\n` + rows.map(({ r, it, v }) => `• ${r.q} × ${it.t}${vLab(it, v) ? ' (' + vLab(it, v) + ')' : ''} – ${money(v.p * r.q)}`).join('\n')
    + `\nTotale: ${money(total)}\nPago al ritiro in negozio.\n\nPer il negozio, registra l'ordine qui:\n${link}`;
}
const b64 = (u8) => { let s = ''; for (const x of u8) s += String.fromCharCode(x); return btoa(s); };
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
function b64u(s) { return b64(new TextEncoder().encode(s)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }

/* ---------- cestini dei clienti, visibili solo al proprietario ----------
   Il cliente cifra il cestino con la chiave pubblica del proprietario (nel catalogo): solo il suo telefono lo legge. */
let encK = null, cartT = 0;
async function cartKey() {
  const ok = CAT.shop?.ok; if (!ok?.x || !ok?.y || !crypto?.subtle) return null;
  if (encK?.x === ok.x) return encK;
  const owner = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: ok.x, y: ok.y, ext: true }, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const eph = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveKey']);
  const key = await crypto.subtle.deriveKey({ name: 'ECDH', public: owner }, eph.privateKey, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  encK = { x: ok.x, key, e: b64(new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey))) };
  return encK;
}
function pushCart() { clearTimeout(cartT); cartT = setTimeout(sendCartNow, 250); }
async function sendCartNow() {
  if (!inside || OWNER) return;
  try {
    const k = await cartKey(); if (!k) return;
    if (!cart.length) { Live.cart(null); return; }
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k.key, new TextEncoder().encode(JSON.stringify(cart.slice(0, 40).map((r) => [r.pid, r.vid, r.q]))));
    Live.cart({ e: k.e, iv: b64(iv), d: b64(new Uint8Array(ct)) });
  } catch { /* */ }
}
const carts = new Map(); // id cliente -> [{ it, v, q }]
let ownPriv = null; const peerK = new Map();
async function readCart(d) {
  if (typeof d.e !== 'string' || d.e.length > 120 || typeof d.iv !== 'string' || d.iv.length > 24 || typeof d.d !== 'string' || d.d.length > 5800) return null;
  ownPriv ||= await crypto.subtle.importKey('jwk', OWNER.key, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveKey']);
  let k = peerK.get(d.e);
  if (!k) {
    if (peerK.size > 200) peerK.clear();
    const pub = await crypto.subtle.importKey('raw', unb64(d.e), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    k = await crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, ownPriv, { name: 'AES-GCM', length: 256 }, false, ['decrypt']); peerK.set(d.e, k);
  }
  const rows = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(d.iv) }, k, unb64(d.d))));
  if (!Array.isArray(rows)) return null;
  return rows.slice(0, 40).map(([pid, vid, q]) => { const it = ITEM.get(pid), v = it?.v.find((x) => x.id === vid); return it && v && Number.isInteger(q) && q > 0 && q < 100 ? { it, v, q } : null; }).filter(Boolean);
}
const cartTot = (rows) => rows.reduce((s, x) => s + x.v.p * x.q, 0);
function ownerWatch() { if (OWNER?.key && inside) Live.watchCarts(); renderOwnerBtn(); }
function renderOwnerBtn() {
  const b = $('#cartsBtn'); if (!b) return;
  b.hidden = !(OWNER && inside);
  const n = [...carts.values()].filter((r) => r.length).length;
  $('#cartsN').hidden = !n; $('#cartsN').textContent = n;
}
let cartsOpen = false;
function openCarts() {
  const list = [...others.entries()].map(([id, p], i) => ({ id, p, n: i + 1, rows: carts.get(id) || [] }));
  const tot = list.reduce((s, x) => s + cartTot(x.rows), 0), full = list.filter((x) => x.rows.length);
  openPanel(`${head('Solo per te', 'Clienti e carrelli')}
    <div class="ctot"><div><span>Nel negozio</span><b>${list.length}</b></div><div><span>Con il cestino</span><b>${full.length}</b></div><div><span>Totale nei cestini</span><b>${money(tot)}</b></div></div>
    ${list.length ? list.map((x) => `<div class="cust"><div class="ch"><i style="background:${esc(x.p.look[0])}"></i><b>Cliente ${x.n}</b><span>${x.p.till ? 'alla cassa' : 'tra gli scaffali'}</span><em>${x.rows.length ? money(cartTot(x.rows)) : 'cestino vuoto'}</em></div>
      ${x.rows.map((r) => `<div class="cl"><span>${r.q} × ${esc(r.it.t)}${vLab(r.it, r.v) ? ' · ' + esc(vLab(r.it, r.v)) : ''}</span><span>${money(r.v.p * r.q)}</span></div>`).join('')}</div>`).join('')
    : '<div class="empty">Al momento non c\'è nessun cliente nel negozio.</div>'}
    <p class="fine">${OWNER && !OWNER.connected ? 'I clienti ti mandano il cestino solo quando il negozio online è collegato.' : 'Si aggiorna da solo. I cestini sono cifrati: li vedi solo tu, su questo telefono.'}</p>`);
  cartsOpen = true;
}
let cartsT = 0;
function cartsChanged() { renderOwnerBtn(); dirty = true; if (cartsOpen && panelOpen) { clearTimeout(cartsT); cartsT = setTimeout(() => { if (cartsOpen && panelOpen) { const y = $('#pbody').scrollTop; openCarts(); $('#pbody').scrollTop = y; } }, 300); } }

let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 1800); }

/* ---------- catalogo ---------- */
function applySign() {
  const s = { ...DEF_SHOP, ...(CAT.shop || {}) };
  document.querySelectorAll('[data-sign]').forEach((el) => { const v = s[el.dataset.sign]; el.textContent = v || ''; el.hidden = !v; });
  document.title = `${s.name} ${s.city} · Negozio`.trim();
}
// sul telefono del proprietario (con l'accesso fatto) i prodotti arrivano direttamente dal suo magazzino
function idbReq(q) { return new Promise((ok) => { q.onsuccess = () => ok(q.result); q.onerror = () => ok(undefined); }); }
function openLocalDb() {
  return new Promise((res) => {
    if (!('indexedDB' in window)) { res(null); return; }
    let r; try { r = indexedDB.open('magazzino'); } catch { res(null); return; }
    r.onupgradeneeded = () => { r.transaction.abort(); }; // non esiste: non crearlo
    r.onsuccess = () => res(r.result); r.onerror = () => res(null); r.onblocked = () => res(null);
  });
}
const localUrls = new Map();
async function localCatalog() {
  let sid = ''; try { sid = localStorage.getItem('mg_sid') || ''; } catch { /* */ }
  if (!sid) return null;
  const db = await openLocalDb(); if (!db) return null;
  try {
    const st = (n) => db.transaction(n).objectStore(n);
    const cfg = await idbReq(st('meta').get('cfg'));
    if (!cfg?.auth?.sid || cfg.auth.sid !== sid) return null;
    const prods = new Map(((await idbReq(st('products').getAll())) || []).map((p) => [p.id, p]));
    const draft = await idbReq(st('meta').get('draft')); // modifiche non ancora salvate
    if (draft) { (draft.prod || []).forEach((p) => prods.set(p.id, p)); (draft.del || []).forEach((id) => prods.delete(id)); }
    const url = async (k) => {
      if (!k) return ''; if (/^https:\/\//.test(k)) return k;
      if (!localUrls.has(k)) { const b = await idbReq(st('images').get(k)); localUrls.set(k, b instanceof Blob ? URL.createObjectURL(b) : ''); }
      return localUrls.get(k);
    };
    const items = [];
    for (const p of [...prods.values()].sort((a, b) => String(a.title).localeCompare(String(b.title), 'it'))) {
      if (!p.pub) continue;
      const vars = (p.variants || []).filter((v) => v.qty > 0); if (!vars.length) continue;
      items.push({ id: p.id, t: p.title, c: p.cat, z: zoneOf(p), img: await url(p.img), o: (p.options || []).slice(0, vars[0].opts?.length || 0),
        v: await Promise.all(vars.map(async (v) => ({ id: v.id, o: v.opts || [], p: Math.round((+v.price || 0) * 100) / 100, img: await url(v.img), ...(cfg.sf?.map?.[v.id] ? { s: cfg.sf.map[v.id] } : {}) }))) });
    }
    const sh = cfg.shop || {};
    return { cat: { app: 'negozio', v: 1, cur: cfg.cur || 'EUR', shop: { ...DEF_SHOP, ...Object.fromEntries(Object.entries(sh).filter(([, v]) => v !== '' && v != null)), wa: String(sh.wa || '').replace(/\D/g, ''), ...(cfg.sf?.d && cfg.sf?.k ? { sf: { d: cfg.sf.d, k: cfg.sf.k } } : {}), ...(cfg.ok?.pub ? { ok: cfg.ok.pub } : {}) }, items },
      connected: !!cfg.gh?.token, key: cfg.ok?.priv || null, total: [...prods.values()].filter((p) => p.pub).length };
  } catch { return null; } finally { db.close(); }
}
let OWNER = null;
async function loadCatalog() {
  try {
    const r = await fetch('catalogo.json?t=' + Math.floor(Date.now() / 30000), { cache: 'no-store' });
    if (!r.ok) throw new Error();
    const d = await r.json();
    if (!Array.isArray(d.items)) throw new Error();
    CAT = { ...d, shop: { ...DEF_SHOP, ...(d.shop || {}) } };
  } catch { CAT = { items: [], shop: DEF_SHOP, cur: 'EUR' }; }
  OWNER = await localCatalog();
  if (OWNER) CAT = OWNER.cat;
  catLoaded = true;
  BYZ = {}; ITEM = new Map();
  for (const it of CAT.items) { if (!it?.v?.length) continue; const z = ZONE_BY_ID[it.z] ? it.z : zoneOf({ cat: it.c, title: it.t }); it.z = z; (BYZ[z] ||= []).push(it); ITEM.set(it.id, it); }
  // il cestino tiene solo ciò che è ancora disponibile
  cart = cart.filter((r) => ITEM.get(r.pid)?.v.some((v) => v.id === r.vid));
  saveCart(); applySign(); renderWindow(); renderOwnerNote(); ownerWatch(); floorCache = null; dirty = true;
  if (paying && inside && !panelOpen) checkPaid();
}
// vetrina della schermata d'ingresso: i prodotti dietro il vetro
function renderWindow() {
  const box2 = $('#wshow'); if (!box2) return;
  const list = [...(BYZ.vetrina || []), ...CAT.items.filter((it) => it.z !== 'vetrina')].slice(0, 6);
  box2.innerHTML = list.map((it) => { const pic = it.img || it.v.find((v) => v.img)?.img; return `<button class="wi" data-wi="${esc(it.id)}" type="button">${pic ? `<img src="${esc(pic)}" alt="">` : `<span>${IMG_SVG}</span>`}<b>${esc(priceOf(it))}</b></button>`; }).join('');
  box2.hidden = !list.length; $('#tinsel').hidden = !!list.length;
  box2.querySelectorAll('[data-wi]').forEach((b) => { b.onclick = () => { enterShop(); setTimeout(() => openItem(b.dataset.wi), 350); }; });
  const n = CAT.items.length;
  $('#wsub').textContent = n ? `${n === 1 ? '1 prodotto' : n + ' prodotti'} in vetrina · entra e scopri gli scaffali` : 'Cammina tra gli scaffali e scegli i tuoi preferiti';
}
function renderOwnerNote() {
  const el = $('#ownerNote'); if (!el) return;
  let closed = false; try { closed = sessionStorage.getItem('eldra_note') === '1'; } catch { /* */ }
  if (!OWNER || OWNER.connected || closed || panelOpen) { el.hidden = true; return; }
  el.innerHTML = `<span>${OWNER.total ? `Solo tu vedi ${OWNER.total === 1 ? 'questo prodotto' : 'questi ' + OWNER.total + ' prodotti'}: i clienti no, finché non colleghi il negozio.` : 'Metti i prodotti in vendita dal gestionale e collega il negozio.'} <a href="index.html#collega">Collega ora</a></span><button type="button" aria-label="Chiudi">${X_SVG}</button>`;
  el.querySelector('button').onclick = () => { try { sessionStorage.setItem('eldra_note', '1'); } catch { /* */ } el.hidden = true; };
  el.hidden = false;
}

/* ---------- ingresso e uscita ---------- */
function enterShop() {
  $('#welcome').classList.add('out');
  setTimeout(() => { $('#welcome').hidden = true; }, 500);
  $('#bar').hidden = false; inside = true;
  me.x = 6 * T; me.y = 17.5 * T; me.dir = 'up'; me.path = [{ x: 6 * T, y: 15.6 * T }]; me.target = null;
  const n = CAT.items.length;
  const h = $('#hint'); h.innerHTML = n || !catLoaded ? 'Tocca il pavimento per camminare<br>Tocca uno scaffale per vedere i prodotti' : 'I prodotti in vendita online arriveranno presto.<br>Intanto fai un giro nel negozio!';
  h.hidden = false; setTimeout(() => { h.hidden = true; }, 6000);
  setTimeout(() => { bubble = { p: clerk, text: `Ciao! Benvenuto da ${CAT.shop?.name || 'ELDRA'}`, until: performance.now() + 3500 }; }, 900);
  try { sessionStorage.setItem('eldra_in', '1'); } catch { /* */ }
  liveJoin();
}
function exitShop() {
  closePanel(); inside = false; $('#bar').hidden = true; $('#hint').hidden = true; liveLeave();
  $('#welcome').hidden = false; requestAnimationFrame(() => $('#welcome').classList.remove('out'));
  try { sessionStorage.removeItem('eldra_in'); } catch { /* */ }
}
$('#enterBtn').addEventListener('click', enterShop);
$('#exitBtn').addEventListener('click', exitShop);
$('#listBtn').addEventListener('click', openList);
$('#cartBtn').addEventListener('click', openCart);
$('#cartsBtn').addEventListener('click', openCarts);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { liveLeave(); return; }
  last = performance.now(); dirty = true; if (OWNER) loadCatalog(); liveJoin();
});
addEventListener('pagehide', () => Live.leave());

resize();
saveCart();
applySign();
loadCatalog();
if (document.fonts?.ready) document.fonts.ready.then(() => { floorCache = null; dirty = true; });
requestAnimationFrame(frame);
try { if (sessionStorage.getItem('eldra_in')) enterShop(); } catch { /* */ }
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker.register('sw.js').catch(() => {});
// ogni tanto ricarica i prodotti (se il proprietario aggiorna il negozio)
setInterval(() => { if (!document.hidden && $('#panel').hidden) loadCatalog(); }, 120000);
