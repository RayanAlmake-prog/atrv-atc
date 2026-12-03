// App shell: platform/user context, hash router (plain #name-arg form, artifact-safe), navigation.
import { createContext, useContext, useEffect, useState, useCallback, type ReactNode } from 'react';
import type { Platform, User } from './platform/types';
import { setOverrides } from './data/store';
import { radio } from './audio/radio';

export interface AppCtx { p: Platform; user: User | null; setUser(u: User | null): void; toast(msg: string): void; route: Route; go(hash: string): void }
const Ctx = createContext<AppCtx>(null!);
export const useApp = () => useContext(Ctx);

export interface Route { name: string; args: string[] }
export function parseHash(h = location.hash): Route {
  const s = h.replace(/^#/, '');
  if (!s) return { name: 'home', args: [] };
  const parts = s.split('-');
  // multi-word route names
  for (const n of ['flight-new', 'flight-edit']) if (s === n || s.startsWith(n + '-')) return { name: n, args: s.slice(n.length + 1).split('-').filter(Boolean) };
  return { name: parts[0], args: parts.slice(1) };
}

export function AppProvider({ p, children }: { p: Platform; children: (route: Route) => ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState(parseHash());
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => { p.me().then(setUser); p.overrides().then(setOverrides).catch(() => {}); }, [p]);
  useEffect(() => {
    const on = () => { setRoute(parseHash()); window.scrollTo(0, 0); };
    addEventListener('hashchange', on); return () => removeEventListener('hashchange', on);
  }, []);
  useEffect(() => {
    const a = user?.profile.audio;
    if (a) radio.setOpts({ enabled: a.radioFx, staticLevel: a.staticLevel, volume: a.volume });
  }, [user]);
  const toast = useCallback((m: string) => { setMsg(m); setTimeout(() => setMsg(cur => (cur === m ? null : cur)), 4200); }, []);
  const go = useCallback((h: string) => { location.hash = h; }, []);
  return (
    <Ctx.Provider value={{ p, user, setUser, toast, route, go }}>
      {children(route)}
      {msg && <div className="toast" role="status">{msg}</div>}
    </Ctx.Provider>
  );
}

const NAV: [string, string, string?][] = [
  ['home', 'Operations'], ['flight-new', 'New flight'], ['history', 'Flight history'],
  ['§', 'Simulate'], ['radar', 'Radar'], ['emergency', 'Emergency training'], ['academy', 'Training academy'],
  ['§', 'Reference'], ['airports', 'Airports & runways'], ['weather', 'Weather'], ['aircraft', 'Aircraft'], ['performance', 'Take-off performance'],
  ['§', 'Settings'], ['voices', 'Voice library'], ['profile', 'Profile & settings'], ['sources', 'Data sources & limits'],
];

const ICONS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z', 'flight-new': 'M2 16l20-8-20-8 4 8zm4-8h8', history: 'M12 7v5l3 2M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4',
  radar: 'M12 12l7-7M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5', emergency: 'M12 3l10 18H2zM12 10v5m0 3v.01', academy: 'M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5',
  airports: 'M4 20h16M7 20V9l5-5 5 5v11M10 20v-5h4v5', weather: 'M7 18h10a4 4 0 0 0 0-8 6 6 0 0 0-11.5 1.5A3.3 3.3 0 0 0 7 18z', aircraft: 'M21 16v-2l-8-5V4a1.5 1.5 0 0 0-3 0v5l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5z',
  performance: 'M4 19h16M6 15l4-5 3 3 5-7', voices: 'M12 3v12M8 7v6M16 7v6M4 10v2M20 10v2', profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-8 9a8 8 0 0 1 16 0', sources: 'M4 5h16M4 12h16M4 19h10', admin: 'M12 2l8 4v6c0 5-3.5 9-8 10-4.5-1-8-5-8-10V6z',
};
export const Icon = ({ n, s = 20 }: { n: string; s?: number }) => (
  <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n] ?? ICONS.home} /></svg>
);
const Mark = () => (
  <svg width="30" height="30" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="27" fill="none" stroke="#4fb3ff" strokeWidth="3" /><circle cx="32" cy="32" r="15" fill="none" stroke="#1e3a5f" strokeWidth="2" /><path d="M32 32 L52 18" stroke="#d4af37" strokeWidth="4" strokeLinecap="round" /><circle cx="44" cy="40" r="3" fill="#5ef2b0" /></svg>
);

