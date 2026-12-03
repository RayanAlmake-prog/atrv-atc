import { useEffect, useId, useState } from 'react';
import { searchAirports, type Airport } from '../data/store';
import type { FlightPlan } from '../atc/types';
import { displayCallsign } from '../data/airlines';
import { fmtAltitude } from '../lib/phonetics';
import { fmtDur } from '../app';

/** ICAO / IATA / city / name search with a native datalist (works with touch keyboards and gamepads). */
export function AirportInput({ label, value, onChange, required }: { label: string; value: string; onChange(icao: string, ap?: Airport): void; required?: boolean }) {
  const id = useId();
  const [q, setQ] = useState(value);
  const [opts, setOpts] = useState<Airport[]>([]);
  useEffect(() => setQ(value), [value]);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => searchAirports(q, 12).then(r => live && setOpts(r)), 120);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  const commit = (v: string) => {
    const code = v.trim().split(/[\s—-]/)[0].toUpperCase();
    const ap = opts.find(o => o.icao === code || o.iata === code);
    if (ap) { setQ(ap.icao); onChange(ap.icao, ap); } else onChange(code);
  };
  const cur = opts.find(o => o.icao === value.toUpperCase());
  return (
    <label>{label}
      <input list={id} value={q} required={required} autoComplete="off" spellCheck={false} placeholder="ICAO, IATA, city or name"
        onChange={e => { setQ(e.target.value); if (/^[A-Za-z0-9]{4}\s—/.test(e.target.value)) commit(e.target.value); }} onBlur={e => commit(e.target.value)} />
      <datalist id={id}>{opts.map(o => <option key={o.icao} value={`${o.icao} — ${o.name}${o.city ? ', ' + o.city : ''}`} />)}</datalist>
      {cur && <small>{cur.name}{cur.city ? `, ${cur.city}` : ''} · {cur.country}{cur.iata ? ` · ${cur.iata}` : ''}</small>}
    </label>
  );
}

export function FlightStrip({ f, emergency }: { f: FlightPlan; emergency?: boolean }) {
  return (
    <div className={`strip ${emergency ? 'emg' : f.rules === 'VFR' ? 'vfr' : 'ifr'}`} aria-label="Flight strip">
      <div />
      <div><span className="cs">{displayCallsign(f.callsign)}</span><span className="lab">{f.airline || 'Private'} · {f.flightNumber || '—'}</span></div>
      <div><span className="lab">TYPE / RULES</span>{f.aircraft} · {f.rules}</div>
      <div><span className="lab">ROUTE</span>{f.dep} → {f.dest}</div>
      <div><span className="lab">CRZ / RWY</span>{fmtAltitude(f.cruiseFt, 18000).replace('flight level ', 'FL')} · {f.depRunway || 'ATC'}</div>
      <div><span className="lab">DIST / ETE</span>{Math.round(f.distanceNm)} NM · {fmtDur(f.eteMin)}</div>
      <div><span className="lab">ETD</span>{f.etd ? new Date(f.etd).toISOString().slice(11, 16) + 'Z' : '—'}</div>
    </div>
  );
}

export const Src = ({ children }: { children: React.ReactNode }) => <small style={{ display: 'block', marginTop: 6 }}>Source: {children}</small>;

export function PageHead({ kicker, title, children, actions }: { kicker?: string; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="head">
      <div>{kicker && <div className="kicker">{kicker}</div>}<h1>{title}</h1>{children && <p>{children}</p>}</div>
      {actions && <div className="row">{actions}</div>}
    </div>
  );
}

export const SafetyNote = () => (
  <div className="note warn">Training and entertainment simulation only. Never use ATRV ATC for real-world flight planning, navigation, performance or emergency procedures — follow your operator’s procedures, the State AIP and certified aircraft documentation.</div>
);

/** Two-step confirmation inside the page (browser confirm() dialogs are blocked in sandboxed frames). */
export function ConfirmButton({ label, confirmLabel, onConfirm, className = '', disabled }: { label: string; confirmLabel: string; onConfirm(): void; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 5000); return () => clearTimeout(t); }, [armed]);
  return armed
    ? <span className="row" style={{ gap: 6 }}><button className={`danger ${className}`} disabled={disabled} onClick={() => { setArmed(false); onConfirm(); }}>{confirmLabel}</button><button className={`ghost ${className}`} onClick={() => setArmed(false)}>Cancel</button></span>
    : <button className={className} disabled={disabled} onClick={() => setArmed(true)}>{label}</button>;
}
