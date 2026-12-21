import { Barbell, CaretRight, CheckCircle, Drop, Fire, Footprints, Heart, Moon, Plant, Plus } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useApp } from '../app-context';
import { SHORTCUT_NAME, ago, runShortcutUrl } from '../components/HealthSheet';
import { SmartCard } from '../components/SmartCard';
import { flexSuggestion } from '../lib/flex';
import { DailyGoals } from '../components/Game';
import { Companion } from '../companion/Companion';
import { Bar, Burst, Button, Count, Press, Ring, Sheet, Stepper, cx, useToast } from '../components/ui';
import { healthTrainingToday, useDerived } from '../lib/derived';
import { fmtDay } from '../lib/date';
import { setsDone, setsTotal } from '../lib/plan';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import { train } from '../lib/train';

const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.045, delayChildren: 0.03 } },
};
const rise = {
  hidden: { opacity: 0, y: 14 },
  show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 260, damping: 26 } },
};

type BlockKey = 'fuel' | 'train' | 'goals' | 'vitals' | 'brief';

const BLOCKS: Record<BlockKey, ReactNode> = {
  fuel: <FuelCard />,
  train: <TrainingCard />,
  goals: <DailyGoals />,
  vitals: (
    <>
      <WaterCard />
      <StepsCard />
    </>
  ),
  brief: <SmartCard />,
};

/** Hour of day (local) the user usually starts training — median of recent sessions, evening by default. */
function usualTrainingHour(workouts: { startedAt: number; skipped?: boolean }[]) {
  const hrs = workouts
    .filter((w) => !w.skipped && w.startedAt)
    .slice(-20)
    .map((w) => {
      const d = new Date(w.startedAt);
      return d.getHours() + d.getMinutes() / 60;
    })
    .sort((a, b) => a - b);
  return hrs.length >= 3 ? hrs[Math.floor(hrs.length / 2)] : 18;
}

/** Calories always lead. The workout row jumps above them around the user's usual training time. */
function useCardOrder(today: string): BlockKey[] {
  const workouts = useStore((s) => s.workouts);
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5 * 60 * 1000);
    return () => clearInterval(id);
  }, []);
  const now = new Date();
  const h = now.getHours() + now.getMinutes() / 60;
  const trained = workouts.some((w) => w.date === today && !w.skipped);
  const usual = usualTrainingHour(workouts);
  const nearSession = !trained && h >= usual - 2 && h <= usual + 2;
  // The monthly brief renders nothing between briefs, so it can sit high.
  return nearSession ? ['train', 'fuel', 'brief', 'goals', 'vitals'] : ['fuel', 'brief', 'train', 'goals', 'vitals'];
}

export function Today() {
  const d = useDerived();
  const { openCoach } = useApp();
  const order = useCardOrder(d.t);

  return (
    <motion.div variants={stagger} initial="hidden" animate="show" className="px-5 pt-safe pb-36 space-y-3">
      <motion.header variants={rise} className="flex items-end gap-3 pt-3 pb-2">
        <div className="flex-1 min-w-0">
          <div className="t-foot text-ink3">{fmtDay(d.t, { weekday: 'long', day: 'numeric', month: 'long' })}</div>
          <h1 className="t-large">Today</h1>
        </div>
        <Companion onTap={() => openCoach()} label="Chat with Oyo" className="size-[84px] -mr-2 -mb-1 shrink-0 cursor-pointer" />
      </motion.header>

      {order.map((k) => (
        <motion.div key={k} layout="position" variants={rise} className={k === 'vitals' ? 'grid grid-cols-2 gap-3' : undefined}>
          {BLOCKS[k]}
        </motion.div>
      ))}
    </motion.div>
  );
}

/* ───────── Shared bits ───────── */

/** Small tinted icon + label used as the top line of a card. */
export function CardLabel({ icon, tint, children, right }: { icon: ReactNode; tint: string; children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className={cx('size-8 rounded-full grid place-items-center shrink-0', tint)}>{icon}</span>
      <span className="t-callout text-ink2 flex-1 min-w-0 truncate">{children}</span>
      {right}
    </div>
  );
}

/* ───────── Training ───────── */

function HealthNudge({ minutes, label, action }: { minutes: number; label: string; action: React.ReactNode }) {
  return (
    <div className="rounded-[18px] bg-rose-soft p-3 pl-3.5 flex items-center gap-3">
      <Heart size={18} weight="fill" className="text-health shrink-0" />
      <span className="t-sub flex-1">
        <b className="font-semibold">{minutes} min</b> {label.toLowerCase()} in Health
      </span>
      {action}
    </div>
  );
}

