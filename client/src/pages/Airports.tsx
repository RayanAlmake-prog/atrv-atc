import { useEffect, useState } from 'react';
import { useApp, useAsync, Loading, ErrorBox } from '../app';
import { PageHead, Src } from '../components/ui';
import { MapCanvas } from '../components/MapCanvas';
import { airport, runwaysOf, freqsOf, searchAirports, loadCountries, getOverrides, runwayHeading, surfaceName, AIP_PORTALS, EUROCONTROL_EAD, ICAO_LINK, type Airport, type Runway, type RunwayEnd } from '../data/store';
import { buildStations, unitOf } from '../atc/stations';
import { fmtLat, fmtLon, ftToM, distanceNm } from '../lib/geo';
import { decodeMetar, cloudText, flightCategory, ageMinutes } from '../lib/metar';

export function Airports() {
  const [q, setQ] = useState('');
  const res = useAsync(() => searchAirports(q, 40), [q]);
  const countries = useAsync(() => loadCountries(), []);
  return (
    <>
      <PageHead kicker="Reference" title="Airports & runways">Large and medium airports with an ICAO code, from OurAirports (community-maintained, public domain). Search by ICAO, IATA, city or name.</PageHead>
      <input value={q} onChange={e => setQ(e.target.value)} placeholder="e.g. OEJN, RUH, Dubai, Heathrow" aria-label="Search airports" className="mb" autoFocus />
      {res.loading && !res.data ? <Loading /> : (
        <div className="card tight"><table className="stack-t"><thead><tr><th>ICAO</th><th>IATA</th><th>Airport</th><th>City</th><th>Country</th><th>Type</th></tr></thead><tbody>
          {res.data?.map(a => <tr key={a.icao} className="click" onClick={() => (location.hash = `airport-${a.icao}`)}>
            <td data-l="ICAO"><a href={`#airport-${a.icao}`} className="mono">{a.icao}</a></td><td data-l="IATA" className="mono">{a.iata ?? ''}</td><td data-l="Airport">{a.name}</td><td data-l="City">{a.city ?? ''}</td><td data-l="Country">{countries.data?.[a.country] ?? a.country}</td><td data-l="Type"><span className="pill">{a.type === 'L' ? 'Large' : 'Medium'}</span></td></tr>)}
        </tbody></table>{res.data?.length === 0 && <div className="empty">No airport matches “{q}”.</div>}</div>
      )}
    </>
  );
}

export function AirportPhoto({ ap }: { ap: Airport }) {
  const { p } = useApp();
  const ov = getOverrides().images?.[ap.icao];
  const img = useAsync(async () => ov ?? (p.airportImage ? await p.airportImage(ap.icao) : null), [ap.icao]);
  const [broken, setBroken] = useState(false);
  if (img.loading) return <div className="photo-missing">Looking for a verified photo…</div>;
  if (!img.data || broken) return (
    <div className="photo-missing" role="img" aria-label={`No verified photo of ${ap.name}`}>
      <div><b>No verified photo of {ap.name}</b><br /><small>{p.airportImage || ov ? 'No freely-licensed image is linked to this airport in Wikidata.' : 'Photos are looked up on Wikimedia Commons by the ATRV server; not available in this deployment.'} ATRV never shows a photo of another airport in its place.</small></div>
    </div>
  );
  return (
    <figure style={{ margin: 0 }}>
      <img className="photo" src={img.data.url} alt={`${ap.name} (${ap.icao})`} loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />
      <figcaption className="small" style={{ marginTop: 6 }}>Photo: {img.data.credit} · {img.data.license} · {(img.data as any).page ? <a href={(img.data as any).page} target="_blank" rel="noreferrer">{img.data.source}</a> : img.data.source}</figcaption>
    </figure>
  );
}

