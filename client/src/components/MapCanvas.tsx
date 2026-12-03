// Vector map / radar scope drawn on canvas from Natural Earth coastlines and OurAirports data.
// Local equirectangular projection around the view centre (accurate enough for ranges < ~2000 NM).
import { useEffect, useRef, useState } from 'react';
import { loadWorld, loadAirports, type Airport, type Runway } from '../data/store';
import type { Target } from '../platform/types';
import type { LatLon } from '../lib/geo';

export interface MapProps {
  center: LatLon; rangeNm: number;           // half-height of the view in NM
  route?: LatLon[]; routeLabels?: { p: LatLon; label: string }[];
  own?: (Target & { label?: string }) | null; targets?: Target[]; alerts?: Set<string>;
  runways?: { rwys: Runway[]; ap: Airport };  // airport diagram mode
  showAirports?: boolean; radar?: boolean; interactive?: boolean; trail?: LatLon[];
  onPick?: (t: Target) => void; ariaLabel: string;
}

const NM_PER_DEG = 60;

export function MapCanvas(props: MapProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [world, setWorld] = useState<{ land: number[][]; lakes: number[][] } | null>(null);
  const [aps, setAps] = useState<Airport[]>([]);
  const view = useRef({ c: props.center, r: props.rangeNm, user: false });
  const [, force] = useState(0);
  useEffect(() => { loadWorld().then(setWorld).catch(() => {}); if (props.showAirports !== false) loadAirports().then(setAps).catch(() => {}); }, [props.showAirports]);
  // follow props unless the user has panned/zoomed
  useEffect(() => { if (!view.current.user) { view.current.c = props.center; view.current.r = props.rangeNm; } }, [props.center.lat, props.center.lon, props.rangeNm]);

  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const draw = () => {
      const dpr = Math.min(2, devicePixelRatio || 1);
      const w = cv.clientWidth, h = cv.clientHeight;
      if (!w || !h) return;
      if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext('2d')!; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { c, r } = view.current;
      const scale = (h / 2) / r; // px per NM
      const k = Math.cos((c.lat * Math.PI) / 180);
      const P = (lat: number, lon: number): [number, number] => {
        let dl = lon - c.lon; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
        return [w / 2 + dl * NM_PER_DEG * k * scale, h / 2 - (lat - c.lat) * NM_PER_DEG * scale];
      };
      g.fillStyle = '#040b15'; g.fillRect(0, 0, w, h);
      // graticule
      g.strokeStyle = 'rgba(79,179,255,.07)'; g.lineWidth = 1;
      const degSpan = r / 60 * 2.5; const step = degSpan > 40 ? 10 : degSpan > 12 ? 5 : degSpan > 4 ? 1 : 0.5;
      for (let la = Math.floor((c.lat - degSpan) / step) * step; la <= c.lat + degSpan; la += step) { const [, y] = P(la, c.lon); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      for (let lo = Math.floor((c.lon - degSpan * 2) / step) * step; lo <= c.lon + degSpan * 2; lo += step) { const [x] = P(c.lat, lo); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      // land
      if (world) {
        const ring = (pts: number[], fill: string, stroke: string) => {
          let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
          g.beginPath();
          for (let i = 0; i < pts.length; i += 2) {
            const [x, y] = P(pts[i + 1], pts[i]);
            if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
            if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
          }
          if (maxx < 0 || minx > w || maxy < 0 || miny > h || maxx - minx > w * 40) return;
          g.closePath(); g.fillStyle = fill; g.fill(); g.strokeStyle = stroke; g.stroke();
        };
        g.lineWidth = 1;
        for (const p of world.land) ring(p, props.radar ? '#0a1a14' : '#0c1c30', props.radar ? 'rgba(94,242,176,.35)' : 'rgba(143,208,255,.35)');
        for (const p of world.lakes) ring(p, '#040b15', 'rgba(143,208,255,.2)');
      }
      // range rings (radar)
      if (props.radar) {
        g.strokeStyle = 'rgba(94,242,176,.16)';
        const ringStep = r > 150 ? 50 : r > 60 ? 20 : r > 25 ? 10 : 5;
        for (let d = ringStep; d < r * 1.6; d += ringStep) {
          g.beginPath(); g.arc(w / 2, h / 2, d * scale, 0, Math.PI * 2); g.stroke();
          g.fillStyle = 'rgba(94,242,176,.45)'; g.font = '11px JetBrains Mono, monospace'; g.fillText(`${d}`, w / 2 + 3, h / 2 - d * scale - 3);
        }
      }
      // airports
      if (aps.length && !props.runways) {
        g.font = '11px Barlow Condensed, sans-serif';
        for (const a of aps) {
          if (a.type !== 'L' && r > 250) continue;
          const [x, y] = P(a.lat, a.lon);
          if (x < -20 || x > w + 20 || y < -20 || y > h + 20) continue;
          g.fillStyle = a.type === 'L' ? 'rgba(197,204,214,.75)' : 'rgba(159,176,198,.45)';
          g.fillRect(x - 2, y - 2, 4, 4);
          if (r < 400 || a.type === 'L' && r < 900) g.fillText(a.icao, x + 4, y - 3);
        }
      }
      // runway diagram
      if (props.runways) {
        const lenToNm = (ft: number) => ft / 6076;
        for (const rw of props.runways.rwys) {
          if (rw.le.lat == null || rw.he.lat == null || rw.le.lon == null || rw.he.lon == null) continue;
          const a = P(rw.le.lat, rw.le.lon), b = P(rw.he.lat, rw.he.lon);
          const wpx = Math.max(3, lenToNm((rw.wid ?? 148)) * scale);
          g.strokeStyle = '#5b6b80'; g.lineWidth = wpx + 2; g.lineCap = 'butt'; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
          g.strokeStyle = '#2a3442'; g.lineWidth = wpx; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke();
          g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = 1; g.setLineDash([8, 7]); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.setLineDash([]);
          g.fillStyle = '#ffffff'; g.font = '600 13px JetBrains Mono, monospace';
          const lab = (p: [number, number], q: [number, number], t: string) => { const dx = p[0] - q[0], dy = p[1] - q[1], L = Math.hypot(dx, dy) || 1; g.fillText(t, p[0] + (dx / L) * 18 - 10, p[1] + (dy / L) * 18 + 4); };
          lab(a, b, rw.le.id); if (rw.he.id) lab(b, a, rw.he.id);
        }
      }
      // route
      if (props.route && props.route.length > 1) {
        g.strokeStyle = props.radar ? 'rgba(212,175,55,.8)' : '#d4af37'; g.lineWidth = 2; g.setLineDash(props.radar ? [6, 5] : []);
        g.beginPath(); props.route.forEach((p, i) => { const [x, y] = P(p.lat, p.lon); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke(); g.setLineDash([]);
        g.font = '600 12px JetBrains Mono, monospace';
        for (const l of props.routeLabels ?? []) {
          const [x, y] = P(l.p.lat, l.p.lon);
          g.fillStyle = '#d4af37'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x + 5, y); g.lineTo(x, y + 5); g.lineTo(x - 5, y); g.closePath(); g.fill();
          g.fillStyle = '#f1dc95'; g.fillText(l.label, x + 7, y - 6);
        }
      }
      if (props.trail?.length) { g.fillStyle = 'rgba(94,242,176,.5)'; for (const p of props.trail) { const [x, y] = P(p.lat, p.lon); g.fillRect(x - 1, y - 1, 2, 2); } }
      // targets
      const drawTarget = (t: Target & { label?: string }, own: boolean) => {
        const [x, y] = P(t.lat, t.lon);
        if (x < -40 || x > w + 40 || y < -40 || y > h + 40) return;
        const alert = props.alerts?.has(t.callsign);
        const col = alert ? '#ff6b6b' : own ? '#d4af37' : t.source === 'training' ? '#8fd0ff' : '#5ef2b0';
        g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 1.5;
        if (t.hdg != null && t.gs) { // 1-minute speed vector
          const d = (t.gs / 60) * scale, a = ((t.hdg - 90) * Math.PI) / 180;
          g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); g.stroke();
        }
        if (own) { g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.stroke(); g.fillRect(x - 2, y - 2, 4, 4); }
        else g.strokeRect(x - 4, y - 4, 8, 8);
        g.font = '600 11px JetBrains Mono, monospace';
        g.fillText(t.label ?? t.callsign, x + 9, y - 8);
        const fl = t.alt != null ? (t.onGround ? 'GND' : String(Math.round(t.alt / 100)).padStart(3, '0')) : '---';
        const vs = t.vs && Math.abs(t.vs) > 300 ? (t.vs > 0 ? '↑' : '↓') : ' ';
        g.fillStyle = alert ? '#ff6b6b' : 'rgba(232,238,246,.85)';
        g.fillText(`${fl}${vs}${t.gs != null ? Math.round(t.gs / 10) : ''}${t.type ? ' ' + t.type : ''}`, x + 9, y + 4);
      };
      for (const t of props.targets ?? []) drawTarget(t, false);
      if (props.own) drawTarget(props.own, true);
      // scale bar
      const bar = r > 300 ? 100 : r > 100 ? 50 : r > 30 ? 10 : r > 8 ? 2 : 0.5;
      g.strokeStyle = 'rgba(232,238,246,.6)'; g.lineWidth = 2; g.beginPath(); g.moveTo(12, h - 14); g.lineTo(12 + bar * scale, h - 14); g.stroke();
      g.fillStyle = 'rgba(232,238,246,.75)'; g.font = '11px JetBrains Mono, monospace'; g.fillText(`${bar} NM`, 12, h - 20);
    };
    draw();
    const ro = new ResizeObserver(draw); ro.observe(cv);
    return () => ro.disconnect();
  });

  // pan / zoom
  useEffect(() => {
    const cv = ref.current; if (!cv || props.interactive === false) return;
    let drag: { x: number; y: number; c: LatLon } | null = null;
    const pts = new Map<number, { x: number; y: number }>(); let pinch0 = 0, r0 = 0;
    const toLL = (dx: number, dy: number, c: LatLon) => {
      const scale = (cv.clientHeight / 2) / view.current.r, k = Math.cos((c.lat * Math.PI) / 180);
      return { lat: Math.max(-85, Math.min(85, c.lat + dy / scale / NM_PER_DEG)), lon: c.lon - dx / scale / NM_PER_DEG / k };
    };
    const down = (e: PointerEvent) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); cv.setPointerCapture(e.pointerId); if (pts.size === 1) drag = { x: e.clientX, y: e.clientY, c: view.current.c }; else if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); r0 = view.current.r; drag = null; } };
    const move = (e: PointerEvent) => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2 && pinch0) { const [a, b] = [...pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); view.current.r = Math.max(1, Math.min(3000, r0 * (pinch0 / d))); view.current.user = true; force(x => x + 1); }
      else if (drag) { view.current.c = toLL(e.clientX - drag.x, e.clientY - drag.y, drag.c); view.current.user = true; force(x => x + 1); }
    };
    const up = (e: PointerEvent) => { pts.delete(e.pointerId); if (pts.size < 2) pinch0 = 0; if (!pts.size) drag = null; };
    const wheel = (e: WheelEvent) => { e.preventDefault(); view.current.r = Math.max(1, Math.min(3000, view.current.r * (e.deltaY > 0 ? 1.15 : 1 / 1.15))); view.current.user = true; force(x => x + 1); };
    cv.addEventListener('pointerdown', down); cv.addEventListener('pointermove', move); cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up); cv.addEventListener('wheel', wheel, { passive: false });
    return () => { cv.removeEventListener('pointerdown', down); cv.removeEventListener('pointermove', move); cv.removeEventListener('pointerup', up); cv.removeEventListener('pointercancel', up); cv.removeEventListener('wheel', wheel); };
  }, [props.interactive]);

  const zoom = (f: number) => { view.current.r = Math.max(1, Math.min(3000, view.current.r * f)); view.current.user = true; force(x => x + 1); };
  const reset = () => { view.current = { c: props.center, r: props.rangeNm, user: false }; force(x => x + 1); };
  return (
    <>
      <canvas ref={ref} role="img" aria-label={props.ariaLabel} style={{ touchAction: props.interactive === false ? 'auto' : 'none', cursor: props.interactive === false ? 'default' : 'grab' }} />
      {props.interactive !== false && (
        <div className="over row" style={{ right: 8, top: 8, gap: 4 }}>
          <button className="small-btn" onClick={() => zoom(1 / 1.5)} aria-label="Zoom in">+</button>
          <button className="small-btn" onClick={() => zoom(1.5)} aria-label="Zoom out">−</button>
          <button className="small-btn" onClick={reset} aria-label="Reset view">Reset</button>
        </div>
      )}
    </>
  );
}