/** One compact row: what to train today and one action. Details live on the Train tab. */
function TrainingCard() {
  const d = useDerived();
  const plan = useStore((s) => s.plan)!;
  const active = useStore((s) => s.train.active);
  const workouts = useStore((s) => s.workouts);
  const restFlag = useStore((s) => !!s.daily[d.t]?.rest);
  const { openWorkout, openWorkoutLog, setTab } = useApp();
  const toast = useToast();
  const st = useStore((x) => x);
  const detected = useMemo(() => healthTrainingToday(st, d), [st, d]);
  const flex = st.profile?.trainingMode === 'flex';
  const sug = useMemo(() => (flex ? flexSuggestion(workouts, d.t, restFlag) : null), [flex, workouts, d.t, restFlag]);
  const day = d.day!;
  const toTrain = () => (sfx.tap(), setTab('train'));

  let label: string;
  let title: string;
  let icon: ReactNode = <Barbell size={17} weight="fill" />;
  let tint = 'bg-ember-soft text-ember2';
  let action: ReactNode = null;
  let onRow = toTrain;

  if (active) {
    label = `In progress · ${setsDone(active)}/${setsTotal(active)} sets`;
    title = active.title;
    icon = <span className="size-2 rounded-full bg-ember animate-pulse" />;
    onRow = () => openWorkout();
    action = <Pill onClick={() => openWorkout()}>Resume</Pill>;
  } else if (flex && sug) {
    const doneToday = workouts.some((w) => w.date === d.t && !w.skipped);
    label = restFlag ? 'Rest day' : doneToday ? 'Done · up next' : 'Today';
    title = sug.title;
    if (sug.kind === 'rest' || restFlag) (icon = <Plant size={17} weight="fill" />), (tint = 'bg-mint-soft text-good');
    if (doneToday) (icon = <CheckCircle size={17} weight="fill" />), (tint = 'bg-mint-soft text-good');
    if (!doneToday && !restFlag) action = <Pill onClick={() => openWorkoutLog()}>Log</Pill>;
  } else if (day.kind === 'done') {
    label = 'Done';
    title = day.workout.title;
    icon = <CheckCircle size={17} weight="fill" />;
    tint = 'bg-mint-soft text-good';
  } else if (day.kind === 'rest') {
    label = 'Rest day';
    title = `Next: ${plan.sessions[day.next]?.title ?? '—'}`;
    icon = <Moon size={16} weight="fill" />;
    tint = 'bg-brand-soft text-brand';
  } else {
    const s = plan.sessions[day.sessionKey];
    label = day.rolledOver > 0 ? `Today · ${day.rolledOver}d late` : 'Today';
    title = s.title;
    action = (
      <Pill
        onClick={() => {
          train.start(day.sessionKey);
          setTab('train');
          openWorkout();
        }}
      >
        Start
      </Pill>
    );
  }

  const quickLog = () => {
    if (flex || day.kind !== 'workout') return openWorkoutLog();
    const w = train.quickComplete(day.sessionKey);
    if (w) {
      sfx.success();
      toast({ text: `${w.title} logged from Apple Health`, action: { label: 'Undo', run: () => undoQuick(w.id) } });
    }
  };

  return (
    <div className="space-y-3">
      <div className="card p-3 pl-4 flex items-center gap-3">
        <button type="button" onClick={onRow} className="flex-1 min-w-0 flex items-center gap-3 text-left">
          <span className={cx('size-10 rounded-full grid place-items-center shrink-0', tint)}>{icon}</span>
          <span className="min-w-0">
            <span className="block t-foot text-ink3 truncate">{label}</span>
            <span className="block t-headline truncate">{title}</span>
          </span>
        </button>
        {action ?? <CaretRight size={16} className="text-ink4 shrink-0 mr-1" />}
      </div>
      {detected && !active && (day.kind === 'workout' || (flex && detected.flex)) && (
        <HealthNudge minutes={detected.minutes} label={detected.label} action={<Button size="sm" onClick={quickLog}>Log it</Button>} />
      )}
    </div>
  );
}

function Pill({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Press onClick={onClick} scale={0.94} className="h-9 px-4 rounded-full bg-ink text-on-ink t-sub !font-semibold shrink-0">
      {children}
    </Press>
  );
}

function undoQuick(id: string) {
  const s = getState();
  const w = s.workouts.find((x) => x.id === id);
  if (!w || !s.plan) return;
  actions.deleteWorkout(id);
  const n = s.plan.cycle.length;
  // Step the cursor back to that session.
  let c = s.train.cursor;
  for (let i = 1; i <= n; i++) {
    const k = (s.train.cursor - i + n) % n;
    if (s.plan.cycle[k] === w.sessionKey) {
      c = k;
      break;
    }
  }
  actions.setTrain({ ...s.train, cursor: c });
}

/* ───────── Fuel ───────── */