export function WeatherBlock({ icao }: { icao: string }) {
  const { p } = useApp();
  const wx = useAsync(async () => (p.weather ? p.weather(icao) : null), [icao]);
  if (!p.weather) return <div className="note small">Live METAR/TAF needs the ATRV server. Use the <a href={`#weather-${icao}`}>weather page</a> to decode a METAR you paste.</div>;
  if (wx.loading) return <p className="small">Loading weather…</p>;
  if (wx.error) return <div className="note warn small">Weather unavailable: {wx.error}</div>;
  const d = wx.data!;
  if (!d.metar) return <div className="note warn small">No current METAR for {icao}. {d.errors?.join(' ')}</div>;
  const m = decodeMetar(d.metar.raw); const age = ageMinutes(m);
  return (
    <div>
      {age != null && age > 90 && <div className="note warn small mb">This METAR is {Math.round(age / 60 * 10) / 10} h old — it may not reflect current conditions.</div>}
      <div className="ex">{d.metar.raw}</div>
      <dl className="kv mt"><dt>Wind</dt><dd>{m.windDir === null ? '—' : m.windDir === 'VRB' ? `Variable ${m.windKt} kt` : `${String(m.windDir).padStart(3, '0')}° / ${m.windKt} kt${m.gustKt ? ` gusting ${m.gustKt}` : ''}`}</dd><dt>Visibility</dt><dd>{m.visibility ?? '—'}</dd><dt>Cloud</dt><dd>{m.cavok ? 'CAVOK' : m.clouds.map(cloudText).join(', ') || '—'}</dd><dt>Temp / dew</dt><dd>{m.tempC ?? '—'}°C / {m.dewC ?? '—'}°C</dd><dt>QNH</dt><dd>{m.qnh ?? '—'} hPa</dd><dt>Category</dt><dd>{flightCategory(m) ?? '—'}</dd></dl>
      {d.taf && <><h3 className="mt">TAF</h3><div className="ex">{d.taf.raw}</div></>}
      <Src>{d.source} · observed {m.time?.toISOString().slice(0, 16).replace('T', ' ')}Z ({age} min ago) · fetched {new Date(d.fetched).toISOString().slice(11, 16)}Z</Src>
    </div>
  );
}

const fmtFt = (v: number | null | undefined) => (v == null ? '—' : `${Math.round(v).toLocaleString()} ft (${Math.round(ftToM(v)).toLocaleString()} m)`);

