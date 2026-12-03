import { useState } from 'react';
import { useApp, useAsync } from '../app';
import { PageHead, AirportInput, Src } from '../components/ui';
import { WeatherBlock } from './Airports';
import { decodeMetar, cloudText, flightCategory, ageMinutes } from '../lib/metar';
import { airport, runwaysOf, runwayEnds, runwayHeading } from '../data/store';
import { windComponents } from '../lib/geo';

export function Weather({ icao: initial }: { icao?: string }) {
  const { p } = useApp();
  const [icao, setIcao] = useState(initial?.toUpperCase() || 'OEJN');
  const [raw, setRaw] = useState('');
  const ap = useAsync(() => airport(icao), [icao]);
  const rw = useAsync(() => runwaysOf(icao), [icao]);
  const notams = useAsync(async () => (p.weather ? (await p.weather(icao)).notams : null), [icao]);
  const m = raw.trim() ? decodeMetar(raw.toUpperCase()) : null;
  const age = m ? ageMinutes(m) : null;
  return (
    <>
      <PageHead kicker="Meteorology" title="Weather, METAR & TAF">Live reports carry their source and observation time. Reports older than 3 hours are never used as current weather by the controllers.</PageHead>
      <div className="grid g2">
        <div className="card">
          <AirportInput label="Airport" value={icao} onChange={v => setIcao(v)} />
          {ap.data && <p className="small mt">{ap.data.name}</p>}
          <div className="mt"><WeatherBlock icao={icao} /></div>
        </div>
        <div className="card">
          <h3>NOTAMs</h3>
          {!p.weather ? <p className="small">NOTAMs are fetched by the ATRV server from the FAA NOTAM API (needs credentials). Not available in this deployment — check your national AIS.</p>
            : notams.loading ? <p className="small">Loading…</p>
            : !notams.data?.available ? <div className="note warn small">NOTAMs unavailable: {notams.data?.reason ?? notams.error}. Check the official AIS before any real flight.</div>
            : notams.data.items?.length ? <div className="stack">{notams.data.items.slice(0, 30).map(n => <div key={n.id} className="ex"><b>{n.id}</b> {n.text}<br /><small>{n.effective} → {n.expires}</small></div>)}<Src>{notams.data.source} · fetched {notams.data.fetched}</Src></div>
            : <p className="small">No NOTAMs returned for {icao}.</p>}
        </div>
      </div>
      <div className="card mt">
        <h2>Decode a METAR</h2>
        <p className="small">Paste a report from any source. Decoding runs in your browser.</p>
        <textarea value={raw} onChange={e => setRaw(e.target.value)} placeholder="OERK 031200Z 34012G22KT 9999 FEW040 SCT100 31/08 Q1013 NOSIG" spellCheck={false} />
        {m && <>
          {age != null && age > 180 && <div className="note warn mt">Observation time is {Math.round(age / 60)} h ago (assuming this month) — treat it as historical.</div>}
          <div className="grid g2 mt">
            <dl className="kv"><dt>Station</dt><dd>{m.station || '—'}</dd><dt>Observed</dt><dd>{m.time ? m.time.toISOString().slice(0, 16).replace('T', ' ') + 'Z' : '—'}</dd>
              <dt>Wind</dt><dd>{m.windDir === null ? '—' : m.windDir === 'VRB' ? `Variable ${m.windKt} kt` : `${String(m.windDir).padStart(3, '0')}° ${m.windKt} kt${m.gustKt ? `, gusts ${m.gustKt} kt` : ''}`}</dd>
              <dt>Visibility</dt><dd>{m.visibility ?? '—'}</dd><dt>Weather</dt><dd>{m.wx.join(' ') || '—'}</dd><dt>Clouds</dt><dd>{m.cavok ? 'CAVOK' : m.clouds.map(cloudText).join(', ') || '—'}</dd>
              <dt>Temperature</dt><dd>{m.tempC ?? '—'} °C (dew point {m.dewC ?? '—'} °C)</dd><dt>QNH</dt><dd>{m.qnh ?? '—'} hPa</dd><dt>Category</dt><dd>{flightCategory(m) ?? '—'}</dd></dl>
            {typeof m.windDir === 'number' && rw.data?.length ? <div><h3>Wind components at {icao}</h3><table><thead><tr><th>Runway</th><th className="num">Head/tail</th><th className="num">Crosswind</th></tr></thead><tbody>
              {runwayEnds(rw.data).filter(e => /^\d/.test(e.id)).map(e => { const c = windComponents(runwayHeading(e) ?? 0, m.windDir as number, m.windKt); return <tr key={e.id}><td className="mono">{e.id}</td><td className="num" style={{ color: c.head < 0 ? 'var(--warn)' : undefined }}>{c.head >= 0 ? `${Math.round(c.head)} kt head` : `${Math.round(-c.head)} kt tail`}</td><td className="num">{Math.round(Math.abs(c.cross))} kt from {c.cross >= 0 ? 'right' : 'left'}</td></tr>; })}
            </tbody></table><small>Runway true headings vs reported wind (METAR winds are true). Steady wind only.</small></div> : null}
          </div>
        </>}
      </div>
    </>
  );
}
