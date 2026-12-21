import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useRef, useState } from 'react';
import { fmtWeight, kgToLb } from '../lib/calc';
import { addDays, daysBetween, fmtDay, today } from '../lib/date';
import { sfx } from '../lib/sound';
import type { Units } from '../lib/types';

interface Pt {
  date: string;
  kg: number;
  trend: number;
}

export function WeightChart({ series, goalKg, units, rangeDays }: { series: Pt[]; goalKg: number; units: Units; rangeDays: number | null }) {
  const W = 360;
  const H = 200;
  const pad = { l: 8, r: 40, t: 16, b: 26 };
  const ref = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const conv = (kg: number) => (units === 'imperial' ? kgToLb(kg) : kg);

  const data = useMemo(() => {
    if (!rangeDays) return series;
    const cut = addDays(today(), -rangeDays);
    return series.filter((p) => p.date >= cut);
  }, [series, rangeDays]);

  const geo = useMemo(() => {
    if (!data.length) return null;
    const start = data[0].date;
    const end = data[data.length - 1].date;
    const span = Math.max(1, daysBetween(start, end));
    const vals = data.flatMap((p) => [conv(p.kg), conv(p.trend)]);
    const showGoal = conv(goalKg) > Math.min(...vals) - 6;
    if (showGoal) vals.push(conv(goalKg));
    let lo = Math.min(...vals);
    let hi = Math.max(...vals);
    const padV = Math.max(0.6, (hi - lo) * 0.15);
    lo -= padV;
    hi += padV;
    const x = (d: string) => pad.l + (daysBetween(start, d) / span) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    const pts = data.map((p) => ({ ...p, x: x(p.date), yk: y(conv(p.kg)), yt: y(conv(p.trend)) }));
    // Smooth trend path (Catmull-Rom → Bezier)
    let path = '';
    pts.forEach((p, i) => {
      if (i === 0) {
        path = `M${p.x},${p.yt}`;
        return;
      }
      const p0 = pts[i - 2] ?? pts[i - 1];
      const p1 = pts[i - 1];
      const p3 = pts[i + 1] ?? p;
      const c1x = p1.x + (p.x - p0.x) / 6;
      const c1y = p1.yt + (p.yt - p0.yt) / 6;
      const c2x = p.x - (p3.x - p1.x) / 6;
      const c2y = p.yt - (p3.yt - p1.yt) / 6;
      path += ` C${c1x},${c1y} ${c2x},${c2y} ${p.x},${p.yt}`;
    });
    const area = `${path} L${pts[pts.length - 1].x},${H - pad.b} L${pts[0].x},${H - pad.b} Z`;
    const ticks = [lo + (hi - lo) * 0.2, lo + (hi - lo) * 0.5, lo + (hi - lo) * 0.8];
    return { pts, path, area, y, ticks, showGoal, start, end };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, goalKg, units]);

  if (!geo) {
    return (
      <div className="h-[200px] grid place-items-center text-ink3 text-sm">
        Log your first weigh-in to start the graph.
      </div>
    );
  }

  const onMove = (clientX: number) => {
    const svg = ref.current;
    if (!svg) return;
    const r = svg.getBoundingClientRect();
    const x = ((clientX - r.left) / r.width) * W;
    let best = 0;
    let bd = Infinity;
    geo.pts.forEach((p, i) => {
      const d = Math.abs(p.x - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best !== hover) {
      sfx.tick();
      setHover(best);
    }
  };

  const h = hover !== null ? geo.pts[hover] : null;

  return (
    <div className="relative">
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto touch-pan-y"
        onPointerDown={(e) => onMove(e.clientX)}
        onPointerMove={(e) => (e.buttons || e.pointerType === 'mouse' ? onMove(e.clientX) : null)}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(e) => e.pointerType !== 'mouse' && setTimeout(() => setHover(null), 1400)}
        role="img"
        aria-label={`Weight trend chart, latest trend ${fmtWeight(geo.pts[geo.pts.length - 1].trend, units)}`}
      >
        <defs>
          <linearGradient id="wfill" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0" stopColor="var(--color-brand)" stopOpacity="0.18" />
            <stop offset="1" stopColor="var(--color-brand)" stopOpacity="0" />
          </linearGradient>
          <filter id="wglow" x="-20%" y="-50%" width="140%" height="200%">
            <feGaussianBlur stdDeviation="3" />
          </filter>
        </defs>
        {geo.ticks.map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={geo.y(t)} y2={geo.y(t)} stroke="var(--color-line2)" strokeDasharray="2 4" />
            <text x={W - pad.r + 6} y={geo.y(t) + 3.5} fontSize="11" fill="var(--color-ink3)" fontFamily="Satoshi" fontWeight="500">
              {t.toFixed(1)}
            </text>
          </g>
        ))}
        {geo.showGoal && (
          <g>
            <line x1={pad.l} x2={W - pad.r} y1={geo.y(conv(goalKg))} y2={geo.y(conv(goalKg))} stroke="var(--color-mint)" strokeOpacity="0.8" strokeDasharray="5 5" />
            <text x={W - pad.r + 6} y={geo.y(conv(goalKg)) + 3.5} fontSize="11" fill="var(--color-good)" fontFamily="Satoshi" fontWeight="500">
              goal
            </text>
          </g>
        )}
        <motion.path d={geo.area} fill="url(#wfill)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} />
        {geo.pts.map((p) => (
          <circle key={p.date} cx={p.x} cy={p.yk} r={2.6} fill="var(--color-ink4)" />
        ))}
        <motion.path d={geo.path} fill="none" stroke="var(--color-brand)" strokeWidth="6" strokeOpacity="0" filter="url(#wglow)" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} />
        <motion.path d={geo.path} fill="none" stroke="var(--color-brand)" strokeWidth="3" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} />
        {(() => {
          const last = geo.pts[geo.pts.length - 1];
          return (
            <g>
              <circle cx={last.x} cy={last.yt} r={9} fill="var(--color-brand)" opacity="0.2">
                <animate attributeName="r" values="6;12;6" dur="2.4s" repeatCount="indefinite" />
              </circle>
              <circle cx={last.x} cy={last.yt} r={4.5} fill="var(--color-card)" stroke="var(--color-brand)" strokeWidth="2.5" />
            </g>
          );
        })()}
        {h && (
          <g>
            <line x1={h.x} x2={h.x} y1={pad.t - 6} y2={H - pad.b} stroke="var(--color-line2)" />
            <circle cx={h.x} cy={h.yk} r={4} fill="var(--color-ink4)" />
            <circle cx={h.x} cy={h.yt} r={4.5} fill="var(--color-card)" stroke="var(--color-brand)" strokeWidth="2.5" />
          </g>
        )}
        <text x={pad.l} y={H - 6} fontSize="11" fill="var(--color-ink3)" fontFamily="Satoshi" fontWeight="500">
          {fmtDay(geo.start, { day: 'numeric', month: 'short' })}
        </text>
        <text x={W - pad.r} y={H - 6} fontSize="11" fill="var(--color-ink3)" fontFamily="Satoshi" fontWeight="500" textAnchor="end">
          {fmtDay(geo.end, { day: 'numeric', month: 'short' })}
        </text>
      </svg>
      <AnimatePresence>
        {h && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute -top-2 rounded-2xl px-3 py-2 text-[13px] pointer-events-none bg-ink text-on-ink shadow-[var(--shadow-float)]"
            style={{ left: `clamp(0px, calc(${(h.x / W) * 100}% - 60px), calc(100% - 130px))` }}
          >
            <div className="opacity-60">{fmtDay(h.date)}</div>
            <div className="num text-[15px] font-semibold">
              {fmtWeight(h.kg, units)} <span className="opacity-60">· trend {fmtWeight(h.trend, units)}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
