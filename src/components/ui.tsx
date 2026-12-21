import { animate, AnimatePresence, motion, useDragControls, useMotionValue, useSpring, useTransform, type HTMLMotionProps } from 'motion/react';
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { sfx } from '../lib/sound';

export const spring = { type: 'spring' as const, stiffness: 520, damping: 34, mass: 0.8 };
export const softSpring = { type: 'spring' as const, stiffness: 260, damping: 30 };

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(' ');
}

/* ───────── Press ───────── */

type PressProps = HTMLMotionProps<'button'> & { silent?: boolean; scale?: number };

export function Press({ silent, scale = 0.96, onClick, className, children, ...rest }: PressProps) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale }}
      transition={spring}
      onClick={(e) => {
        if (!silent) sfx.tap();
        onClick?.(e);
      }}
      className={cx('outline-none', className)}
      {...rest}
    >
      {children}
    </motion.button>
  );
}

type BtnProps = PressProps & { variant?: 'primary' | 'brand' | 'secondary' | 'ghost' | 'danger'; size?: 'md' | 'lg' | 'sm'; loading?: boolean; icon?: ReactNode };

export function Button({ variant = 'primary', size = 'md', loading, icon, className, children, disabled, ...rest }: BtnProps) {
  const base = 'relative inline-flex items-center justify-center gap-2 whitespace-nowrap font-semibold rounded-full transition-colors disabled:opacity-40 disabled:pointer-events-none';
  const sizes = { sm: 'h-10 px-4 text-[15px]', md: 'h-12 px-5 text-[16px]', lg: 'h-14 px-6 text-[17px]' };
  const variants = {
    primary: 'bg-ink text-on-ink active:opacity-85',
    brand: 'bg-brand text-white active:bg-brand2',
    secondary: 'bg-card2 text-ink active:bg-card3',
    ghost: 'text-ink2 active:bg-card2',
    danger: 'bg-warn/10 text-warn',
  };
  return (
    <Press className={cx(base, sizes[size], variants[variant], className)} disabled={disabled || loading} {...rest}>
      {loading ? <Spinner /> : icon}
      {children as ReactNode}
    </Press>
  );
}

export function Spinner({ className }: { className?: string }) {
  return (
    <motion.span
      className={cx('inline-block size-4 rounded-full border-2 border-current border-t-transparent', className)}
      animate={{ rotate: 360 }}
      transition={{ repeat: Infinity, duration: 0.7, ease: 'linear' }}
    />
  );
}

/* ───────── Sheet ───────── */

export function Sheet({
  open,
  onClose,
  children,
  title,
  full,
  className,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  title?: ReactNode;
  full?: boolean;
  className?: string;
}) {
  const controls = useDragControls();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Hardware/gesture back closes the sheet.
  useEffect(() => {
    if (!open) return;
    const marker = { sheet: Math.random() };
    history.pushState(marker, '');
    // If a child sheet popped its own entry we land back on ours — stay open.
    const onPop = () => {
      if (history.state?.sheet !== marker.sheet) closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    document.documentElement.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      document.documentElement.style.overflow = '';
      if (history.state?.sheet === marker.sheet) history.back();
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center">
          <motion.div
            className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.18 } }}
            onClick={onClose}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            className={cx(
              'relative w-full max-w-[520px] bg-card rounded-t-[28px] shadow-[var(--shadow-float)] flex flex-col',
              full ? 'h-[94dvh]' : 'max-h-[92dvh]',
              className,
            )}
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%', transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }}
            transition={{ type: 'spring', stiffness: 380, damping: 38 }}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0.04, bottom: 0.7 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 110 || info.velocity.y > 600) onClose();
            }}
          >
            <div className="pt-2.5 pb-1 flex justify-center touch-none cursor-grab" onPointerDown={(e) => controls.start(e)}>
              <div className="h-1 w-9 rounded-full bg-ink4" />
            </div>
            {title && (
              <div className="px-5 pt-2 pb-3 touch-none" onPointerDown={(e) => controls.start(e)}>
                {typeof title === 'string' ? <h2 className="t-title !text-[24px] !leading-[30px]">{title}</h2> : title}
              </div>
            )}
            <div className="overflow-y-auto overscroll-contain flex-1 px-5 pb-safe">{children}</div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ───────── Ring ───────── */

export function Ring({
  value,
  size = 120,
  stroke = 10,
  color = 'var(--color-brand)',
  track = 'var(--color-card3)',
  children,
  glow,
}: {
  value: number; // 0..1+
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: ReactNode;
  glow?: boolean;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  const over = value > 1;
  const id = useId();
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90 overflow-visible">
        <defs>
          <filter id={`g${id}`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        {glow && v > 0 && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={over ? 'var(--color-warn)' : color}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * (1 - v) }}
            transition={{ type: 'spring', stiffness: 60, damping: 18 }}
            filter={`url(#g${id})`}
            opacity={0.35}
          />
        )}
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={over ? 'var(--color-warn)' : color}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - v) }}
          transition={{ type: 'spring', stiffness: 60, damping: 18 }}
        />
      </svg>
      <div className="absolute inset-0 grid place-items-center">{children}</div>
    </div>
  );
}

