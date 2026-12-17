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

