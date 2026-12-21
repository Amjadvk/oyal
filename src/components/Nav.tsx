import { Barbell, Camera, ChartLineUp, ForkKnife, SunHorizon } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { useApp, type Tab } from '../app-context';
import { sfx } from '../lib/sound';
import { cx, spring } from './ui';

const items: { id: Tab; label: string; Icon: typeof Barbell }[] = [
  { id: 'today', label: 'Today', Icon: SunHorizon },
  { id: 'train', label: 'Train', Icon: Barbell },
  { id: 'fuel', label: 'Fuel', Icon: ForkKnife },
  { id: 'body', label: 'Body', Icon: ChartLineUp },
];

export function Nav() {
  const { tab, setTab, openLogFood, openScan } = useApp();
  const left = items.slice(0, 2);
  const right = items.slice(2);
  const btn = (it: (typeof items)[number]) => {
    const active = tab === it.id;
    return (
      <button
        key={it.id}
        type="button"
        onClick={() => {
          if (!active) sfx.tap();
          setTab(it.id);
        }}
        className={cx('relative flex-1 h-[54px] flex flex-col items-center justify-center gap-1 rounded-[22px] transition-colors', active ? 'text-ink' : 'text-ink3')}
        aria-label={it.label}
        aria-current={active ? 'page' : undefined}
      >
        {active && <motion.span layoutId="nav-pill" className="absolute inset-x-1 inset-y-0.5 rounded-[20px] bg-card2" transition={spring} />}
        <motion.span animate={{ scale: active ? 1.04 : 1 }} transition={spring} className="relative">
          <it.Icon size={23} weight={active ? 'fill' : 'regular'} />
        </motion.span>
        <span className={cx('relative text-[12px] leading-[14px]', active ? 'font-semibold' : 'font-medium')}>{it.label}</span>
      </button>
    );
  };
  return (
    <nav className="fixed bottom-0 inset-x-0 z-40 pointer-events-none">
      <div className="max-w-[520px] mx-auto px-4 pb-safe">
        <div className="glass pointer-events-auto rounded-[30px] p-1.5 flex items-center gap-0.5">
          {left.map(btn)}
          <CameraButton onTap={() => openScan('camera')} onHold={openLogFood} />
          {right.map(btn)}
        </div>
      </div>
    </nav>
  );
}

const HINT_KEY = 'oyal.holdHint';

/** Tap = straight to the camera. Press & hold = gallery, voice, quick add… */
function CameraButton({ onTap, onHold }: { onTap: () => void; onHold: () => void }) {
  const timer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const [holding, setHolding] = useState(false);
  const [hint, setHint] = useState(() => {
    try {
      return localStorage.getItem(HINT_KEY) !== 'done';
    } catch {
      return false;
    }
  });
  const dismissHint = () => {
    setHint(false);
    try {
      localStorage.setItem(HINT_KEY, 'done');
    } catch {
      /* noop */
    }
  };
  useEffect(() => {
    if (!hint) return;
    const t = setTimeout(dismissHint, 7000);
    return () => clearTimeout(t);
  }, [hint]);

  const start = () => {
    held.current = false;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      held.current = true;
      setHolding(false);
      sfx.toggle();
      dismissHint();
      onHold();
    }, 420);
  };
  const end = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };

  return (
    <div className="relative shrink-0">
      <AnimatePresence>
        {hint && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6 }}
            className="absolute bottom-[calc(100%+14px)] left-1/2 -translate-x-1/2 whitespace-nowrap rounded-2xl px-3.5 py-2 text-[13px] font-medium bg-ink text-on-ink shadow-[var(--shadow-float)]"
            onClick={dismissHint}
          >
            Hold for more ways to log
            <span className="absolute -bottom-1.5 left-1/2 -translate-x-1/2 size-3 rotate-45 bg-ink" />
          </motion.div>
        )}
      </AnimatePresence>
      <motion.button
        type="button"
        animate={{ scale: holding ? 0.9 : 1 }}
        transition={spring}
        onPointerDown={start}
        onPointerUp={end}
        onPointerLeave={end}
        onPointerCancel={end}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          if (held.current) {
            held.current = false;
            return;
          }
          sfx.tap();
          onTap(); // opens the camera within this tap
        }}
        className="relative size-[54px] mx-1 rounded-full bg-ink text-on-ink grid place-items-center select-none"
        style={{ WebkitTouchCallout: 'none' }}
        aria-label="Take a food photo (hold for more options)"
      >
        {holding && (
          <svg className="absolute -inset-[7px] size-[68px] -rotate-90 pointer-events-none" viewBox="0 0 68 68">
            <motion.circle cx="34" cy="34" r="31" fill="none" stroke="var(--color-brand)" strokeWidth="3" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.42, ease: 'linear' }} />
          </svg>
        )}
        <Camera size={25} weight="fill" />
      </motion.button>
    </div>
  );
}
