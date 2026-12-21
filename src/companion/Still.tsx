import { useId } from 'react';
import { BODY, EYE, FACES, LOBE_AMP, MOUTH_SCALE, MOUTH_Y, lobeRadius, mouthCurves, type Mood } from './moods';

// Oyo as a flat SVG: same silhouette and faces as the 3D body. Used where a live WebGL scene would be
// wasteful (lists, empty states, avatars) and as the stand-in while three.js loads or if WebGL is missing.

function outline(amp: number) {
  const pts: string[] = [];
  for (let a = 0; a < 360; a += 3) {
    const th = (a * Math.PI) / 180;
    const r = lobeRadius(th, amp);
    pts.push(`${(Math.cos(th) * r * 1.04).toFixed(3)},${(-Math.sin(th) * r).toFixed(3)}`);
  }
  return `M${pts.join('L')}Z`;
}

const OUTLINE = outline(LOBE_AMP);

// Same seamless sky → lilac → pink curve as the 3D shader (smoothstep + quadratic Bezier), sampled into gradient stops.
const hex = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
const STOPS: [number, string][] = Array.from({ length: 11 }, (_, i) => {
  const u = i / 10;
  const t = u * u * (3 - 2 * u);
  const [a, b, c] = [hex(BODY.top), hex(BODY.mid), hex(BODY.bottom)];
  const rgb = a.map((_, k) => Math.round((1 - t) * (1 - t) * a[k] + 2 * t * (1 - t) * b[k] + t * t * c[k]));
  return [u, `rgb(${rgb.join(',')})`];
});

function mouthPath(mood: Mood) {
  const f = FACES[mood];
  const S = MOUTH_SCALE;
  const w = f.mw * S;
  const mu = f.mu * S;
  const ml = Math.min(f.ml * S, mu - 0.026);
  const y = MOUTH_Y;
  // SVG y points down, so the curve offsets flip sign.
  const [u, l] = mouthCurves(w, mu, ml);
  return `M${-w / 2},${y} C${u[0]},${y - u[1]} ${u[2]},${y - u[3]} ${w / 2},${y} C${l[0]},${y - l[1]} ${l[2]},${y - l[3]} ${-w / 2},${y}Z`;
}

export function OyoStill({ mood = 'idle', size = 96, className, shadow = true }: { mood?: Mood; size?: number; className?: string; shadow?: boolean }) {
  const id = useId().replace(/:/g, '');
  const f = FACES[mood];
  const eyeRy = EYE.ry * f.eyeS * Math.max(0.08, f.eyeY);
  const pupilRy = Math.min(EYE.pry * f.eyeS, eyeRy * 0.95);
  const lookX = f.px * 0.07;
  const lookY = -f.py * 0.075;
  const ey = -EYE.y;
  return (
    <svg viewBox="-1.3 -1.25 2.6 2.6" width={size} height={size} className={className} aria-hidden>
      <defs>
        <linearGradient id={`b${id}`} x1="0" y1="-0.92" x2="0" y2="0.92" gradientUnits="userSpaceOnUse">
          {STOPS.map(([o, c]) => (
            <stop key={o} offset={o} stopColor={c} />
          ))}
        </linearGradient>
        {/* Fine grain: light and dark speckles, kept inside the body */}
        <filter id={`g${id}`} x="-1.3" y="-1.25" width="2.6" height="2.6" filterUnits="userSpaceOnUse">
          <feTurbulence type="fractalNoise" baseFrequency={(size / 2.6) * 0.95} numOctaves="1" seed="3" result="n" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.9 0 0 0 -0.42" result="light" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0 0.25  -0.9 0 0 0 0.4" result="dark" />
          <feMerge result="m">
            <feMergeNode in="light" />
            <feMergeNode in="dark" />
          </feMerge>
          <feComposite in="m" in2="SourceGraphic" operator="in" />
        </filter>
        <radialGradient id={`h${id}`} cx="-0.35" cy="-0.5" r="0.9" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`r${id}`} cx="0" cy="0" r="1.12" gradientUnits="userSpaceOnUse">
          <stop offset="0.72" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.38" />
        </radialGradient>
        <radialGradient id={`c${id}`}>
          <stop offset="0" stopColor="#ff78aa" stopOpacity="0.75" />
          <stop offset="1" stopColor="#ff78aa" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`s${id}`}>
          <stop offset="0" stopColor="#5a50a0" stopOpacity="0.28" />
          <stop offset="1" stopColor="#5a50a0" stopOpacity="0" />
        </radialGradient>
      </defs>
      {shadow && <ellipse cx="0" cy="1.16" rx="0.95" ry="0.12" fill={`url(#s${id})`} />}
      <g transform={`rotate(${(-f.tilt * 180) / Math.PI})`}>
        <path d={OUTLINE} fill={`url(#b${id})`} />
        <path d={OUTLINE} fill={`url(#r${id})`} />
        <path d={OUTLINE} fill={`url(#h${id})`} />
        <path d={OUTLINE} fill="#000" filter={`url(#g${id})`} opacity="0.28" />
        {[-0.5, 0.5].map((x) => (
          <ellipse key={x} cx={x} cy="0.07" rx="0.15" ry="0.085" fill={`url(#c${id})`} opacity={f.blush * 1.2} />
        ))}
        {[-EYE.x, EYE.x].map((x) => (
          <g key={x} transform={`rotate(${(x < 0 ? -1 : 1) * ((f.eyeTilt * 180) / Math.PI)} ${x} ${ey})`}>
            <ellipse cx={x} cy={ey} rx={EYE.rx * f.eyeS} ry={x < 0 ? Math.max(0.02, eyeRy * (1 - f.squint)) : eyeRy} fill="#fff" />
            {f.eyeY > 0.2 && (
              <>
                <ellipse cx={x + lookX} cy={ey + lookY} rx={EYE.prx * f.eyeS} ry={pupilRy} fill="#15172b" />
                <circle cx={x + lookX + 0.045} cy={ey + lookY - 0.055} r="0.037" fill="#fff" />
              </>
            )}
          </g>
        ))}
        <path d={mouthPath(mood)} fill={BODY.ink} />
      </g>
    </svg>
  );
}
