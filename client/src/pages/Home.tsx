import { useApp, useAsync, fmtDate } from '../app';
import { MapCanvas } from '../components/MapCanvas';
import { airport, loadMeta } from '../data/store';
import { availableStt } from '../audio/speech';
import { displayCallsign } from '../data/airlines';

export function Home() {
  const { p, user } = useApp();
  const flights = useAsync(() => (user || p.kind !== 'server' ? p.listFlights() : Promise.resolve([])), [user]);
  const meta = useAsync(() => loadMeta(), []);
  const last = flights.data?.[0];
  const route = useAsync(async () => {
    if (!last) return null;
    const [a, b] = await Promise.all([airport(last.dep), airport(last.dest)]);
    return a && b ? [a, ...last.waypoints, b] : null;
  }, [last?.id]);
  const stt = availableStt(p);
  const center = route.data ? { lat: (route.data[0].lat + route.data[route.data.length - 1].lat) / 2, lon: (route.data[0].lon + route.data[route.data.length - 1].lon) / 2 } : { lat: 24.5, lon: 45 };
  const caps: [string, boolean, string][] = [
    ['Controller logic & phraseology', true, 'Built in — runs in your browser'],
    ['AI understanding of free-form calls', p.features.ai, p.features.ai ? (p.kind === 'artifact' ? 'Claude (your account)' : 'Claude via server') : 'Needs an AI key on the server'],
    ['Controller voices', true, p.features.serverTts ? 'Neural voices on server + device voices' : p.features.claudeTts ? 'Claude voices + device voices' : 'Device voices'],
    ['Microphone / speech recognition', stt[0] !== 'none', stt[0] === 'none' ? 'Not available in this browser — type instead' : stt.join(', ')],
    ['Live METAR / TAF', p.features.weather, p.features.weather ? 'aviationweather.gov via server' : 'Needs the ATRV server'],
    ['Live traffic (radar)', p.features.liveTraffic, p.features.liveTraffic ? 'OpenSky Network via server' : 'Needs the ATRV server'],
  ];
  return (
    <>
      <section className="hero">
        <div className="lead">
          <div className="kicker">AI air traffic control · voice simulator</div>
          <h1>Fly the whole flight on frequency — clearance to stand.</h1>
          <p>File your flight, tune the published frequencies of the real airports, and talk to controllers who hold your callsign, check your readbacks and hand you off as you cross their airspace. Use it on a phone or tablet beside your simulator.</p>
          <div className="row">
            <a className="btn primary" href="#flight-new">File a new flight</a>
            {last && <a className="btn sky" href={`#atc-${last.id}`}>Resume {displayCallsign(last.callsign)}</a>}
            <a className="btn ghost" href="#academy">Training academy</a>
          </div>
          {p.kind === 'server' && !user && <p className="small">You need an account to save flights. <a href="#signin">Sign in or register</a>.</p>}
        </div>
        <div className="fig">
          <MapCanvas center={center} rangeNm={route.data ? 420 : 900} route={route.data ?? undefined} routeLabels={route.data ? [{ p: route.data[0], label: last!.dep }, { p: route.data[route.data.length - 1], label: last!.dest }] : undefined} ariaLabel={last ? `Map of the route ${last.dep} to ${last.dest}` : 'Map of the Middle East region'} />
          <div className="over" style={{ left: 12, bottom: 34 }}><span className="pill">{last ? `Last flight · ${last.dep} → ${last.dest}` : 'Coastlines: Natural Earth · Airports: OurAirports'}</span></div>
        </div>
      </section>

      <div className="grid g4 mb">
        <div className="card stat"><b>{meta.data?.counts.airports.toLocaleString() ?? '—'}</b><span>airports with ICAO code</span></div>
        <div className="card stat"><b>{meta.data?.counts.frequencies.toLocaleString() ?? '—'}</b><span>published frequencies</span></div>
        <div className="card stat"><b>{flights.data?.length ?? 0}</b><span>your flights</span></div>
        <div className="card stat"><b>{flights.data?.filter(f => f.score).length ? (flights.data!.filter(f => f.score).reduce((a, f) => a + (f.score ?? 0), 0) / flights.data!.filter(f => f.score).length).toFixed(1) : '—'}</b><span>average radio score /10</span></div>
      </div>

      <div className="grid g2">
        <div className="card">
          <div className="row between"><h2>Recent flights</h2><a href="#history">All history</a></div>
          {flights.loading ? <p className="small">Loading…</p> : !flights.data?.length ? <div className="empty">No flights yet. <a href="#flight-new">File your first flight</a>.</div> : (
            <table className="stack-t"><thead><tr><th>Callsign</th><th>Route</th><th>Status</th><th className="num">Score</th><th /></tr></thead><tbody>
              {flights.data.slice(0, 6).map(f => (
                <tr key={f.id}><td data-l="Callsign"><b>{displayCallsign(f.callsign)}</b> <small>{f.aircraft}</small></td><td data-l="Route">{f.dep} → {f.dest}<br /><small>{fmtDate(f.updatedAt)}</small></td>
                  <td data-l="Status"><span className={`pill ${f.status === 'completed' ? 'ok' : f.status === 'active' ? 'sky' : ''}`}>{f.status}</span></td><td data-l="Score" className="num">{f.score ?? '—'}</td>
                  <td>{f.status === 'completed' ? <a href={`#flight-${f.id}`}>Debrief</a> : <a href={`#atc-${f.id}`}>Open ATC</a>}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
        <div className="card">
          <h2>What is working in this deployment</h2>
          <table><tbody>
            {caps.map(([k, ok, d]) => <tr key={k}><td>{k}<br /><small>{d}</small></td><td className="num"><span className={`pill ${ok ? 'ok' : 'warn'}`}>{ok ? 'Available' : 'Unavailable'}</span></td></tr>)}
          </tbody></table>
          <p className="small mt">PlayStation 5 has no public telemetry interface, so ATRV cannot read your aircraft from MSFS on PS5. Use the built-in flight model or enter your altitude, heading and speed manually in the ATC console. <a href="#sources">Data sources & limits</a></p>
        </div>
      </div>
    </>
  );
}
