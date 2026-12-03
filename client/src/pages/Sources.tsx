import { useApp, useAsync } from '../app';
import { PageHead } from '../components/ui';
import { loadMeta } from '../data/store';
import { AIRCRAFT_SOURCE } from '../data/aircraft';

export function Sources() {
  const { p } = useApp();
  const meta = useAsync(() => loadMeta(), []);
  const rows: [string, string, string, string, string][] = [
    ['Airports, runways, frequencies, navaids', 'OurAirports', 'Public domain', meta.data ? meta.data.retrieved.slice(0, 10) : '…', 'Community-maintained. Good coverage, not official — frequencies and runway data may be outdated. Verify in the State AIP.'],
    ['Coastlines & lakes', 'Natural Earth 1:50m', 'Public domain', meta.data ? meta.data.retrieved.slice(0, 10) : '…', 'Cartographic; suitable for map backgrounds only.'],
    ['METAR / TAF', 'NOAA Aviation Weather Center (aviationweather.gov)', 'US Government work', 'Live, per request (5 min cache)', 'Official observations. Reports older than 3 h are never used as current.'],
    ['NOTAM', 'FAA NOTAM API', 'FAA terms of use', 'Live, per request', 'Requires FAA API credentials on the server. Coverage outside the US depends on ICAO exchange.'],
    ['Live traffic', 'OpenSky Network', 'OpenSky terms (non-commercial / research)', 'Live, 15 s refresh', 'ADS-B from volunteer receivers; gaps in coverage. Never for separation.'],
    ['Airport photos', 'Wikidata (P18) + Wikimedia Commons', 'Per-image licence shown with photo', 'Live, per request', 'Only images linked to that exact airport in Wikidata. Otherwise a labelled placeholder.'],
    ['Aircraft specifications', 'Manufacturers’ public specifications (rounded)', 'Facts', '2026', AIRCRAFT_SOURCE],
    ['Neural voices', 'Piper voices (rhasspy/piper-voices)', 'Per voice (CC BY 4.0, CC0, CC BY-NC 4.0, MIT …)', 'Installed on the server', 'Voices with a non-commercial licence are marked NC in the voice library.'],
    ['Speech recognition', 'faster-whisper (OpenAI Whisper model, MIT) / browser / Claude dictation', 'MIT / platform terms', '—', 'Aviation-tuned prompt; accuracy depends on microphone and accent.'],
    ['Free-form understanding & debriefs', 'Anthropic Claude', 'Anthropic terms', '—', 'Used only when a call is not understood by the built-in parser, and for debriefs.'],
  ];
  return (
    <>
      <PageHead kicker="Transparency" title="Data sources & limitations">Where every piece of data comes from, how fresh it is, and what ATRV ATC cannot do.</PageHead>
      <div className="card tight mb"><table className="stack-t"><thead><tr><th>Data</th><th>Source</th><th>Licence</th><th>Date</th><th>Reliability</th></tr></thead><tbody>
        {rows.map(r => <tr key={r[0]}><td data-l="Data"><b>{r[0]}</b></td><td data-l="Source">{r[1]}</td><td data-l="Licence"><small>{r[2]}</small></td><td data-l="Date"><small>{r[3]}</small></td><td data-l="Reliability"><small>{r[4]}</small></td></tr>)}
      </tbody></table></div>
      <div className="grid g2">
        <div className="card">
          <h2>PlayStation 5 and simulators</h2>
          <p>Microsoft Flight Simulator 2024 on PlayStation 5 has no public SimConnect or telemetry interface, and console apps cannot run third-party add-ons. <b>ATRV ATC cannot read your aircraft position or state from a PS5.</b></p>
          <p>Use ATRV on a phone, tablet or computer beside the console. Choose the built-in flight model (ATRV flies your route and follows ATC) or manual entry (you type altitude, heading, speed and route progress from your sim’s instruments).</p>
          <p className="small">On a Windows PC, a small SimConnect bridge could post your aircraft data to the server’s <code>/api/telemetry</code> endpoint; the radar’s “Simulator” mode shows it. No bridge is shipped yet.</p>
        </div>
        <div className="card">
          <h2>Known limitations</h2>
          <ul className="small">
            <li>No taxiway graph: taxi routes are given to the holding point without taxiway names.</li>
            <li>No FIR/sector boundaries: en-route “Control” units use the nearest published centre frequency within 250 NM, otherwise a clearly-marked simulated frequency.</li>
            <li>No SID/STAR or airway data (licensed). Departures use “flight planned route”/vectors unless an administrator adds procedure names.</li>
            <li>Declared distances (TORA/TODA/ASDA/LDA), ILS frequencies and lighting types come only from the AIP and show “Requires AIP” until entered.</li>
            <li>V1/VR/V2: “Performance Data Unavailable” unless an administrator enters certified tables.</li>
            <li>Transition altitudes are known for a few countries; elsewhere 10 000 ft is assumed and flagged.</li>
            <li>The built-in flight model is simplified (no wind, constant climb/descent rates).</li>
            {p.kind !== 'server' && <li>This deployment runs without the ATRV server: live weather, NOTAMs, live traffic, airport photos and neural voices need it.</li>}
          </ul>
        </div>
      </div>
      <div className="note warn mt">ATRV ATC is a training and entertainment simulator. It is not approved for real-world flight operations, navigation, flight planning or ATC communication.</div>
    </>
  );
}
