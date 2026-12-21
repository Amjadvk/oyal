import { useEffect, useLayoutEffect, useRef } from 'react';
import { sfx } from '../lib/sound';

const PX = 12; // pixels per step

/**
 * Horizontal ruler picker. Works in display units (kg or lb) with 0.1 steps.
 * Ticks are drawn with gradients so it stays smooth even for wide ranges.
 */
export function Ruler({ value, onChange, min, max, step = 0.1 }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  const settling = useRef(false);
  const steps = Math.round((max - min) / step);
  const width = steps * PX;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    settling.current = true;
    el.scrollLeft = Math.round((value - min) / step) * PX;
    requestAnimationFrame(() => (settling.current = false));
    // only on mount / range change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [min, max]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onScroll = () => {
      if (settling.current) return;
      const idx = Math.round(el.scrollLeft / PX);
      const v = Math.round((min + idx * step) * 10) / 10;
      if (v !== last.current) {
        last.current = v;
        sfx.tick();
        onChange(Math.min(max, Math.max(min, v)));
      }
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [min, max, step, onChange]);

  const labels = [];
  for (let v = Math.ceil(min); v <= max; v++) labels.push(v);

  return (
    <div className="relative select-none">
      <div className="absolute left-1/2 top-0 -translate-x-1/2 z-10 flex flex-col items-center pointer-events-none">
        <div className="w-[3px] h-14 rounded-full bg-brand" />
      </div>
      <div
        ref={ref}
        className="no-scrollbar overflow-x-scroll snap-x snap-mandatory"
        style={{
          containerType: 'inline-size',
          maskImage: 'linear-gradient(90deg, transparent, black 22%, black 78%, transparent)',
          WebkitMaskImage: 'linear-gradient(90deg, transparent, black 22%, black 78%, transparent)',
        }}
      >
        <div className="relative h-24" style={{ width: `calc(${width}px + 100cqw)` }}>
          <div
            className="absolute top-0 h-14"
            style={{
              left: '50cqw',
              width: width + 2,
              backgroundImage: [
                `repeating-linear-gradient(90deg, color-mix(in srgb, var(--color-ink) 55%, transparent) 0 2px, transparent 2px ${PX * 10}px)`,
                `repeating-linear-gradient(90deg, color-mix(in srgb, var(--color-ink) 28%, transparent) 0 1.5px, transparent 1.5px ${PX * 5}px)`,
                `repeating-linear-gradient(90deg, color-mix(in srgb, var(--color-ink) 14%, transparent) 0 1px, transparent 1px ${PX}px)`,
              ].join(','),
              backgroundSize: `100% 56px, 100% 40px, 100% 26px`,
              backgroundRepeat: 'no-repeat',
              backgroundPosition: `0 0, 0 0, 0 0`,
            }}
          />
          {Array.from({ length: steps + 1 }).map((_, i) =>
            i % 1 === 0 ? <span key={i} className="absolute top-0 h-14 w-px snap-center" style={{ left: `calc(50cqw + ${i * PX}px)` }} /> : null,
          )}
          {labels.map((v) => (
            <span key={v} className="absolute top-[62px] -translate-x-1/2 num text-[13px] text-ink3" style={{ left: `calc(50cqw + ${((v - min) / step) * PX}px)` }}>
              {v}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
