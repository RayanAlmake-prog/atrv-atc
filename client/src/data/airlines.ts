// Airline ICAO designators and radiotelephony callsigns (ICAO Doc 8585 designators, as publicly listed).
export interface Airline { icao: string; iata: string; name: string; tel: string; country: string }

export const AIRLINES: Airline[] = [
  ['SVA', 'SV', 'Saudia', 'SAUDIA', 'SA'], ['FAD', 'F3', 'flyadeal', 'FLYADEAL', 'SA'], ['KNE', 'XY', 'flynas', 'NAS EXPRESS', 'SA'],
  ['RXI', 'RX', 'Riyadh Air', 'RIYADH AIR', 'SA'], ['SVS', '', 'Saudia Private Aviation', 'SAUDIA SPECIAL', 'SA'],
  ['UAE', 'EK', 'Emirates', 'EMIRATES', 'AE'], ['ETD', 'EY', 'Etihad Airways', 'ETIHAD', 'AE'], ['FDB', 'FZ', 'flydubai', 'SKYDUBAI', 'AE'],
  ['ABY', 'G9', 'Air Arabia', 'ARABIA', 'AE'], ['QTR', 'QR', 'Qatar Airways', 'QATARI', 'QA'], ['GFA', 'GF', 'Gulf Air', 'GULF AIR', 'BH'],
  ['KAC', 'KU', 'Kuwait Airways', 'KUWAITI', 'KW'], ['OMA', 'WY', 'Oman Air', 'OMAN AIR', 'OM'], ['RJA', 'RJ', 'Royal Jordanian', 'JORDANIAN', 'JO'],
  ['MSR', 'MS', 'EgyptAir', 'EGYPTAIR', 'EG'], ['MEA', 'ME', 'Middle East Airlines', 'CEDAR JET', 'LB'], ['THY', 'TK', 'Turkish Airlines', 'TURKISH', 'TR'],
  ['PGT', 'PC', 'Pegasus Airlines', 'SUNTURK', 'TR'], ['BAW', 'BA', 'British Airways', 'SPEEDBIRD', 'GB'], ['VIR', 'VS', 'Virgin Atlantic', 'VIRGIN', 'GB'],
  ['EZY', 'U2', 'easyJet', 'EASY', 'GB'], ['RYR', 'FR', 'Ryanair', 'RYANAIR', 'IE'], ['EIN', 'EI', 'Aer Lingus', 'SHAMROCK', 'IE'],
  ['AFR', 'AF', 'Air France', 'AIRFRANS', 'FR'], ['DLH', 'LH', 'Lufthansa', 'LUFTHANSA', 'DE'], ['KLM', 'KL', 'KLM', 'KLM', 'NL'],
  ['SWR', 'LX', 'Swiss', 'SWISS', 'CH'], ['AUA', 'OS', 'Austrian Airlines', 'AUSTRIAN', 'AT'], ['IBE', 'IB', 'Iberia', 'IBERIA', 'ES'],
  ['VLG', 'VY', 'Vueling', 'VUELING', 'ES'], ['ITY', 'AZ', 'ITA Airways', 'ITARROW', 'IT'], ['SAS', 'SK', 'SAS', 'SCANDINAVIAN', 'SE'],
  ['FIN', 'AY', 'Finnair', 'FINNAIR', 'FI'], ['TAP', 'TP', 'TAP Air Portugal', 'AIR PORTUGAL', 'PT'], ['LOT', 'LO', 'LOT Polish Airlines', 'LOT', 'PL'],
  ['WZZ', 'W6', 'Wizz Air', 'WIZZ AIR', 'HU'], ['AAL', 'AA', 'American Airlines', 'AMERICAN', 'US'], ['DAL', 'DL', 'Delta Air Lines', 'DELTA', 'US'],
  ['UAL', 'UA', 'United Airlines', 'UNITED', 'US'], ['SWA', 'WN', 'Southwest Airlines', 'SOUTHWEST', 'US'], ['JBU', 'B6', 'JetBlue', 'JETBLUE', 'US'],
  ['ASA', 'AS', 'Alaska Airlines', 'ALASKA', 'US'], ['FFT', 'F9', 'Frontier Airlines', 'FRONTIER FLIGHT', 'US'], ['NKS', 'NK', 'Spirit Airlines', 'SPIRIT WINGS', 'US'],
  ['ACA', 'AC', 'Air Canada', 'AIR CANADA', 'CA'], ['WJA', 'WS', 'WestJet', 'WESTJET', 'CA'], ['AMX', 'AM', 'Aeroméxico', 'AEROMEXICO', 'MX'],
  ['TAM', 'LA', 'LATAM Brasil', 'TAM', 'BR'], ['QFA', 'QF', 'Qantas', 'QANTAS', 'AU'], ['ANZ', 'NZ', 'Air New Zealand', 'NEW ZEALAND', 'NZ'],
  ['SIA', 'SQ', 'Singapore Airlines', 'SINGAPORE', 'SG'], ['CPA', 'CX', 'Cathay Pacific', 'CATHAY', 'HK'], ['JAL', 'JL', 'Japan Airlines', 'JAPANAIR', 'JP'],
  ['ANA', 'NH', 'All Nippon Airways', 'ALL NIPPON', 'JP'], ['KAL', 'KE', 'Korean Air', 'KOREANAIR', 'KR'], ['CCA', 'CA', 'Air China', 'AIR CHINA', 'CN'],
  ['CES', 'MU', 'China Eastern', 'CHINA EASTERN', 'CN'], ['CSN', 'CZ', 'China Southern', 'CHINA SOUTHERN', 'CN'], ['AIC', 'AI', 'Air India', 'AIRINDIA', 'IN'],
  ['IGO', '6E', 'IndiGo', 'IFLY', 'IN'], ['PIA', 'PK', 'Pakistan International', 'PAKISTAN', 'PK'], ['THA', 'TG', 'Thai Airways', 'THAI', 'TH'],
  ['MAS', 'MH', 'Malaysia Airlines', 'MALAYSIAN', 'MY'], ['GIA', 'GA', 'Garuda Indonesia', 'INDONESIA', 'ID'], ['ETH', 'ET', 'Ethiopian Airlines', 'ETHIOPIAN', 'ET'],
  ['KQA', 'KQ', 'Kenya Airways', 'KENYA', 'KE'], ['SAA', 'SA', 'South African Airways', 'SPRINGBOK', 'ZA'], ['RAM', 'AT', 'Royal Air Maroc', 'ROYALAIR MAROC', 'MA'],
  ['FDX', 'FX', 'FedEx Express', 'FEDEX', 'US'], ['UPS', '5X', 'UPS Airlines', 'UPS', 'US'], ['GTI', '5Y', 'Atlas Air', 'GIANT', 'US'],
  ['CLX', 'CV', 'Cargolux', 'CARGOLUX', 'LU'], ['BOX', '3S', 'AeroLogic', 'GERMAN CARGO', 'DE'], ['NCA', 'KZ', 'Nippon Cargo Airlines', 'NIPPON CARGO', 'JP'],
].map(([icao, iata, name, tel, country]) => ({ icao, iata, name, tel, country }));

