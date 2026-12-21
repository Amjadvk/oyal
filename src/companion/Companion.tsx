import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { Mood } from './moods';
import { OyoStill } from './Still';
import type { Engine } from './engine';
import { cx } from '../components/ui';

let enginePromise: Promise<Engine | null> | null = null;
const loadEngine = () => (enginePromise ??= import('./engine').then((m) => m.getEngine()).catch(() => null));

/**
 * Hosts the live 3D Oyo. Several of these can be mounted; the shared canvas sits in the newest one and
 * returns to the previous host when it unmounts. Shows the SVG stand-in until three.js is ready.
 */
export function Companion({ mood, className, style, onTap, label = 'Oyo' }: { mood?: Mood; className?: string; style?: CSSProperties; onTap?: () => void; label?: string }) {
  const host = useRef<HTMLDivElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let alive = true;
    let off: (() => void) | undefined;
    let eng: Engine | null = null;
    void loadEngine().then((e) => {
      if (!alive) return;
      if (!e || !e.ok) return setFailed(true);
      eng = e;
      e.attach(el, mood);
      off = e.onFail(() => setFailed(true)) as () => void;
      setEngine(e);
    });
    return () => {
      alive = false;
      off?.();
      eng?.detach(el);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (engine && host.current) engine.setHostMood(host.current, mood);
  }, [engine, mood]);

  const live = engine && !failed;
  return (
    <div
      ref={host}
      role={onTap ? 'button' : undefined}
      aria-label={onTap ? label : undefined}
      tabIndex={onTap ? 0 : undefined}
      onClick={() => {
        if (!live) return onTap?.();
        // Let the squish land before the screen changes.
        if (onTap) setTimeout(onTap, 160);
      }}
      onKeyDown={(e) => {
        if (onTap && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onTap();
        }
      }}
      className={cx(!/\b(absolute|fixed)\b/.test(className ?? '') && 'relative', className)}
      style={style}
    >
      {!live && (
        <div className="absolute inset-0 grid place-items-center">
          <OyoStill mood={mood} size={9999} className="w-full h-full float" />
        </div>
      )}
    </div>
  );
}