export function AirportPage({ icao }: { icao: string }) {
  const data = useAsync(async () => {
    const ap = await airport(icao);
    if (!ap) return null;
    const [rwys, freqs, countries] = await Promise.all([runwaysOf(icao), freqsOf(icao), loadCountries()]);
    return { ap, rwys, freqs, country: countries[ap.country] ?? ap.country, st: buildStations(ap, freqs) };
  }, [icao]);
  if (data.loading) return <Loading />;
  if (data.error) return <ErrorBox msg={data.error} />;
  if (!data.data) return <div className="card"><h1>{icao}</h1><p>Not in the database (only large/medium airports with an ICAO code are included). <a href="#airports">Search airports</a></p></div>;
  const { ap, rwys, freqs, country, st } = data.data;
  const longest = Math.max(1, ...rwys.map(r => r.len ?? 0));
  const portal = AIP_PORTALS[ap.country];
  const ov = getOverrides();
  const units = Object.values(st.units).filter(Boolean);
  return (
    <>
      <PageHead kicker={`${ap.icao}${ap.iata ? ' · ' + ap.iata : ''} · ${ap.type === 'L' ? 'Large airport' : 'Medium airport'}`} title={ap.name} actions={<><a className="btn" href={`#weather-${ap.icao}`}>Weather</a><a className="btn primary" href="#flight-new">Plan a flight</a></>}>{ap.city ? `${ap.city}, ` : ''}{country}</PageHead>
      <div className="grid g2">
        <AirportPhoto ap={ap} />
        <div className="fig" style={{ minHeight: 300 }}>
          <MapCanvas center={ap} rangeNm={Math.max(1.2, (longest / 6076) * 0.85)} runways={{ rwys, ap }} showAirports={false} ariaLabel={`Runway layout of ${ap.name}`} />
          <div className="over" style={{ left: 10, top: 10, right: 120 }}><span className="pill" style={{ whiteSpace: 'normal' }}>Runway layout from threshold coordinates · not an official chart · no taxiways</span></div>
        </div>
      </div>
      <div className="grid g3 mt">
        <div className="card"><h3>Airport data</h3><dl className="kv"><dt>ICAO</dt><dd className="mono">{ap.icao}</dd><dt>IATA</dt><dd className="mono">{ap.iata ?? '—'}</dd><dt>City</dt><dd>{ap.city ?? '—'}</dd><dt>Country</dt><dd>{country}</dd><dt>Position</dt><dd className="mono">{fmtLat(ap.lat)} {fmtLon(ap.lon)}</dd><dt>Elevation</dt><dd>{fmtFt(ap.elev)}</dd><dt>Transition alt.</dt><dd>{st.ta.toLocaleString()} ft{st.taAssumed ? ' (assumed — verify in AIP)' : ''}</dd><dt>Scheduled service</dt><dd>{ap.sched ? 'Yes' : 'No'}</dd>{ap.web && <><dt>Website</dt><dd><a href={ap.web} target="_blank" rel="noreferrer">{new URL(ap.web).hostname}</a></dd></>}</dl><Src>OurAirports (community data)</Src></div>
        <div className="card"><h3>ATC units available</h3>
          {units.length ? <div className="st-list">{units.map(u => <div key={u!.key} className="st-item"><span>{u!.name}<br /><small>{u!.freqSource === 'published' ? 'Published frequency' : u!.note}</small></span><span className={`pill ${u!.freqSource === 'published' ? 'ok' : 'warn'}`}>{u!.freqSource === 'published' ? 'PUB' : 'SIM'}</span><span className="mono">{u!.freq?.toFixed(3) ?? '—'}</span></div>)}</div> : <p className="small">No ATC frequencies recorded.</p>}
          <p className="small mt">Only units with a published frequency are used. Missing units are not invented: their duties pass to the unit that normally covers them.</p>
        </div>
        <div className="card"><h3>Weather</h3><WeatherBlock icao={ap.icao} /></div>
      </div>
      <div className="card mt">
        <h2>Runways</h2>
        {rwys.length ? <table className="stack-t"><thead><tr><th>Runway</th><th className="num">Length</th><th className="num">Width</th><th>Surface</th><th className="num">Headings (true)</th><th>Lighting</th><th /></tr></thead><tbody>
          {rwys.map((r, i) => <tr key={i}><td data-l="Runway" className="mono"><b>{r.le.id}{r.he.id ? '/' + r.he.id : ''}</b></td><td data-l="Length" className="num">{fmtFt(r.len)}</td><td data-l="Width" className="num">{r.wid ? `${r.wid} ft` : '—'}</td><td data-l="Surface">{surfaceName(r.surf)}</td><td data-l="Headings" className="num mono">{[r.le, r.he].map(e => (e.hdg != null ? Math.round(e.hdg) + '°' : '—')).join(' / ')}</td><td data-l="Lighting">{r.lit ? 'Lighted' : 'Not recorded'}</td>
            <td><a href={`#runway-${ap.icao}-${r.le.id}`}>{r.le.id}</a>{r.he.id && <> · <a href={`#runway-${ap.icao}-${r.he.id}`}>{r.he.id}</a></>}</td></tr>)}
        </tbody></table> : <p className="small">No runway data.</p>}
        <Src>OurAirports runways.csv (retrieved 2026-12-03). Declared distances and ILS data come only from the State AIP — see runway pages.</Src>
      </div>
      <div className="grid g2 mt">
        <div className="card"><h2>Frequencies</h2>
          {freqs.length ? <table><thead><tr><th>Type</th><th>Description</th><th className="num">MHz</th></tr></thead><tbody>
            {freqs.map((f, i) => <tr key={i}><td className="mono">{f.type}{unitOf(f.type) ? '' : ''}</td><td>{f.desc ?? ''}</td><td className="num mono">{f.mhz.toFixed(3)}</td></tr>)}
          </tbody></table> : <p className="small">No frequencies recorded.</p>}
          <Src>{freqs[0]?.source === 'OurAirports' || !freqs.length ? 'OurAirports airport-frequencies.csv, retrieved 2026-12-03. Community data: verify against the AIP before relying on it.' : `${freqs[0].source}${freqs[0].updated ? ', updated ' + freqs[0].updated : ''}`}</Src>
        </div>
        <div className="card"><h2>Charts & official sources</h2>
          <p className="small">ATRV does not redistribute aeronautical charts (they are copyrighted by the publishing State). Use the official sources:</p>
          <ul>
            {portal && <li><a href={portal.url} target="_blank" rel="noreferrer">{portal.name}</a></li>}
            {['GB', 'FR', 'DE', 'IE', 'NL', 'ES', 'IT', 'BE', 'AT', 'CH', 'PT', 'GR', 'PL', 'SE', 'NO', 'DK', 'FI'].includes(ap.country) && <li><a href={EUROCONTROL_EAD.url} target="_blank" rel="noreferrer">{EUROCONTROL_EAD.name}</a></li>}
            <li><a href={`https://ourairports.com/airports/${ap.icao}/`} target="_blank" rel="noreferrer">OurAirports page for {ap.icao}</a></li>
            {ap.wiki && <li><a href={ap.wiki} target="_blank" rel="noreferrer">Wikipedia</a></li>}
            {!portal && <li><a href={ICAO_LINK.url} target="_blank" rel="noreferrer">ICAO — find the State AIP of {country}</a></li>}
          </ul>
          {ov.procedures?.[ap.icao] && <p className="small">SIDs: {ov.procedures[ap.icao].sids.join(', ') || '—'} · STARs: {ov.procedures[ap.icao].stars.join(', ') || '—'} <br />Source: {ov.procedures[ap.icao].source}, {ov.procedures[ap.icao].updated}</p>}
        </div>
      </div>
    </>
  );
}

