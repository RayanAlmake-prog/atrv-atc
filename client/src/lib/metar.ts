// Minimal but robust METAR decoder (ICAO Annex 3 / WMO FM-15 format).
export interface Metar {
  raw: string; station: string; time: Date | null;
  windDir: number | 'VRB' | null; windKt: number; gustKt: number | null;
  visibility: string | null; visM: number | null;
  clouds: { cover: string; baseFt: number | null; type?: string }[];
  tempC: number | null; dewC: number | null; qnh: number | null; wx: string[]; cavok: boolean;
}

export function decodeMetar(raw: string, ref = new Date()): Metar {
  const toks = raw.trim().replace(/=$/, '').split(/\s+/);
  const m: Metar = { raw: raw.trim(), station: '', time: null, windDir: null, windKt: 0, gustKt: null, visibility: null, visM: null, clouds: [], tempC: null, dewC: null, qnh: null, wx: [], cavok: false };
  let i = 0;
  if (/^(METAR|SPECI)$/.test(toks[i])) i++;
  if (/^[A-Z]{4}$/.test(toks[i])) m.station = toks[i++];
  const t = toks[i]?.match(/^(\d{2})(\d{2})(\d{2})Z$/);
  if (t) {
    const d = new Date(Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), +t[1], +t[2], +t[3]));
    if (d.getTime() - ref.getTime() > 2 * 864e5) d.setUTCMonth(d.getUTCMonth() - 1);
    m.time = d; i++;
  }
  for (; i < toks.length; i++) {
    const s = toks[i];
    if (s === 'RMK' || s === 'TEMPO' || s === 'BECMG' || s === 'NOSIG') break;
    let r: RegExpMatchArray | null;
    if ((r = s.match(/^(\d{3}|VRB)(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/))) {
      const f = r[4] === 'MPS' ? 1.94384 : 1;
      m.windDir = r[1] === 'VRB' ? 'VRB' : +r[1]; m.windKt = Math.round(+r[2] * f); m.gustKt = r[3] ? Math.round(+r[3] * f) : null;
    } else if (s === 'CAVOK') { m.cavok = true; m.visibility = '10 km or more'; m.visM = 10000; }
    else if (/^\d{4}$/.test(s) && m.visM == null) { m.visM = +s; m.visibility = +s >= 9999 ? '10 km or more' : `${+s} m`; }
    else if ((r = s.match(/^(\d+)?(?:\s?(\d)\/(\d))?SM$/)) || (r = s.match(/^(\d)\/(\d)SM$/))) {
      const sm = s.includes('/') ? (() => { const [a, b] = s.replace('SM', '').split('/'); return +a / +b; })() : parseFloat(s);
      m.visM = Math.round(sm * 1609); m.visibility = `${s.replace('SM', '')} SM`;
    } else if ((r = s.match(/^(FEW|SCT|BKN|OVC|VV)(\d{3}|\/\/\/)(CB|TCU)?$/))) {
      m.clouds.push({ cover: r[1], baseFt: r[2] === '///' ? null : +r[2] * 100, type: r[3] });
    } else if (/^(NSC|NCD|SKC|CLR)$/.test(s)) m.clouds.push({ cover: s, baseFt: null });
    else if ((r = s.match(/^(M?\d{2})\/(M?\d{2})?$/))) {
      const p = (x?: string) => (x == null ? null : x.startsWith('M') ? -+x.slice(1) : +x);
      m.tempC = p(r[1]); m.dewC = p(r[2]);
    } else if ((r = s.match(/^Q(\d{4})$/))) m.qnh = +r[1];
    else if ((r = s.match(/^A(\d{4})$/))) m.qnh = Math.round((+r[1] / 100) * 33.8639);
    else if (/^[-+]?(VC)?(MI|PR|BC|DR|BL|SH|TS|FZ)?(DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|VA|DU|SA|HZ|PO|SQ|FC|SS|DS)+$/.test(s)) m.wx.push(s);
  }
  return m;
}

const COVER: Record<string, string> = { FEW: 'Few', SCT: 'Scattered', BKN: 'Broken', OVC: 'Overcast', VV: 'Vertical visibility', NSC: 'No significant cloud', NCD: 'No cloud detected', SKC: 'Sky clear', CLR: 'Clear' };
export const cloudText = (c: Metar['clouds'][number]) => `${COVER[c.cover] ?? c.cover}${c.baseFt != null ? ` ${c.baseFt.toLocaleString('en-US')} ft` : ''}${c.type ? ` ${c.type}` : ''}`;

/** Flight category per FAA definitions (ceiling = lowest BKN/OVC/VV). */
export function flightCategory(m: Metar): 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | null {
  const ceil = m.clouds.filter(c => ['BKN', 'OVC', 'VV'].includes(c.cover) && c.baseFt != null).map(c => c.baseFt!)[0] ?? Infinity;
  const vis = m.visM == null ? null : m.visM / 1609;
  if (vis == null && ceil === Infinity) return null;
  const v = vis ?? 99;
  if (ceil < 500 || v < 1) return 'LIFR';
  if (ceil < 1000 || v < 3) return 'IFR';
  if (ceil <= 3000 || v <= 5) return 'MVFR';
  return 'VFR';
}

export function ageMinutes(m: Metar, now = new Date()) { return m.time ? Math.round((now.getTime() - m.time.getTime()) / 60000) : null; }
