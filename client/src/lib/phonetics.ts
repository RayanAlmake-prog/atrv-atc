// ICAO radiotelephony number/letter handling: speaking and parsing.
const DIGITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
export const NATO: Record<string, string> = {
  A: 'Alfa', B: 'Bravo', C: 'Charlie', D: 'Delta', E: 'Echo', F: 'Foxtrot', G: 'Golf', H: 'Hotel', I: 'India', J: 'Juliett', K: 'Kilo', L: 'Lima', M: 'Mike',
  N: 'November', O: 'Oscar', P: 'Papa', Q: 'Quebec', R: 'Romeo', S: 'Sierra', T: 'Tango', U: 'Uniform', V: 'Victor', W: 'Whiskey', X: 'X-ray', Y: 'Yankee', Z: 'Zulu',
};

export const sayDigits = (s: string | number) =>
  String(s).split('').map(c => (/\d/.test(c) ? DIGITS[+c] : c === '.' ? 'decimal' : NATO[c.toUpperCase()] ?? c)).join(' ');

export const sayLetters = (s: string) => s.toUpperCase().split('').map(c => NATO[c] ?? (/\d/.test(c) ? DIGITS[+c] : c)).join(' ');

/** Altitude: below transition → feet with thousands/hundreds; above → flight level. */
export function sayAltitude(ft: number, transitionAlt = 18000): string {
  if (ft >= transitionAlt) return `flight level ${sayDigits(String(Math.round(ft / 100)).padStart(3, '0'))}`;
  const th = Math.floor(ft / 1000), hu = Math.round((ft % 1000) / 100);
  const parts: string[] = [];
  if (th) parts.push(`${sayDigits(th)} thousand`);
  if (hu) parts.push(`${DIGITS[hu]} hundred`);
  return `${parts.join(' ') || 'zero'} feet`;
}
export const fmtAltitude = (ft: number, ta = 18000) => (ft >= ta ? `FL${String(Math.round(ft / 100)).padStart(3, '0')}` : `${ft.toLocaleString('en-US')} ft`);

export const sayHeading = (h: number) => `heading ${sayDigits(String(Math.round(h) % 360 || 360).padStart(3, '0'))}`;

export function sayRunway(id: string) {
  const m = id.toUpperCase().match(/^(\d{1,2})([LRC]?)$/);
  if (!m) return `runway ${sayLetters(id)}`;
  const side = { L: ' left', R: ' right', C: ' center', '': '' }[m[2] as 'L' | 'R' | 'C' | ''];
  return `runway ${sayDigits(m[1].padStart(2, '0'))}${side}`;
}

export function fmtFreq(mhz: number) {
  const s = mhz.toFixed(3);
  return s.endsWith('00') ? mhz.toFixed(1) : s.endsWith('0') ? mhz.toFixed(2) : s;
}
export const sayFreq = (mhz: number) => sayDigits(fmtFreq(mhz));
export const saySquawk = (code: string) => sayDigits(code);
export const sayQnh = (q: number) => `QNH ${sayDigits(Math.round(q))}`;
export function sayWind(dir: number | 'VRB' | null, kt: number) {
  if (!kt || kt < 1) return 'wind calm';
  return dir === 'VRB' || dir == null ? `wind variable, ${sayDigits(kt)} knots` : `wind ${sayDigits(String(dir).padStart(3, '0'))} degrees, ${sayDigits(kt)} knots`;
}

// --------------------------------------------------------------- parsing
const WORDNUM: Record<string, string> = {
  zero: '0', oh: '0', o: '0', one: '1', won: '1', two: '2', too: '2', three: '3', tree: '3', four: '4', fower: '4', for: '4', five: '5', fife: '5',
  six: '6', seven: '7', eight: '8', ait: '8', nine: '9', niner: '9', ten: '10', eleven: '11', twelve: '12', thirteen: '13', fourteen: '14',
  fifteen: '15', sixteen: '16', seventeen: '17', eighteen: '18', nineteen: '19', twenty: '20', thirty: '30', forty: '40', fifty: '50',
};
const PHON_LETTER: Record<string, string> = Object.fromEntries(Object.entries(NATO).map(([k, v]) => [v.toLowerCase().replace('-', ''), k]));
PHON_LETTER['alpha'] = 'A'; PHON_LETTER['juliet'] = 'J'; PHON_LETTER['xray'] = 'X';

/**
 * Normalises a pilot transcript: lower-case, spoken digits → numerals,
 * consecutive digits merged, "thousand/hundred" expanded, "decimal/point" → ".".
 */