export const MACROS = [
  { k: 'protein', l: 'Protein', c: 'var(--color-protein)' },
  { k: 'carbs', l: 'Carbs', c: 'var(--color-carbs)' },
  { k: 'fat', l: 'Fat', c: 'var(--color-fat)' },
  { k: 'fiber', l: 'Fiber', c: 'var(--color-fiber)' },
] as const;

function FuelCard() {
  const d = useDerived();
  const { setTab } = useApp();
  const t = d.targets!;
  const left = Math.round(t.kcal - d.totals.kcal);
  return (
    <Press silent onClick={() => (sfx.tap(), setTab('fuel'))} scale={0.985} className="card w-full text-left p-5" aria-label="Open food log">
      <div className="flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <div className="t-metric !text-[48px] !leading-[52px]">
            <Count value={Math.abs(left)} />
          </div>
          <div className={cx('t-sub mt-0.5', left < 0 ? 'text-warn' : 'text-ink3')}>{left < 0 ? 'Calories over' : 'Calories left'}</div>
        </div>
        <Ring value={d.totals.kcal / t.kcal} size={96} stroke={10} color="var(--color-ember)">
          <Fire size={26} weight="fill" className="text-ember" />
        </Ring>
      </div>
      <div className="grid grid-cols-3 gap-4 mt-5 pt-4 border-t border-line">
        {MACROS.slice(0, 3).map((m) => {
          const v = d.totals[m.k];
          const target = t[m.k];
          return (
            <div key={m.l} className="min-w-0">
              <div className="num t-headline">
                {Math.round(v)}
                <span className="t-sub text-ink3">/{target}g</span>
              </div>
              <div className="t-foot text-ink3 mb-2">{m.l}</div>
              <Bar value={v / target} color={m.c} height={5} />
            </div>
          );
        })}
      </div>
    </Press>
  );
}

/* ───────── Water & steps ───────── */

function WaterCard() {
  const d = useDerived();
  const ml = useStore((s) => s.daily[d.t]?.waterMl ?? 0);
  const target = d.targets!.waterMl;
  const [burst, setBurst] = useState(0);
  const [open, setOpen] = useState(false);
  return (
    <div className="card p-4 flex flex-col min-h-[172px]">
      <CardLabel icon={<Drop size={16} weight="fill" />} tint="bg-sky-soft text-sky">
        Water
      </CardLabel>
      <button type="button" onClick={() => (sfx.tap(), setOpen(true))} className="mt-3 text-left block flex-1" aria-label="Log a custom amount of water">
        <span className="t-title num">{(ml / 1000).toFixed(1)}</span>
        <span className="t-sub text-ink3"> / {(target / 1000).toFixed(1)} L</span>
        <Bar value={ml / target} color="var(--color-water)" height={5} className="mt-2.5" />
      </button>
      <motion.button
        type="button"
        whileTap={{ scale: 0.94 }}
        className="relative mt-3 h-10 rounded-full bg-sky-soft text-sky t-callout !font-semibold flex items-center justify-center gap-1"
        onClick={() => {
          sfx.water();
          setBurst(Date.now());
          actions.patchDaily(d.t, { waterMl: ml + 250 });
        }}
      >
        <Burst trigger={burst} color="var(--color-sky)" />
        <Plus size={14} weight="bold" /> 250 ml
      </motion.button>
      <WaterSheet open={open} onClose={() => setOpen(false)} current={ml} target={target} date={d.t} />
    </div>
  );
}

const WATER_PRESETS = [
  { ml: 150, label: 'Cup' },
  { ml: 250, label: 'Glass' },
  { ml: 330, label: 'Can' },
  { ml: 500, label: 'Bottle' },
  { ml: 750, label: 'Sports' },
  { ml: 1000, label: 'Big bottle' },
];