export function Shell({ children }: { children: ReactNode }) {
  const { route, user, p } = useApp();
  const [open, setOpen] = useState(false);
  const isOn = (n: string) => route.name === n || (n === 'airports' && ['airport', 'runway'].includes(route.name)) || (n === 'history' && route.name === 'flight') || (n === 'aircraft' && route.name === 'type') || (n === 'academy' && route.name === 'lesson');
  const side = (
    <nav className="side" aria-label="Main" onClick={() => setOpen(false)}>
      <a className="brand" href="#home"><Mark /><span>ATRV <b>ATC</b></span></a>
      {NAV.map(([k, label], i) => k === '§' ? <div key={i} className="sec">{label}</div> : (
        <a key={k} className={`nav ${isOn(k) ? 'on' : ''}`} href={`#${k}`}><Icon n={k} />{label}</a>
      ))}
      {(p.features.admin && user?.role === 'admin') && <a className={`nav ${route.name === 'admin' ? 'on' : ''}`} href="#admin"><Icon n="admin" />Administration</a>}
      <div className="foot">
        {p.kind === 'server' ? (user ? <>Signed in as<br /><span style={{ color: 'var(--silver)' }}>{user.email}</span></> : <a href="#signin">Sign in / create account</a>) : p.features.accounts === 'claude' ? 'Signed in with your Claude account' : 'Guest mode (this browser only)'}
        <div style={{ marginTop: 8 }}>Training use only — not for real-world navigation or operations.</div>
      </div>
    </nav>
  );
  return (
    <div className="shell">
      {side}
      <header className="topbar">
        <a className="brand" style={{ padding: 0 }} href="#home"><Mark /><span>ATRV <b>ATC</b></span></a>
        <button className="ghost small-btn" onClick={() => setOpen(true)} aria-label="Open menu">Menu</button>
      </header>
      {open && <div className="drawer" onClick={e => e.target === e.currentTarget && setOpen(false)}>{side}</div>}
      <main className="main" id="main">{p.notice && <div className="note warn mb">{p.notice}</div>}{children}</main>
      <nav className="mnav" aria-label="Quick">
        {([['home', 'Ops'], ['flight-new', 'Flight'], ['radar', 'Radar'], ['airports', 'Airports'], ['academy', 'Academy']] as const).map(([k, l]) => (
          <a key={k} href={`#${k}`} className={isOn(k) ? 'on' : ''}><Icon n={k} />{l}</a>
        ))}
      </nav>
    </div>
  );
}

// ------------------------------------------------------------------ small helpers
export function useAsync<T>(fn: () => Promise<T>, deps: any[]): { data: T | undefined; error: string | null; loading: boolean; reload: () => void } {
  const [state, set] = useState<{ data: T | undefined; error: string | null; loading: boolean }>({ data: undefined, error: null, loading: true });
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    set(s => ({ ...s, loading: true, error: null }));
    fn().then(d => live && set({ data: d, error: null, loading: false }), e => live && set({ data: undefined, error: e?.message || String(e), loading: false }));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, n]);
  return { ...state, reload: () => setN(x => x + 1) };
}

export const Loading = ({ what = 'Loading' }: { what?: string }) => <div className="empty">{what}…</div>;
export const ErrorBox = ({ msg }: { msg: string }) => <div className="note bad">{msg}</div>;
export const uid = () => (crypto.randomUUID?.() ?? Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 16);
export const fmtDate = (s?: string) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
export const fmtDur = (min: number) => `${Math.floor(min / 60)} h ${String(Math.round(min % 60)).padStart(2, '0')} min`;