export function normalize(text: string): string {
  let t = ` ${text.toLowerCase()} `
    .replace(/(\d),(\d{3})\b/g, '$1$2')
    .replace(/[,;:!?"]/g, ' ')
    .replace(/\bflight\s*level\b/g, ' fl ')
    .replace(/\bf\.?\s?l\.?\s?(?=\d)/g, ' fl ')
    .replace(/\b(\d+)\s*(?:ft|feet|foot)\b/g, '$1 feet')
    .replace(/-/g, ' ');
  // words → digits (a "for"/"to"/"oh" only counts when next to another number word)
  const toks = t.split(/\s+/).filter(Boolean);
  const isNumWord = (w?: string) => !!w && (w in WORDNUM || /^\d+$/.test(w));
  const out: string[] = [];
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i];
    if (w in WORDNUM && (!['for', 'to', 'too', 'oh', 'o', 'won'].includes(w) || isNumWord(toks[i - 1]) || isNumWord(toks[i + 1]))) out.push(WORDNUM[w]);
    else out.push(w);
  }
  // merge "20 5" style compound numbers (twenty five) and runs of single digits
  // Only runs of single spoken digits are merged ("one two three" → 123); numbers that were
  // already written as numerals by the recogniser are kept apart.
  const merged: string[] = [];
  let run = false;
  for (let i = 0; i < out.length; i++) {
    const w = out[i];
    const prev = merged[merged.length - 1];
    if (/^\d$/.test(w) && prev && /^[2-5]0$/.test(prev) && !run && !/^\d$/.test(out[i + 1] ?? '')) { merged[merged.length - 1] = String(+prev + +w); continue; }
    const single = /^\d$/.test(w);
    if (single && run && !(['thousand', 'hundred'].includes(out[i + 1] ?? '') && prev.length > 1)) { merged[merged.length - 1] = prev + w; continue; }
    merged.push(w);
    run = single;
  }
  // thousand / hundred
  const res: string[] = [];
  for (let i = 0; i < merged.length; i++) {
    const w = merged[i];
    if (/^\d+$/.test(w) && merged[i + 1] === 'thousand') {
      let v = +w * 1000; i++;
      if (/^\d$/.test(merged[i + 1] ?? '') && merged[i + 2] === 'hundred') { v += +merged[i + 1] * 100; i += 2; }
      res.push(String(v)); continue;
    }
    if (/^\d+$/.test(w) && merged[i + 1] === 'hundred' && !/^\d/.test(res[res.length - 1] ?? '')) { res.push(String(+w * 100)); i++; continue; }
    // decimal
    if ((w === 'decimal' || w === 'point' || w === 'dot') && /^\d+$/.test(res[res.length - 1] ?? '') && /^\d+$/.test(merged[i + 1] ?? '')) {
      res[res.length - 1] = `${res[res.length - 1]}.${merged[i + 1]}`; i++; continue;
    }
    res.push(w);
  }
  return ` ${res.join(' ')} `;
}

export interface Extracted {
  altitudes: number[]; flightLevels: number[]; headings: number[]; runways: string[]; squawks: string[];
  freqs: number[]; qnh: number[]; speeds: number[]; letters: string[];
}

export function extract(norm: string): Extracted {
  const all = (re: RegExp) => [...norm.matchAll(re)];
  const flightLevels = all(/\bfl\s?(\d{2,3})\b/g).map(m => +m[1] * 100);
  const altitudes = [
    ...all(/\b(?:altitude|climb|descend|maintain|to|passing|at|leaving|level)\s+(\d{3,5})(?:\s+feet)?\b/g).map(m => +m[1]),
    ...all(/\b(\d{3,5})\s+feet\b/g).map(m => +m[1]),
  ].filter(v => v >= 500 && v <= 45000 && v % 100 === 0);
  const headings = all(/\bheading\s+(\d{1,3})\b/g).map(m => +m[1]).filter(h => h <= 360);
  const runways = all(/\brunway\s+(\d{1,2})\s*(left|right|center|centre|l|r|c)?\b/g).map(m => {
    const n = m[1].padStart(2, '0');
    const s = m[2] ? m[2][0].toUpperCase() : '';
    return n + s;
  });
  const squawks = all(/\b(?:squawk(?:ing)?|code|transponder)\s+([0-7]{4})\b/g).map(m => m[1]);
  const freqs = all(/\b(1[1-3]\d)\.(\d{1,3})\b/g).map(m => +`${m[1]}.${m[2]}`)
    .concat(all(/\b(1[1-3]\d)(\d{1,3})\b/g).filter(m => m[0].length >= 4 && m[0].length <= 6 && /\b(contact|monitor|frequency|on)\b/.test(norm)).map(m => +`${m[1]}.${m[2]}`))
    .filter(f => f >= 118 && f < 137);
  const qnh = all(/\b(?:qnh|altimeter|q)\s+(\d{3,4})\b/g).map(m => +m[1]);
  const speeds = all(/\b(?:speed|reduce|increase|maintain)\s+(\d{2,3})\s*(?:knots|kts|kt)?\b/g).map(m => +m[1]);
  const letters = norm.split(/\s+/).map(w => PHON_LETTER[w]).filter(Boolean) as string[];
  return { altitudes, flightLevels, headings, runways, squawks, freqs, qnh, speeds, letters };
}

/** Levenshtein-based fuzzy contains for callsign telephony recognition. */
export function fuzzyIncludes(hay: string, needle: string, maxDist = 2): boolean {
  if (!needle) return false;
  const words = hay.split(/\s+/);
  const nWords = needle.toLowerCase().split(/\s+/);
  for (let i = 0; i + nWords.length <= words.length; i++) {
    const cand = words.slice(i, i + nWords.length).join(' ');
    if (lev(cand, nWords.join(' ')) <= Math.min(maxDist, Math.floor(needle.length / 4))) return true;
  }
  return false;
}
function lev(a: string, b: string) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return dp[a.length][b.length];
}
