import { useEffect, useRef, useState } from 'react';
import { useApp } from '../app';
import { PageHead, AirportInput } from '../components/ui';
import { MapCanvas } from '../components/MapCanvas';
import { airport } from '../data/store';
import { makeTrainingTraffic, advanceTraffic, conflicts } from '../atc/traffic';
import type { Target } from '../platform/types';
import { distanceNm } from '../lib/geo';

type Mode = 'live' | 'sim' | 'training';

export function Radar() {
  const { p } = useApp();
  const [mode, setMode] = useState<Mode>(p.features.liveTraffic ? 'live' : 'training');
  const [icao, setIcao] = useState('OEJN');
  const [center, setCenter] = useState({ lat: 21.6796, lon: 39.1565 });
  const [range, setRange] = useState(60);
  const [targets, setTargets] = useState<Target[]>([]);
  const [status, setStatus] = useState('');
  const [sel, setSel] = useState<string | null>(null);
  const train = useRef<Target[]>([]);

  useEffect(() => { airport(icao).then(a => a && setCenter({ lat: a.lat, lon: a.lon })); }, [icao]);
  useEffect(() => {
    let stop = false; let iv: any;
    setTargets([]); setStatus('');
    if (mode === 'training') {
      train.current = makeTrainingTraffic(center, 14, Math.round(center.lat * 100));
      setTargets([...train.current]); setStatus('Training mode — every target is simulated.');
      iv = setInterval(() => { advanceTraffic(train.current, 2); setTargets([...train.current]); }, 2000);
    } else if (mode === 'live') {
      const load = async () => {
        try {
          const d = range / 60;
          const r = await p.traffic!({ lamin: center.lat - d, lamax: center.lat + d, lomin: center.lon - d * 1.4, lomax: center.lon + d * 1.4 });
          if (stop) return;
          setTargets(r.targets); setStatus(`${r.targets.length} aircraft · ${r.source} · data time ${new Date(r.time).toISOString().slice(11, 19)}Z (ADS-B coverage varies; not for separation).`);
        } catch (e: any) { if (!stop) { setTargets([]); setStatus(`Live traffic unavailable: ${e.message}`); } }
      };
      load(); iv = setInterval(load, 15000);
    } else {
      const load = async () => {
        try {
          const t = await p.telemetry!();
          if (stop) return;
          if (!t) { setTargets([]); setStatus('No simulator data received in the last 30 s. PlayStation 5 cannot send telemetry; a PC bridge can POST to /api/telemetry.'); return; }
          setTargets([{ icao24: 'sim', callsign: t.callsign || 'SIM', lat: t.lat, lon: t.lon, alt: t.alt, gs: t.gs, hdg: t.hdg, vs: t.vs, onGround: t.onGround, source: 'sim', type: t.type }]);
          setCenter({ lat: t.lat, lon: t.lon }); setStatus(`Simulator data received ${new Date(t.at).toLocaleTimeString()}.`);
        } catch (e: any) { if (!stop) setStatus(`Simulator feed unavailable: ${e.message}`); }
      };
      load(); iv = setInterval(load, 3000);
    }
    return () => { stop = true; clearInterval(iv); };
  }, [mode, center.lat, center.lon, range]);

  const conf = conflicts(null, targets);
  const alerts = new Set(conf.filter(c => c.level === 'alert').flatMap(c => [c.a, c.b]));
  const near = targets.filter(t => t.alt != null && distanceNm(center, t) < 30).length;
  const selT = targets.find(t => t.callsign === sel);
  return (
    <>
      <PageHead kicker="Surveillance" title="Radar">Three clearly separated modes. Nothing on this scope is suitable for real-world separation or navigation.</PageHead>
      <div className="row mb">
        <div className="seg" role="tablist">
          {([['live', 'Live (ADS-B)'], ['sim', 'Simulator'], ['training', 'Training']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={mode === k} className={mode === k ? 'on' : ''} disabled={(k === 'live' && !p.traffic) || (k === 'sim' && !p.telemetry)} onClick={() => setMode(k)}>{l}</button>
          ))}
        </div>
        <div style={{ width: 280 }}><AirportInput label="Centre on airport" value={icao} onChange={v => setIcao(v)} /></div>
        <label style={{ width: 180 }}>Range · {range} NM<input type="range" min={10} max={250} step={10} value={range} onChange={e => setRange(+e.target.value)} /></label>
      </div>
      {mode === 'training' && <div className="note gold mb"><b>TRAINING MODE</b> — simulated targets with plausible callsigns. They are not real aircraft.</div>}
      {!p.traffic && <div className="note mb small">Live ADS-B and simulator feeds require the self-hosted ATRV server (OpenSky Network for live traffic). In this deployment only training mode is available.</div>}
      <div className="grid side-grid">
        <div className="fig" style={{ minHeight: 560 }}>
          <MapCanvas radar center={center} rangeNm={range} targets={targets} alerts={alerts} ariaLabel={`Radar scope centred on ${icao}, ${targets.length} targets`} />
          <div className="over" style={{ left: 10, top: 10 }}><span className={`pill ${mode === 'training' ? 'gold' : mode === 'live' ? 'ok' : 'sky'}`}>{mode === 'training' ? 'TRAINING · SIMULATED' : mode === 'live' ? 'LIVE · ADS-B' : 'SIMULATOR'}</span></div>
        </div>
        <div className="stack">
          <div className="card tight"><dl className="kv"><dt>Targets</dt><dd>{targets.length}</dd><dt>Within 30 NM</dt><dd>{near}</dd><dt>Alerts</dt><dd style={{ color: conf.length ? 'var(--bad)' : undefined }}>{conf.length ? conf.map(c => `${c.a}/${c.b} ${c.distNm.toFixed(1)} NM ${c.vertFt} ft`).join('; ') : 'None'}</dd></dl><small style={{ display: 'block', marginTop: 6 }}>{status}</small></div>
          <div className="card tight" style={{ maxHeight: 420, overflowY: 'auto' }}>
            <table><thead><tr><th>Callsign</th><th className="num">FL</th><th className="num">GS</th><th className="num">HDG</th></tr></thead><tbody>
              {targets.slice(0, 80).map(t => <tr key={t.icao24} className="click" onClick={() => setSel(t.callsign)} style={{ color: alerts.has(t.callsign) ? 'var(--bad)' : undefined }}><td>{t.callsign}<br /><small>{t.type ?? ''}</small></td><td className="num">{t.onGround ? 'GND' : t.alt != null ? Math.round(t.alt / 100) : '—'}</td><td className="num">{t.gs ?? '—'}</td><td className="num">{t.hdg != null ? String(Math.round(t.hdg)).padStart(3, '0') : '—'}</td></tr>)}
            </tbody></table>
          </div>
          {selT && <div className="card tight"><h3>{selT.callsign}</h3><dl className="kv mono"><dt>Type</dt><dd>{selT.type ?? 'unknown'}</dd><dt>Altitude</dt><dd>{selT.alt != null ? selT.alt.toLocaleString() + ' ft' : '—'}</dd><dt>Speed</dt><dd>{selT.gs ?? '—'} kt</dd><dt>Heading</dt><dd>{selT.hdg ?? '—'}°</dd><dt>V/S</dt><dd>{selT.vs ?? '—'} fpm</dd><dt>Squawk</dt><dd>{selT.squawk ?? '—'}</dd><dt>Position</dt><dd>{selT.lat.toFixed(3)}, {selT.lon.toFixed(3)}</dd><dt>Source</dt><dd>{selT.source}</dd></dl></div>}
        </div>
      </div>
    </>
  );
}
