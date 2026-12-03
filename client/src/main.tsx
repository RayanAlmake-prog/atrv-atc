import { createRoot } from 'react-dom/client';
import { lazy, Suspense, Component, type ReactNode } from 'react';
import '@fontsource/barlow/latin-400.css';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-600.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './styles.css';
import { getPlatform } from './platform';
import { AppProvider, Shell, Loading, useApp, type Route } from './app';
import { Home } from './pages/Home';
import { SignIn, Profile } from './pages/Account';
import { FlightNew } from './pages/FlightNew';
import { History, FlightView } from './pages/History';
import { Airports, AirportPage, RunwayPage } from './pages/Airports';
import { Weather } from './pages/Weather';
import { AircraftList, AircraftPage } from './pages/Aircraft';
import { Performance } from './pages/Performance';
import { Voices } from './pages/Voices';
import { Academy, Lesson } from './pages/Academy';
import { Emergency } from './pages/Emergency';
import { Sources } from './pages/Sources';

const Atc = lazy(() => import('./pages/Atc').then(m => ({ default: m.Atc })));
const Radar = lazy(() => import('./pages/Radar').then(m => ({ default: m.Radar })));
const Admin = lazy(() => import('./pages/Admin').then(m => ({ default: m.Admin })));

class Boundary extends Component<{ children: ReactNode; k: string }, { err: Error | null }> {
  state = { err: null as Error | null };
  static getDerivedStateFromError(err: Error) { return { err }; }
  componentDidUpdate(prev: { k: string }) { if (prev.k !== this.props.k && this.state.err) this.setState({ err: null }); }
  render() {
    if (this.state.err) return <div className="card"><h2>Something went wrong on this page</h2><p className="err">{this.state.err.message}</p><p>Your saved data is safe. <a href="#home">Return to operations</a> or reload the page.</p></div>;
    return this.props.children;
  }
}

function NeedUser({ children }: { children: ReactNode }) {
  const { user, p } = useApp();
  if (!user && p.kind === 'server') return <SignIn />;
  return <>{children}</>;
}

function page(r: Route) {
  const a = r.args;
  switch (r.name) {
    case 'home': return <Home />;
    case 'signin': return <SignIn />;
    case 'register': return <SignIn register />;
    case 'profile': return <NeedUser><Profile /></NeedUser>;
    case 'flight-new': return <NeedUser><FlightNew /></NeedUser>;
    case 'flight-edit': return <NeedUser><FlightNew editId={a[0]} /></NeedUser>;
    case 'atc': return <NeedUser><Atc id={a[0]} /></NeedUser>;
    case 'history': return <NeedUser><History /></NeedUser>;
    case 'flight': return <NeedUser><FlightView id={a[0]} /></NeedUser>;
    case 'radar': return <Radar />;
    case 'airports': return <Airports />;
    case 'airport': return <AirportPage icao={a[0] ?? ''} />;
    case 'runway': return <RunwayPage icao={a[0] ?? ''} rwy={a[1] ?? ''} />;
    case 'weather': return <Weather icao={a[0]} />;
    case 'aircraft': return <AircraftList />;
    case 'type': return <AircraftPage icao={a[0] ?? ''} />;
    case 'performance': return <Performance />;
    case 'voices': return <NeedUser><Voices /></NeedUser>;
    case 'academy': return <NeedUser><Academy /></NeedUser>;
    case 'lesson': return <NeedUser><Lesson id={a.join('-')} /></NeedUser>;
    case 'emergency': return <NeedUser><Emergency /></NeedUser>;
    case 'sources': return <Sources />;
    case 'admin': return <NeedUser><Admin /></NeedUser>;
    default: return <div className="card"><h2>Page not found</h2><p><a href="#home">Back to operations</a></p></div>;
  }
}

const root = createRoot(document.getElementById('root')!);
getPlatform().then(p => {
  root.render(
    <AppProvider p={p}>
      {route => (
        <Shell>
          <Boundary k={location.hash}><Suspense fallback={<Loading />}>{page(route)}</Suspense></Boundary>
        </Shell>
      )}
    </AppProvider>,
  );
}).catch(e => { root.render(<div className="boot">ATRV ATC failed to start: {String(e?.message || e)}</div>); });