export const airlineByIcao = (code: string) => AIRLINES.find(a => a.icao === code.toUpperCase());

/** Splits "SVA123" → { airline, number }, or returns a registration-style callsign. */
export function parseCallsign(cs: string): { airline?: Airline; prefix: string; number: string; registration: boolean } {
  const c = cs.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = c.match(/^([A-Z]{3})(\d[0-9A-Z]{0,3})$/);
  if (m) return { airline: airlineByIcao(m[1]), prefix: m[1], number: m[2], registration: false };
  return { prefix: c, number: '', registration: true };
}

import { sayDigits, sayLetters } from '../lib/phonetics';
/** Radiotelephony callsign, e.g. SVA123 → "Saudia one two three"; HZABC → "Hotel Zulu Alfa Bravo Charlie". */
export function spokenCallsign(cs: string, abbreviated = false): string {
  const p = parseCallsign(cs);
  if (p.airline) {
    const tel = p.airline.tel.toLowerCase().replace(/\b\w/g, ch => ch.toUpperCase());
    return `${tel} ${sayDigits(p.number)}`;
  }
  if (abbreviated && p.prefix.length >= 5) return sayLetters(p.prefix[0] + p.prefix.slice(-2));
  return sayLetters(p.prefix);
}
export function displayCallsign(cs: string) {
  const p = parseCallsign(cs);
  return p.airline ? `${p.airline.tel} ${p.number}` : p.prefix;
}