export function RunwayPage({ icao, rwy }: { icao: string; rwy: string }) {
  const data = useAsync(async () => {
    const ap = await airport(icao); if (!ap) return null;
    const rwys = await runwaysOf(icao);
    const r = rwys.find(x => x.le.id.toUpperCase() === rwy.toUpperCase() || x.he.id?.toUpperCase() === rwy.toUpperCase());
    return r ? { ap, rwys, r } : null;
  }, [icao, rwy]);
  const [cmp, setCmp] = useState<{ label: string; len: number; wid: number | null }[]>([]);
  useEffect(() => setCmp([]), [icao, rwy]);
  if (data.loading) return <Loading />;
  if (!data.data) return <div className="card"><h1>Runway {rwy} at {icao}</h1><p>Not found. <a href={`#airport-${icao}`}>Back to the airport</a></p></div>;
  const { ap, rwys, r } = data.data;
  const isLe = r.le.id.toUpperCase() === rwy.toUpperCase();
  const end: RunwayEnd = isLe ? r.le : r.he, opp: RunwayEnd = isLe ? r.he : r.le;
  const ov = getOverrides().runways?.[`${ap.icao}/${end.id}`];
  const slope = end.elev != null && opp.elev != null && r.len ? ((opp.elev - end.elev) / r.len) * 100 : null;
  const hdg = runwayHeading(end);
  const longest = Math.max(...rwys.map(x => x.len ?? 0), ...cmp.map(c => c.len));
  const addCompare = async (code: string) => {
    const [ic, rw] = code.toUpperCase().split(/[\s/-]+/);
    const rs = await runwaysOf(ic); const x = rs.find(y => y.le.id === rw || y.he.id === rw) ?? rs.sort((a, b) => (b.len ?? 0) - (a.len ?? 0))[0];
    if (x?.len) setCmp(c => [...c, { label: `${ic} ${x.le.id}/${x.he.id}`, len: x.len!, wid: x.wid }]);
  };
  const Decl = ({ k, label }: { k: 'tora' | 'toda' | 'asda' | 'lda'; label: string }) => <><dt>{label}</dt><dd>{ov?.[k] != null ? `${ov[k]!.toLocaleString()} m` : <span className="pill warn">Requires AIP</span>}</dd></>;
  return (
    <>
      <PageHead kicker={`${ap.icao} · ${ap.name}`} title={`Runway ${end.id}`} actions={<a className="btn" href={`#airport-${ap.icao}`}>Airport</a>}>Opposite end {opp.id || '—'} · {surfaceName(r.surf)}</PageHead>
      <div className="grid g2">
        <div className="card">
          <h3>Physical characteristics</h3>
          <dl className="kv">
            <dt>Designation</dt><dd className="mono">{end.id}{opp.id ? ` (reciprocal ${opp.id})` : ''}</dd>
            <dt>Length</dt><dd>{fmtFt(r.len)}</dd><dt>Width</dt><dd>{r.wid ? `${r.wid} ft (${Math.round(ftToM(r.wid))} m)` : '—'}</dd>
            <dt>True heading</dt><dd>{end.hdg != null ? `${end.hdg.toFixed(1)}°` : hdg != null ? `≈${hdg}° (from designator)` : '—'}</dd>
            <dt>Threshold elevation</dt><dd>{fmtFt(end.elev)}</dd>
            <dt>Threshold position</dt><dd className="mono">{end.lat != null && end.lon != null ? `${fmtLat(end.lat)} ${fmtLon(end.lon)}` : '—'}</dd>
            <dt>Displaced threshold</dt><dd>{end.dthr ? `${end.dthr.toLocaleString()} ft` : end.dthr === 0 ? 'None' : 'Not recorded'}</dd>
            <dt>Average slope</dt><dd>{slope != null ? `${slope > 0 ? '+' : ''}${slope.toFixed(2)} % (${slope > 0 ? 'uphill' : slope < 0 ? 'downhill' : 'level'})` : 'Not available'}<br /><small>Computed from the two threshold elevations; not the AIP profile.</small></dd>
            <dt>Surface</dt><dd>{surfaceName(r.surf)}</dd>
          </dl>
          <Src>OurAirports (community data, retrieved 2026-12-03)</Src>
        </div>
        <div className="card">
          <h3>Declared distances, lighting & ILS</h3>
          <dl className="kv"><Decl k="tora" label="TORA" /><Decl k="toda" label="TODA" /><Decl k="asda" label="ASDA" /><Decl k="lda" label="LDA" />
            <dt>Lighting</dt><dd>{ov?.lighting ?? (r.lit ? 'Lighted (type not recorded)' : 'Not recorded')}</dd>
            <dt>ILS</dt><dd>{ov?.ils ?? <span className="pill warn">Unknown — check AIP</span>}</dd></dl>
          {ov ? <Src>{ov.source}, updated {ov.updated}</Src> : <p className="small mt">Declared distances and ILS data are published only in the State AIP (AD 2.13 / AD 2.19). They are not in open datasets, so ATRV does not estimate them. An administrator can enter official values with their source.</p>}
        </div>
      </div>
      <div className="grid g2 mt">
        <div className="fig" style={{ minHeight: 320 }}><MapCanvas center={end.lat != null && opp.lat != null ? { lat: (end.lat + opp.lat!) / 2, lon: (end.lon! + opp.lon!) / 2 } : ap} rangeNm={Math.max(0.8, ((r.len ?? 8000) / 6076) * 0.7)} runways={{ rwys: [r], ap }} showAirports={false} ariaLabel={`Diagram of runway ${end.id}`} /></div>
        <div className="card">
          <h3>Comparison</h3>
          <div className="rwy-bars">
            {[...rwys.map(x => ({ label: `${x.le.id}/${x.he.id}`, len: x.len ?? 0, wid: x.wid, cur: x === r })), ...cmp.map(c => ({ ...c, cur: false }))].map((x, i) => (
              <div key={i} className="rwy-bar"><span className="mono" style={{ color: x.cur ? 'var(--gold)' : undefined }}>{x.label}</span><div className="bar"><i style={{ width: `${(x.len / longest) * 100}%` }} /></div><span className="mono" style={{ textAlign: 'right' }}>{Math.round(ftToM(x.len)).toLocaleString()} m</span></div>
            ))}
          </div>
          <form className="row mt" onSubmit={e => { e.preventDefault(); const v = (e.currentTarget.elements.namedItem('c') as HTMLInputElement).value; if (v) addCompare(v); }}>
            <input name="c" placeholder="Compare with e.g. OERK 15L or EGLL" style={{ flex: 1 }} /><button>Add</button>
          </form>
          <p className="small mt">Distance from airport reference point to threshold: {end.lat != null ? `${distanceNm(ap, { lat: end.lat, lon: end.lon! }).toFixed(2)} NM` : '—'}</p>
        </div>
      </div>
      <div className="note warn mt"><b>Take-off speeds (V1 / VR / V2): Performance Data Unavailable.</b> They depend on certified aircraft performance data for the exact weight, configuration and conditions. See <a href="#performance">Take-off performance</a>.</div>
    </>
  );
}
export type { Runway };