/* ───────── Bar ───────── */

export function Bar({ value, color, className, height = 6 }: { value: number; color: string; className?: string; height?: number }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className={cx('w-full rounded-full bg-card3 overflow-hidden', className)} style={{ height }}>
      <motion.div
        className="h-full rounded-full origin-left"
        style={{ background: value > 1.05 ? 'var(--color-warn)' : color, width: '100%' }}
        initial={{ scaleX: 0 }}
        animate={{ scaleX: v }}
        transition={{ type: 'spring', stiffness: 80, damping: 20 }}
      />
    </div>
  );
}

/* ───────── Animated number ───────── */

export function Count({ value, decimals = 0, className }: { value: number; decimals?: number; className?: string }) {
  const mv = useMotionValue(value);
  const sp = useSpring(mv, { stiffness: 90, damping: 20 });
  const text = useTransform(sp, (v) => v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }));
  useEffect(() => {
    mv.set(value);
  }, [value, mv]);
  return <motion.span className={className}>{text}</motion.span>;
}

/* ───────── Segmented ───────── */

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  className,
  size = 'md',
}: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const id = useId();
  return (
    <div className={cx('flex p-1 rounded-full bg-card3/70', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => {
            if (o.value !== value) sfx.toggle();
            onChange(o.value);
          }}
          className={cx('relative flex-1 rounded-full font-semibold transition-colors', size === 'sm' ? 'h-9 text-[15px] px-3' : 'h-10 text-[15px] px-3', o.value === value ? 'text-ink' : 'text-ink3')}
        >
          {o.value === value && <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-surface shadow-[var(--shadow-press)]" transition={spring} />}
          <span className="relative z-10">{o.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ───────── Choice card ───────── */

export function Choice({ selected, onClick, title, hint, icon, className }: { selected: boolean; onClick: () => void; title: ReactNode; hint?: ReactNode; icon?: ReactNode; className?: string }) {
  return (
    <Press
      silent
      onClick={() => {
        sfx.toggle();
        onClick();
      }}
      scale={0.98}
      className={cx(
        'w-full text-left rounded-[20px] border-2 px-4 py-3.5 flex items-center gap-3.5 transition-colors',
        selected ? 'border-brand bg-brand-soft' : 'border-transparent bg-card2',
        className,
      )}
    >
      {icon && <span className={cx('size-10 rounded-[14px] grid place-items-center shrink-0', selected ? 'bg-brand text-white' : 'bg-card2 text-ink2')}>{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block t-headline">{title}</span>
        {hint && <span className="block t-sub text-ink3 mt-0.5">{hint}</span>}
      </span>
      <span className={cx('size-5 rounded-full border-2 grid place-items-center shrink-0 transition-colors', selected ? 'border-brand bg-brand' : 'border-ink4')}>
        <AnimatePresence>{selected && <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} className="size-2 rounded-full bg-white" />}</AnimatePresence>
      </span>
    </Press>
  );
}

/* ───────── Stepper ───────── */

export function Stepper({
  value,
  onChange,
  step = 1,
  min = 0,
  max = 9999,
  decimals = 0,
  suffix,
  big,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  decimals?: number;
  suffix?: string;
  big?: boolean;
}) {
  const hold = useRef<number | undefined>(undefined);
  const valRef = useRef(value);
  valRef.current = value;
  const bump = useCallback(
    (dir: number) => {
      const next = Math.min(max, Math.max(min, Math.round((valRef.current + dir * step) * 100) / 100));
      if (next !== valRef.current) {
        sfx.tick();
        onChange(next);
      }
    },
    [max, min, step, onChange],
  );
  const start = (dir: number) => {
    bump(dir);
    let delay = 380;
    const loop = () => {
      bump(dir);
      delay = Math.max(50, delay * 0.8);
      hold.current = window.setTimeout(loop, delay);
    };
    hold.current = window.setTimeout(loop, delay);
  };
  const stop = () => clearTimeout(hold.current);
  const btn = cx('rounded-full bg-card2 grid place-items-center text-ink active:bg-card3 select-none font-medium', big ? 'size-14 text-2xl' : 'size-12 text-xl');
  return (
    <div className="flex items-center gap-3">
      <motion.button type="button" whileTap={{ scale: 0.9 }} className={btn} onPointerDown={() => start(-1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} aria-label="Decrease">
        −
      </motion.button>
      <div className={cx('flex-1 text-center num font-bold tracking-tight', big ? 'text-[40px] leading-none' : 'text-[24px]')}>
        {value.toFixed(decimals)}
        {suffix && <span className="text-ink3 text-[0.45em] ml-1">{suffix}</span>}
      </div>
      <motion.button type="button" whileTap={{ scale: 0.9 }} className={btn} onPointerDown={() => start(1)} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop} aria-label="Increase">
        +
      </motion.button>
    </div>
  );
}

/* ───────── Toasts ───────── */

type Toast = { id: number; text: ReactNode; tone?: 'ok' | 'err' | 'info'; action?: { label: string; run: () => void } };
const ToastCtx = createContext<(t: Omit<Toast, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((t: Omit<Toast, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((x) => [...x.slice(-2), { ...t, id }]);
    setTimeout(() => setToasts((x) => x.filter((y) => y.id !== id)), t.action ? 5000 : 3200);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {createPortal(
        <div className="fixed top-0 inset-x-0 z-[60] flex flex-col items-center gap-2 pt-safe px-4 pointer-events-none" aria-live="polite">
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                layout
                initial={{ y: -40, opacity: 0, scale: 0.9 }}
                animate={{ y: 0, opacity: 1, scale: 1 }}
                exit={{ y: -30, opacity: 0, scale: 0.95, transition: { duration: 0.18 } }}
                transition={spring}
                className="pointer-events-auto rounded-full pl-4 pr-2 py-2 flex items-center gap-3 text-[15px] font-semibold bg-ink text-on-ink shadow-[var(--shadow-float)] max-w-[440px]"
              >
                <span className={cx('size-2 rounded-full shrink-0', t.tone === 'err' ? 'bg-warn' : t.tone === 'info' ? 'bg-water' : 'bg-good')} />
                <span className="flex-1 py-1">{t.text}</span>
                {t.action && (
                  <button
                    type="button"
                    className="h-8 px-3 rounded-full bg-on-ink/15 text-on-ink text-[15px] font-semibold"
                    onClick={() => {
                      t.action!.run();
                      setToasts((x) => x.filter((y) => y.id !== t.id));
                    }}
                  >
                    {t.action.label}
                  </button>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        </div>,
        document.body,
      )}
    </ToastCtx.Provider>
  );
}

/* ───────── misc ───────── */

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="t-foot text-ink3 block mb-2">{label}</span>
      {children}
      {hint && <span className="block t-foot !font-normal text-ink3 mt-1.5">{hint}</span>}
    </label>
  );
}

export const inputCls =
  'w-full h-[54px] rounded-2xl bg-card2 border-2 border-transparent px-4 text-[17px] placeholder:text-ink3/80 focus:border-brand/50 focus:outline-none transition-colors';

export function Pill({ children, className, tone }: { children: ReactNode; className?: string; tone?: 'ember' | 'good' | 'warn' | 'muted' }) {
  const tones = {
    ember: 'bg-ember-soft text-ember2',
    good: 'bg-mint-soft text-good',
    warn: 'bg-warn/10 text-warn',
    muted: 'bg-card2 text-ink2',
  };
  return <span className={cx('inline-flex items-center gap-1 h-7 px-2.5 rounded-full t-cap', tones[tone ?? 'muted'], className)}>{children}</span>;
}

export function useCountdown(endAt: number | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endAt]);
  return endAt ? Math.max(0, endAt - now) : 0;
}

export function Burst({ trigger, color = 'var(--color-brand)' }: { trigger: number; color?: string }) {
  // Tiny particle burst used for set/meal completions.
  const [bursts, setBursts] = useState<number[]>([]);
  useEffect(() => {
    if (!trigger) return;
    setBursts((b) => [...b, trigger]);
    const t = setTimeout(() => setBursts((b) => b.filter((x) => x !== trigger)), 700);
    return () => clearTimeout(t);
  }, [trigger]);
  return (
    <span className="pointer-events-none absolute inset-0 grid place-items-center">
      {bursts.map((b) => (
        <span key={b} className="absolute">
          {Array.from({ length: 10 }).map((_, i) => {
            const a = (i / 10) * Math.PI * 2;
            return (
              <motion.span
                key={i}
                className="absolute size-1.5 rounded-full"
                style={{ background: color, left: -3, top: -3 }}
                initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                animate={{ x: Math.cos(a) * 34, y: Math.sin(a) * 34, opacity: 0, scale: 0.4 }}
                transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
              />
            );
          })}
        </span>
      ))}
    </span>
  );
}

export function animateScrollTop(el: HTMLElement | null) {
  if (!el) return;
  animate(el.scrollTop, 0, { duration: 0.4, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => (el.scrollTop = v) });
}