function WaterSheet({ open, onClose, current, target, date }: { open: boolean; onClose: () => void; current: number; target: number; date: string }) {
  const toast = useToast();
  const [amount, setAmount] = useState(300);
  const [mode, setMode] = useState<'add' | 'remove'>('add');
  useEffect(() => {
    if (open) {
      setMode('add');
      setAmount(300);
    }
  }, [open]);
  const apply = (delta: number) => {
    const before = current;
    const value = Math.max(0, before + delta);
    actions.patchDaily(date, { waterMl: value });
    if (delta > 0) sfx.water();
    else sfx.tick();
    toast({ text: `${delta > 0 ? '+' : '−'}${Math.abs(delta)} ml · ${(value / 1000).toFixed(2)} L today`, action: { label: 'Undo', run: () => actions.patchDaily(date, { waterMl: before }) } });
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Water">
      <div className="flex items-baseline gap-1.5 -mt-1">
        <span className="t-metric num">{(current / 1000).toFixed(2)}</span>
        <span className="t-sub text-ink3">/ {(target / 1000).toFixed(1)} L</span>
      </div>
      <Bar value={current / target} color="var(--color-water)" height={6} className="mt-3" />

      <div className="grid grid-cols-3 gap-2 mt-6">
        {WATER_PRESETS.map((p) => (
          <Press key={p.ml} silent scale={0.94} onClick={() => apply(p.ml)} className="h-[72px] rounded-[20px] bg-card2 flex flex-col items-center justify-center gap-0.5">
            <span className="num t-headline text-sky">{p.ml >= 1000 ? `${p.ml / 1000} L` : `${p.ml} ml`}</span>
            <span className="t-foot text-ink3">{p.label}</span>
          </Press>
        ))}
      </div>

      <div className="flex items-center justify-between mt-7 mb-4">
        <span className="t-headline">Custom</span>
        <div className="flex p-0.5 rounded-full bg-card3/70">
          {(['add', 'remove'] as const).map((m) => (
            <button key={m} type="button" onClick={() => (sfx.toggle(), setMode(m))} className={cx('h-8 px-3.5 rounded-full t-foot capitalize transition-colors', mode === m ? 'bg-surface text-ink shadow-[var(--shadow-press)]' : 'text-ink3')}>
              {m}
            </button>
          ))}
        </div>
      </div>
      <Stepper value={amount} onChange={setAmount} step={50} min={50} max={3000} suffix="ml" big />
      <Button size="lg" className="w-full mt-6 mb-2" onClick={() => apply(mode === 'add' ? amount : -Math.min(amount, current))} disabled={mode === 'remove' && current === 0}>
        {mode === 'add' ? `Add ${amount} ml` : `Remove ${Math.min(amount, current)} ml`}
      </Button>
    </Sheet>
  );
}

function StepsCard() {
  const d = useDerived();
  const day = useStore((s) => s.daily[d.t]);
  const health = useStore((s) => s.health);
  const steps = day?.steps ?? 0;
  const fromHealth = !!day?.healthAt;
  const target = d.targets!.steps;
  const [open, setOpen] = useState(false);
  const [val, setVal] = useState(steps);
  return (
    <>
      <Press
        silent
        scale={0.97}
        onClick={() => {
          sfx.tap();
          setVal(steps || 5000);
          setOpen(true);
        }}
        className="card p-4 text-left flex flex-col min-h-[172px]"
      >
        <CardLabel icon={<Footprints size={16} weight="fill" />} tint="bg-mint-soft text-good" right={fromHealth ? <Heart size={13} weight="fill" className="text-health" aria-label="From Apple Health" /> : undefined}>
          Steps
        </CardLabel>
        <div className="mt-3 flex-1">
          <span className="t-title num">{steps ? steps.toLocaleString() : '0'}</span>
          <Bar value={steps / target} color="var(--color-mint)" height={5} className="mt-2.5" />
        </div>
        <div className="t-foot text-ink3 mt-3 h-10 flex items-center num">
          {day?.activeKcal ? `${Math.round(day.activeKcal)} active kcal` : `Goal ${target.toLocaleString()}`}
        </div>
      </Press>
      <Sheet open={open} onClose={() => setOpen(false)} title="Steps">
        {health.connected && (
          <div className="-mt-1 mb-6">
            <a
              href={runShortcutUrl()}
              onClick={() => {
                sfx.tap();
                setOpen(false);
              }}
              className="flex h-12 rounded-full bg-health text-white items-center justify-center gap-2 text-[16px] font-semibold"
            >
              <Heart size={18} weight="fill" /> Sync from Apple Health
            </a>
            <p className="t-foot text-ink3 mt-2 text-center">{day?.healthAt ? `Last synced ${ago(day.healthAt)}` : `Runs “${SHORTCUT_NAME}”`}</p>
            <div className="hairline my-6" />
          </div>
        )}
        <Stepper value={val} onChange={setVal} step={500} min={0} max={60000} big />
        <div className="flex gap-2 mt-5 flex-wrap justify-center">
          {[4000, 6000, 8000, 10000, 12000].map((v) => (
            <button key={v} type="button" className={cx('h-10 px-4 rounded-full t-callout num transition-colors', val === v ? 'bg-ink text-on-ink' : 'bg-card2 text-ink2')} onClick={() => (sfx.tick(), setVal(v))}>
              {v / 1000}k
            </button>
          ))}
        </div>
        <Button
          size="lg"
          className="w-full mt-6 mb-2"
          onClick={() => {
            actions.patchDaily(d.t, { steps: val });
            sfx.pop();
            setOpen(false);
          }}
        >
          Save
        </Button>
      </Sheet>
    </>
  );
}
