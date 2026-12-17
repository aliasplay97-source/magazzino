'use strict';
/* Clienti collegati nel negozio.
   Ogni telefono dentro il negozio manda la sua posizione a un "ripetitore" pubblico (MQTT su WebSocket)
   e riceve quella degli altri. Si mandano solo: posizione, direzione, colore dei vestiti e se si è alla cassa.
   Nessun nome, nessun dato personale. Il cestino viaggia a parte, cifrato con la chiave pubblica del proprietario:
   lo legge solo il telefono del proprietario.
   Due ripetitori in parallelo: se uno non risponde, si continua con l'altro. */
const Live = (() => {
  const BROKERS = (typeof window !== 'undefined' && Array.isArray(window.LIVE_BROKERS)) ? window.LIVE_BROKERS
    : ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
  const enc = new TextEncoder(), dec = new TextDecoder();
  const ME = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
  // stanza: una per sito, così negozi diversi non si mescolano
  const room = (() => { let h = 0x811c9dc5; const s = location.host + location.pathname.replace(/[^/]*$/, ''); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36); })();
  const BASE = `eldra-shop/v1/${room}/`, BASE_C = `eldra-shop/v1/${room}c/`;
  let active = false, handlers = {}, conns = [], carts = false, lastCart = '';

  /* ---------- MQTT 3.1.1 minimo (solo QoS 0) ---------- */
  const str = (s) => { const b = enc.encode(s); return [b.length >> 8, b.length & 255, ...b]; };
  const len = (n) => { const out = []; do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 128; out.push(d); } while (n > 0); return out; };
  const pkt = (type, body) => new Uint8Array([type, ...len(body.length), ...body]);
  function connectPkt(cid) {
    const will = str(BASE + ME), wmsg = [0, 0];
    const vh = [...str('MQTT'), 4, 0x02 | 0x04, 0, 30]; // sessione pulita + messaggio d'addio, keepalive 30 s
    return pkt(0x10, [...vh, ...str(cid), ...will, ...wmsg]);
  }
  const subPkt = (topic, id = 1) => pkt(0x82, [0, id, ...str(topic), 0]);
  const pubPkt = (topic, payload) => pkt(0x30, [...str(topic), ...enc.encode(payload)]);

  class Conn {
    constructor(url, n) { this.url = url; this.n = n; this.ws = null; this.ok = false; this.buf = new Uint8Array(0); this.wait = 2000; this.t = null; this.ping = null; }
    open() {
      if (!active) return;
      let ws; try { ws = new WebSocket(this.url, 'mqtt'); } catch { this.retry(); return; }
      this.ws = ws; ws.binaryType = 'arraybuffer';
      ws.onopen = () => { ws.send(connectPkt(`eldra${ME}${this.n}`.slice(0, 23))); };
      ws.onmessage = (e) => this.data(new Uint8Array(e.data));
      ws.onclose = () => { this.down(); this.retry(); };
      ws.onerror = () => { try { ws.close(); } catch { /* */ } };
    }
    down() { const was = this.ok; this.ok = false; clearInterval(this.ping); this.ping = null; this.ws = null; if (was) status(); }
    retry() { if (!active || this.t) return; this.t = setTimeout(() => { this.t = null; this.open(); }, this.wait); this.wait = Math.min(30000, this.wait * 2); }
    close() {
      clearTimeout(this.t); this.t = null;
      const ws = this.ws; this.down();
      if (ws) { ws.onclose = null; try { if (ws.readyState === 1) ws.send(new Uint8Array([0xe0, 0])); ws.close(); } catch { /* */ } }
    }
    send(p) { if (this.ok && this.ws?.readyState === 1) try { this.ws.send(p); } catch { /* */ } }
    data(chunk) {
      const b = new Uint8Array(this.buf.length + chunk.length); b.set(this.buf); b.set(chunk, this.buf.length);
      let i = 0;
      while (i < b.length) {
        let mul = 1, rl = 0, j = i + 1, byte;
        do { if (j >= b.length) { this.buf = b.slice(i); return; } byte = b[j++]; rl += (byte & 127) * mul; mul *= 128; } while (byte & 128 && mul < 2 ** 28);
        if (j + rl > b.length) break;
        this.packet(b[i], b.subarray(j, j + rl)); i = j + rl;
      }
      this.buf = b.slice(i);
    }
    packet(h, body) {
      const type = h >> 4;
      if (type === 2) { // CONNACK
        if (body[1] !== 0) { try { this.ws.close(); } catch { /* */ } return; }
        this.ok = true; this.wait = 2000;
        this.ws.send(subPkt(BASE + '+'));
        if (carts) this.ws.send(subPkt(BASE_C + '+', 2));
        this.ping = setInterval(() => this.send(new Uint8Array([0xc0, 0])), 20000);
        status();
      } else if (type === 9) { // SUBACK: ora ricevo anche io, mi presento
        announce(true); sendCart();
      } else if (type === 3) { // PUBLISH
        const tl = (body[0] << 8) | body[1], topic = dec.decode(body.subarray(2, 2 + tl));
        const off = 2 + tl + (((h >> 1) & 3) ? 2 : 0);
        if (body.length - off > 6000) return;
        incoming(topic, dec.decode(body.subarray(off)));
      }
    }
  }

  /* ---------- presenze ---------- */
  const peers = new Map(); // id -> { q, seen }
  const MAX = 24;
  const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
  const cartQ = new Map();
  function incoming(topic, txt) {
    if (topic.startsWith(BASE_C)) { // cestini (solo per il proprietario)
      const id = topic.slice(BASE_C.length);
      if (!carts || id === ME || !/^[a-z0-9]{4,16}$/.test(id)) return;
      if (!txt) { cartQ.delete(id); handlers.cart?.(id, null); return; }
      let d; try { d = JSON.parse(txt); } catch { return; }
      if (!d || !num(d.q, 0, 1e14) || (cartQ.get(id) || 0) >= d.q) return;
      cartQ.set(id, d.q); handlers.cart?.(id, d); return;
    }
    if (!topic.startsWith(BASE) || txt.length > 400) return;
    const id = topic.slice(BASE.length);
    if (id === ME || !/^[a-z0-9]{4,16}$/.test(id)) return;
    if (!txt) { if (peers.delete(id)) { handlers.leave?.(id); status(); } return; }
    let d; try { d = JSON.parse(txt); } catch { return; }
    if (!d || !num(d.q, 0, 1e14) || !num(d.x, 0, 12) || !num(d.y, 0, 18)) return;
    const p = peers.get(id);
    if (p && d.q <= p.q) return; // stesso messaggio dall'altro ripetitore, o vecchio
    if (!p && peers.size >= MAX) return;
    peers.set(id, { q: d.q, seen: Date.now() });
    if (!p) status();
    handlers.peer?.(id, {
      x: d.x, y: d.y, dir: { u: 'up', d: 'down', l: 'left', r: 'right' }[d.d] || 'down', moving: d.m === 1,
      look: Number.isInteger(d.k) && d.k >= 0 && d.k < 64 ? d.k : 0, till: d.s === 'c',
    });
    if (d.h === 1) { announce(false); sendCart(); } // un nuovo arrivato: gli dico subito dove sono
  }
  let lastState = null, lastSent = 0, hello = 0;
  function announce(isHello) { if (lastState) publish(lastState, isHello); }
  function publish(st, isHello) {
    lastState = st; lastSent = Date.now();
    const msg = JSON.stringify({ q: Date.now() * 10 + (hello = (hello + 1) % 10), x: Math.round(st.x * 100) / 100, y: Math.round(st.y * 100) / 100, d: st.dir[0], m: st.moving ? 1 : 0, k: st.look, s: st.till ? 'c' : '', ...(isHello ? { h: 1 } : {}) });
    const p = pubPkt(BASE + ME, msg);
    conns.forEach((c) => c.send(p));
  }
  function sendCart() { if (lastCart) { const p = pubPkt(BASE_C + ME, lastCart); conns.forEach((c) => c.send(p)); } }
  function status() { handlers.status?.({ online: conns.some((c) => c.ok), count: peers.size }); }
  // chi non si fa sentire da 15 secondi è uscito
  setInterval(() => {
    const now = Date.now();
    for (const [id, p] of peers) if (now - p.seen > 15000) { peers.delete(id); handlers.leave?.(id); status(); }
    if (active && lastState && now - lastSent > 4000) publish(lastState, false);
    if (active && lastCart && now % 20000 < 2000) sendCart();
  }, 2000);

  return {
    id: ME,
    get online() { return conns.some((c) => c.ok); },
    get count() { return peers.size; },
    on(h) { handlers = h || {}; },
    join(st) {
      if (st) lastState = st;
      if (active || typeof WebSocket === 'undefined') return;
      active = true; conns = BROKERS.map((u, n) => new Conn(u, n)); conns.forEach((c) => c.open());
    },
    move(st) { publish(st, false); },
    // il cestino, già cifrato: { q, e, iv, d }
    cart(obj) { lastCart = obj ? JSON.stringify({ q: Date.now(), ...obj }) : ''; if (lastCart) sendCart(); else { const p = pubPkt(BASE_C + ME, ''); conns.forEach((c) => c.send(p)); } },
    watchCarts() { if (carts) return; carts = true; conns.forEach((c) => c.send(subPkt(BASE_C + '+', 2))); },
    leave() {
      if (!active) return;
      const bye = pubPkt(BASE + ME, ''), byeC = pubPkt(BASE_C + ME, '');
      conns.forEach((c) => { c.send(bye); if (lastCart) c.send(byeC); c.close(); });
      active = false; conns = []; lastState = null; lastCart = '';
      for (const id of peers.keys()) handlers.leave?.(id);
      peers.clear(); status();
    },
  };
})();
