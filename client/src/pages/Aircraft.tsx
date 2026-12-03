import { useState } from 'react';
import { PageHead } from '../components/ui';
import { AIRCRAFT, aircraftByIcao, WTC_NAME, AIRCRAFT_SOURCE } from '../data/aircraft';
import { getOverrides } from '../data/store';

export function AircraftList() {
  const [cat, setCat] = useState('All');
  const cats = ['All', ...new Set(AIRCRAFT.map(a => a.category))];
  const list = AIRCRAFT.filter(a => cat === 'All' || a.category === cat);
  return (
    <>
      <PageHead kicker="Reference" title="Aircraft">{AIRCRAFT_SOURCE}</PageHead>
      <div className="seg mb">{cats.map(c => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(c)}>{c}</button>)}</div>
      <div className="card tight"><table className="stack-t"><thead><tr><th>Type</th><th>ICAO</th><th>Category</th><th>Wake</th><th className="num">MTOW</th><th className="num">Range</th><th className="num">Seats</th></tr></thead><tbody>
        {list.map(a => <tr key={a.icao} className="click" onClick={() => (location.hash = `type-${a.icao}`)}><td data-l="Type"><a href={`#type-${a.icao}`}>{a.maker} {a.name}</a></td><td data-l="ICAO" className="mono">{a.icao}</td><td data-l="Category">{a.category}</td><td data-l="Wake">{WTC_NAME[a.wtc]}</td><td data-l="MTOW" className="num">{a.mtowKg.toLocaleString()} kg</td><td data-l="Range" className="num">{a.rangeNm.toLocaleString()} NM</td><td data-l="Seats" className="num">{a.seats}</td></tr>)}
      </tbody></table></div>
    </>
  );
}

export function AircraftPage({ icao }: { icao: string }) {
  const a = aircraftByIcao(icao);
  if (!a) return <div className="card"><h1>{icao}</h1><p>Not in the aircraft database. <a href="#aircraft">All aircraft</a></p></div>;
  const note = getOverrides().aircraftNotes?.[a.icao];
  const perf = getOverrides().performance?.find(p => p.aircraft === a.icao);
  return (
    <>
      <PageHead kicker={`${a.maker} · ${a.category}`} title={a.name} actions={<a className="btn" href="#aircraft">All aircraft</a>}>ICAO type designator {a.icao} · wake category {WTC_NAME[a.wtc]}{a.wtc === 'H' ? ' — say “heavy” after the callsign on first contact' : a.wtc === 'J' ? ' — say “super” after the callsign' : ''}</PageHead>
      <div className="grid g2">
        <div className="card"><h3>Specifications</h3><dl className="kv">
          <dt>Engines</dt><dd>{a.engines}</dd><dt>Max take-off weight</dt><dd>{a.mtowKg.toLocaleString()} kg</dd><dt>Range</dt><dd>{a.rangeNm.toLocaleString()} NM (typical, published)</dd>
          <dt>Service ceiling</dt><dd>{a.ceilingFt.toLocaleString()} ft</dd><dt>Typical cruise</dt><dd>{a.cruise} · ≈{a.cruiseKtas} kt TAS · FL{a.typicalFL}</dd><dt>Length / span</dt><dd>{a.lengthM} m / {a.spanM} m</dd>
          <dt>Seats</dt><dd>{a.seats}</dd><dt>First flight</dt><dd>{a.firstFlight}</dd></dl>
          <small style={{ display: 'block', marginTop: 8 }}>{AIRCRAFT_SOURCE}</small>{note && <p className="small mt">{note}</p>}</div>
        <div className="card"><h3>Take-off speeds</h3>
          {perf ? <p>An administrator has entered a performance table from <b>{perf.source}</b> ({perf.updated}). Open <a href="#performance">Take-off performance</a> to look up values.</p>
            : <div className="note warn"><b>Performance Data Unavailable.</b> V1, VR and V2 are calculated from certified Airplane Flight Manual data for the exact weight, flap setting, runway, wind, temperature and pressure. ATRV does not have certified data for the {a.name} and will not estimate it.</div>}
          <p className="small mt">The speeds and figures used by the ATRV flight model are rounded simulation values, not operational data.</p>
        </div>
      </div>
    </>
  );
}
