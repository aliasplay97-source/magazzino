'use strict';
/* Zone del negozio: dove compare un prodotto nel negozio online. Usato dal gestionale e dal negozio. */
const SHOP_ZONES = [
  { id: 'vetrina', name: 'Vetrina d\'ingresso', kw: [] },
  { id: 'collane', name: 'Collane', kw: ['collan', 'catenin', 'pendent', 'ciondol', 'girocoll'] },
  { id: 'bracciali', name: 'Bracciali', kw: ['braccial', 'cavigliera', 'tennis'] },
  { id: 'gioielli', name: 'Anelli e orecchini', kw: ['anell', 'orecchin', 'gioiell', 'cerchiett', 'set'] },
  { id: 'orologi', name: 'Orologi', kw: ['orolog', 'watch'] },
  { id: 'profumi', name: 'Profumi', kw: ['profum', 'fragranz', 'eau de', 'diffusor', 'parfum'] },
  { id: 'borse', name: 'Borse', kw: ['bors', 'zain', 'pochette', 'portafogl', 'tracoll', 'marsupi'] },
  { id: 'occhiali', name: 'Occhiali da sole', kw: ['occhial', 'sole'] },
  { id: 'portachiavi', name: 'Portachiavi', kw: ['portachiav', 'peluch', 'charm'] },
  { id: 'uomo', name: 'Uomo', kw: ['uomo', 'catena', 'grumett', 'cuban'] },
];
const ZONE_BY_ID = Object.fromEntries(SHOP_ZONES.map((z) => [z.id, z]));
// zona scelta a mano, altrimenti dedotta da categoria e nome
function zoneOf(p) {
  if (p.zone && ZONE_BY_ID[p.zone]) return p.zone;
  const txt = `${p.cat || ''} ${p.title || ''}`.toLowerCase();
  // prima la categoria, poi il nome
  for (const src of [String(p.cat || '').toLowerCase(), txt]) {
    for (const z of SHOP_ZONES) if (z.kw.some((k) => src.includes(k))) return z.id;
  }
  return 'vetrina';
}

/* Pagamenti alla cassa del negozio online: stesse regole nel gestionale (che li pubblica) e nel negozio (che li legge). */
function ibanOk(i) {
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(i)) return false;
  const r = (i.slice(4) + i.slice(0, 4)).replace(/[A-Z]/g, (c) => c.charCodeAt(0) - 55);
  let m = 0; for (const d of r) m = (m * 10 + +d) % 97;
  return m === 1;
}
function ppUser(s) { return String(s || '').trim().replace(/^(https?:\/\/)?(www\.)?(paypal\.me|paypal\.com\/paypalme)\//i, '').replace(/^@/, '').replace(/[/?#].*$/, ''); }
function shopPay(s) {
  s = s || {};
  const pp = ppUser(s.pp), iban = String(s.iban || '').replace(/\s+/g, '').toUpperCase();
  const sh = s.ship === '' || s.ship == null ? NaN : Math.round(Number(String(s.ship).replace(',', '.')) * 100) / 100;
  return {
    pp: /^[A-Za-z0-9._-]{2,40}$/.test(pp) ? pp : '',
    iban: ibanOk(iban) ? iban : '',
    ibn: String(s.ibn || '').trim().slice(0, 70),
    pick: s.pick !== false,
    ship: Number.isFinite(sh) && sh >= 0 && sh < 1000 ? sh : null, // null: solo ritiro in negozio
  };
}
