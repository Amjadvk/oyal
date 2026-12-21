import { ArrowLeft, Barbell, Bicycle, Chair, Couch, Fire, GenderFemale, GenderMale, House, Lightning, PersonSimpleRun, PersonSimpleWalk, Plant, Feather, Rabbit, Gauge, Warning } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState, type ReactNode } from 'react';
import { Oyo } from '../components/Oyo';
import { Ruler } from '../components/Ruler';
import { Button, Choice, Count, Press, Segmented, Stepper, cx, inputCls } from '../components/ui';
import { ACTIVITY, bmi, bmiBand, computeTargets, kgToLb, lbToKg, PACE } from '../lib/calc';
import { addDays, fmtDay, today } from '../lib/date';
import { generatePlan } from '../lib/plan';
import { sfx, unlockAudio } from '../lib/sound';
import { actions } from '../lib/store';
import type { Limitation, Profile } from '../lib/types';

const defaults: Profile = {
  name: '',
  sex: 'male',
  age: 28,
  heightCm: 175,
  startWeightKg: 90,
  goalWeightKg: 75,
  activity: 'light',
  experience: 'beginner',
  daysPerWeek: 4,
  sessionMin: 60,
  equipment: 'gym',
  limitations: [],
  pace: 'steady',
  units: 'metric',
  cuisine: '',
  diet: 'any',
  startDate: today(),
};

const STEPS = ['welcome', 'you', 'body', 'weight', 'activity', 'training', 'equipment', 'limits', 'pace', 'food', 'plan'] as const;

export function Onboarding({ initial, onDone }: { initial?: Profile | null; onDone?: () => void }) {
  const [p, setP] = useState<Profile>(initial ?? defaults);
  const [i, setI] = useState(initial ? 1 : 0);
  const [dir, setDir] = useState(1);
  const step = STEPS[i];
  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP((x) => ({ ...x, [k]: v }));

  const go = (d: number) => {
    unlockAudio();
    sfx.swoosh();
    setDir(d);
    setI((x) => Math.max(0, Math.min(STEPS.length - 1, x + d)));
  };

  const finish = () => {
    sfx.success();
    actions.saveProfile({ ...p, startDate: initial?.startDate ?? today() }, { regenPlan: true });
    onDone?.();
  };

  const imperial = p.units === 'imperial';
  const disp = (kg: number) => (imperial ? Math.round(kgToLb(kg) * 10) / 10 : kg);
  const fromDisp = (v: number) => (imperial ? Math.round(lbToKg(v) * 100) / 100 : v);
  const unit = imperial ? 'lb' : 'kg';

  const screens: Record<(typeof STEPS)[number], { title?: ReactNode; sub?: ReactNode; body: ReactNode; cta?: string; valid?: boolean }> = {
    welcome: { body: null },
    you: {
      title: "Let's get to know you",
      sub: 'This shapes your calories, training and coaching.',
      valid: p.name.trim().length > 0,
      body: (
        <div className="space-y-5">
          <input className={inputCls} placeholder="Your first name" value={p.name} onChange={(e) => set('name', e.target.value)} autoComplete="given-name" />
          <div className="grid grid-cols-2 gap-3">
            {(['male', 'female'] as const).map((s) => (
              <Press
                key={s}
                silent
                onClick={() => {
                  sfx.toggle();
                  set('sex', s);
                }}
                className={cx('h-28 rounded-[24px] border-2 flex flex-col items-center justify-center gap-2 transition-colors', p.sex === s ? 'border-brand bg-brand-soft text-brand2' : 'border-transparent bg-card text-ink2')}
              >
                {s === 'male' ? <GenderMale size={30} weight="duotone" /> : <GenderFemale size={30} weight="duotone" />}
                <span className="capitalize text-[15px] font-semibold">{s}</span>
              </Press>
            ))}
          </div>
          <p className="text-[13px] text-ink3">Used only for the metabolic-rate formula.</p>
        </div>
      ),
    },
    body: {
      title: 'Age & height',
      body: (
        <div className="space-y-8">
          <Segmented value={p.units} onChange={(u) => set('units', u)} options={[{ value: 'metric', label: 'kg · cm' }, { value: 'imperial', label: 'lb · ft' }]} />
          <div className="card p-5">
            <div className="t-foot text-ink2 mb-3">Age</div>
            <Stepper value={p.age} onChange={(v) => set('age', v)} min={14} max={90} suffix="yrs" big />
          </div>
          <div className="card p-5">
            <div className="t-foot text-ink2 mb-3">Height</div>
            {imperial ? (
              <div className="text-center">
                <Stepper value={Math.round(p.heightCm / 2.54)} onChange={(v) => set('heightCm', Math.round(v * 2.54))} min={48} max={90} suffix="in" big />
                <div className="text-ink3 text-sm mt-2 num">
                  {Math.floor(p.heightCm / 2.54 / 12)}′ {Math.round(p.heightCm / 2.54) % 12}″
                </div>
              </div>
            ) : (
              <Stepper value={p.heightCm} onChange={(v) => set('heightCm', v)} min={120} max={230} suffix="cm" big />
            )}
          </div>
        </div>
      ),
    },
    weight: {
      title: 'Where you are, where you’re going',
      body: <WeightStep p={p} set={set} disp={disp} fromDisp={fromDisp} unit={unit} />,
      valid: p.goalWeightKg < p.startWeightKg,
    },
    activity: {
      title: 'Outside the gym, you are…',
      sub: 'Be honest — most people overestimate this.',
      body: (
        <div className="space-y-2.5">
          {(Object.keys(ACTIVITY) as (keyof typeof ACTIVITY)[]).map((k, idx) => (
            <Choice
              key={k}
              selected={p.activity === k}
              onClick={() => set('activity', k)}
              title={ACTIVITY[k].label}
              hint={ACTIVITY[k].hint}
              icon={[<Couch key="a" size={22} weight="duotone" />, <PersonSimpleWalk key="b" size={22} weight="duotone" />, <Bicycle key="c" size={22} weight="duotone" />, <PersonSimpleRun key="d" size={22} weight="duotone" />, <Lightning key="e" size={22} weight="duotone" />][idx]}
            />
          ))}
        </div>
      ),
    },
    training: {
      title: 'Your training week',
      body: (
        <div className="space-y-7">
          <div>
            <div className="t-foot text-ink2 mb-3">Days per week</div>
            <div className="grid grid-cols-4 gap-2.5">
              {([3, 4, 5, 6] as const).map((d) => (
                <Press
                  key={d}
                  silent
                  onClick={() => {
                    sfx.toggle();
                    set('daysPerWeek', d);
                  }}
                  className={cx('h-20 rounded-[22px] border-2 flex flex-col items-center justify-center', p.daysPerWeek === d ? 'border-ink bg-ink text-on-ink' : 'border-transparent bg-card')}
                >
                  <span className="t-title">{d}</span>
                  <span className="text-[12px] mt-1 opacity-70">days</span>
                </Press>
              ))}
            </div>
            <p className="text-[15px] text-ink3 mt-2.5">
              {{ 3: 'Full body ×3 — efficient and great for beginners.', 4: 'Upper / Lower split — the best balance for a cut.', 5: 'Upper / Lower + Push / Pull / Legs.', 6: 'Push / Pull / Legs twice — high volume.' }[p.daysPerWeek]}
            </p>
          </div>
          <div>
            <div className="t-foot text-ink2 mb-3">Session length</div>
            <Segmented value={String(p.sessionMin) as '60'} onChange={(v) => set('sessionMin', Number(v) as Profile['sessionMin'])} options={['45', '60', '75', '90'].map((v) => ({ value: v as '60', label: `${v}m` }))} />
          </div>
          <div>
            <div className="t-foot text-ink2 mb-3">Lifting experience</div>
            <Segmented value={p.experience} onChange={(v) => set('experience', v)} options={[{ value: 'beginner', label: 'New' }, { value: 'intermediate', label: '1–3 yrs' }, { value: 'advanced', label: '3+ yrs' }]} />
          </div>
        </div>
      ),
    },
    equipment: {
      title: 'Where do you train?',
      body: (
        <div className="space-y-2.5">
          <Choice selected={p.equipment === 'gym'} onClick={() => set('equipment', 'gym')} title="Commercial gym" hint="Barbells, machines, cables, dumbbells" icon={<Barbell size={22} weight="duotone" />} />
          <Choice selected={p.equipment === 'dumbbells'} onClick={() => set('equipment', 'dumbbells')} title="Home with dumbbells" hint="Adjustable dumbbells + a bench" icon={<House size={22} weight="duotone" />} />
          <Choice selected={p.equipment === 'bodyweight'} onClick={() => set('equipment', 'bodyweight')} title="Bodyweight & bands" hint="Floor space and a resistance band" icon={<Chair size={22} weight="duotone" />} />
        </div>
      ),
    },
    limits: {
      title: 'Anything to protect?',
      sub: 'Oyal avoids risky movements and picks friendlier alternatives.',
      body: (
        <div className="grid grid-cols-2 gap-2.5">
          {(
            [
              ['knees', 'Knees'],
              ['lowerBack', 'Lower back'],
              ['shoulders', 'Shoulders'],
              ['wrists', 'Wrists'],
            ] as [Limitation, string][]
          ).map(([k, label]) => {
            const on = p.limitations.includes(k);
            return (
              <Press
                key={k}
                silent
                onClick={() => {
                  sfx.toggle();
                  set('limitations', on ? p.limitations.filter((x) => x !== k) : [...p.limitations, k]);
                }}
                className={cx('h-24 rounded-[22px] border-2 flex flex-col items-start justify-between p-4 text-left', on ? 'border-warn bg-warn/10' : 'border-transparent bg-card')}
              >
                <Warning size={20} weight={on ? 'fill' : 'duotone'} className={on ? 'text-warn' : 'text-ink3'} />
                <span className="text-[15px] font-semibold">{label}</span>
              </Press>
            );
          })}
          <p className="col-span-2 text-[15px] text-ink3 mt-2">Nothing hurts? Skip this. Real pain → see a physio.</p>
        </div>
      ),
    },
    pace: {
      title: 'How fast do you want to cut?',
      body: (
        <div className="space-y-2.5">
          {(['gentle', 'steady', 'aggressive'] as const).map((k, idx) => (
            <Choice
              key={k}
              selected={p.pace === k}
              onClick={() => set('pace', k)}
              title={
                <span className="flex items-center gap-2">
                  {PACE[k].label}
                  <span className="num text-ink3 text-[15px]">
                    −{disp(p.startWeightKg * PACE[k].pct).toFixed(1)} {unit}/wk
                  </span>
                </span>
              }
              hint={PACE[k].hint}
              icon={[<Feather key="t" size={22} weight="duotone" />, <Gauge key="g" size={22} weight="duotone" />, <Rabbit key="r" size={22} weight="duotone" />][idx]}
            />
          ))}
        </div>
      ),
    },
    food: {
      title: 'How do you eat?',
      sub: 'Helps the AI scanner read your plates correctly.',
      body: (
        <div className="space-y-6">
          <div className="flex flex-wrap gap-2">
            {(['any', 'eggetarian', 'vegetarian', 'pescatarian', 'vegan'] as const).map((d) => (
              <Press
                key={d}
                silent
                onClick={() => {
                  sfx.toggle();
                  set('diet', d);
                }}
                className={cx('h-11 px-4 rounded-full border text-[15px] font-semibold capitalize', p.diet === d ? 'bg-ink text-on-ink border-ink' : 'border-transparent bg-card text-ink2')}
              >
                {d === 'any' ? 'Eat everything' : d}
              </Press>
            ))}
          </div>
          <div>
            <div className="t-foot text-ink2 mb-2">Usual cuisine (optional)</div>
            <input className={inputCls} placeholder="e.g. Kerala, South Indian, Arabic" value={p.cuisine} onChange={(e) => set('cuisine', e.target.value)} />
          </div>
        </div>
      ),
    },
    plan: { body: <PlanReveal p={p} />, cta: initial ? 'Save changes' : 'Start my cut' },
  };

  const s = screens[step];

  if (step === 'welcome') {
    return (
      <div className="min-h-dvh relative overflow-hidden flex flex-col">
        <div className="pt-safe px-5 flex-1 flex flex-col">
          <div className="relative flex-1 grid place-items-center mt-3">
          <motion.div initial={{ scale: 0.6, opacity: 0, y: 30 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 200, damping: 16, delay: 0.1 }}>
            <Oyo pose="wave" size={190} float pop={false} />
          </motion.div>
          </div>
        </div>
        <div className="relative px-6 pt-6 pb-safe max-w-[480px] w-full mx-auto">
          <motion.div initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}>
                        <h1 className="t-large !text-[32px] !leading-[38px]">
              Lose the fat.
              <br />
              <span className="text-ink3">Keep the muscle.</span>
            </h1>
            <p className="t-body text-ink2 mt-3 max-w-[34ch]">A few quick questions, then your plan.</p>
          </motion.div>
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.7 }} className="mt-8 mb-4">
            <Button size="lg" className="w-full" onClick={() => go(1)}>
              Build my plan
            </Button>
          </motion.div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh flex flex-col max-w-[520px] mx-auto">
      <div className="pt-safe px-5 flex items-center gap-3">
        <Press onClick={() => (i === 1 && initial ? onDone?.() : go(-1))} className="size-11 -ml-2 rounded-full grid place-items-center text-ink2" aria-label="Back">
          <ArrowLeft size={22} />
        </Press>
        <div className="flex-1 h-1.5 rounded-full bg-card3 overflow-hidden">
          <motion.div className="h-full bg-brand rounded-full" animate={{ width: `${(i / (STEPS.length - 1)) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20 }} />
        </div>
        <span className="num text-[13px] text-ink3 w-10 text-right">
          {i}/{STEPS.length - 1}
        </span>
      </div>
      <div className="flex-1 relative overflow-hidden">
        <AnimatePresence mode="popLayout" custom={dir} initial={false}>
          <motion.div
            key={step}
            custom={dir}
            variants={{
              enter: (d: number) => ({ x: d * 60, opacity: 0 }),
              center: { x: 0, opacity: 1 },
              exit: (d: number) => ({ x: d * -60, opacity: 0 }),
            }}
            initial="enter"
            animate="center"
            exit="exit"
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="px-5 pt-8 pb-36"
          >
            {s.title && <h1 className="t-large max-w-[16ch]">{s.title}</h1>}
            {s.sub && <p className="t-body text-ink3 mt-2">{s.sub}</p>}
            <div className="mt-7">{s.body}</div>
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="fixed bottom-0 inset-x-0 z-20">
        <div className="max-w-[520px] mx-auto px-5 pb-safe pt-6 bg-gradient-to-t from-bg via-bg/95 to-transparent">
          <Button size="lg" className="w-full mb-2" disabled={s.valid === false} onClick={() => (step === 'plan' ? finish() : go(1))} icon={step === 'plan' ? <Fire size={20} weight="fill" /> : undefined}>
            {s.cta ?? 'Continue'}
          </Button>
        </div>
      </div>
    </div>
  );
}

function WeightStep({ p, set, disp, fromDisp, unit }: { p: Profile; set: <K extends keyof Profile>(k: K, v: Profile[K]) => void; disp: (kg: number) => number; fromDisp: (v: number) => number; unit: string }) {
  const [which, setWhich] = useState<'now' | 'goal'>('now');
  const v = which === 'now' ? p.startWeightKg : p.goalWeightKg;
  const b = bmi(p.startWeightKg, p.heightCm);
  const band = bmiBand(b);
  const goalB = bmi(p.goalWeightKg, p.heightCm);
  // Freeze the ruler range per tab so it doesn't shift while scrolling.
  const [min, max] = useMemo(() => {
    const c = disp(v);
    return [Math.max(30, Math.floor(c - 40)), Math.ceil(c + 40)];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [which, unit]);
  const center = disp(v);
  return (
    <div>
      <div className="grid grid-cols-2 gap-2.5">
        {(['now', 'goal'] as const).map((k) => (
          <Press
            key={k}
            silent
            onClick={() => {
              sfx.toggle();
              setWhich(k);
            }}
            className={cx('rounded-[22px] border-2 p-4 text-left transition-colors', which === k ? 'border-brand bg-brand-soft' : 'border-transparent bg-card')}
          >
            <div className="t-foot text-ink3">{k === 'now' ? 'Current' : 'Goal'}</div>
            <div className="t-large mt-1 num">
              {disp(k === 'now' ? p.startWeightKg : p.goalWeightKg).toFixed(1)}
              <span className="text-[15px] text-ink3 ml-1">{unit}</span>
            </div>
          </Press>
        ))}
      </div>
      <div className="mt-6" key={which + unit}>
        <Ruler value={center} min={min} max={max} onChange={(nv) => set(which === 'now' ? 'startWeightKg' : 'goalWeightKg', fromDisp(nv))} />
      </div>
      <div className="card p-5 mt-6">
        <div className="flex items-baseline justify-between">
          <span className="t-headline">Your BMI</span>
          <span className={cx('text-[15px]', band.tone === 'win' ? 'text-good' : band.tone === 'warn' ? 'text-warn' : 'text-amber-ink')}>{band.label}</span>
        </div>
        <div className="text-[40px] leading-[44px] font-bold tracking-[-0.03em] mt-1 num">
          <Count value={b} decimals={1} />
        </div>
        <BmiScale value={b} goal={goalB} />
        <p className="text-[15px] text-ink3 mt-3">
          Goal BMI <span className="num text-ink2">{goalB.toFixed(1)}</span> · {p.goalWeightKg < p.startWeightKg ? `${disp(p.startWeightKg - p.goalWeightKg).toFixed(1)} ${unit} to lose` : 'goal must be below current weight'}
        </p>
      </div>
    </div>
  );
}

export function BmiScale({ value, goal }: { value: number; goal?: number }) {
  const lo = 16;
  const hi = 40;
  const pos = (v: number) => `${Math.max(0, Math.min(1, (v - lo) / (hi - lo))) * 100}%`;
  return (
    <div className="relative mt-4 mb-1">
      <div className="h-2 rounded-full overflow-hidden flex">
        <div style={{ width: `${((18.5 - lo) / (hi - lo)) * 100}%` }} className="bg-sky/60" />
        <div style={{ width: `${((25 - 18.5) / (hi - lo)) * 100}%` }} className="bg-good/70" />
        <div style={{ width: `${((30 - 25) / (hi - lo)) * 100}%` }} className="bg-amber/70" />
        <div className="flex-1 bg-warn/70" />
      </div>
      {goal && <div className="absolute -top-1 h-4 w-0.5 bg-good rounded" style={{ left: pos(goal) }} />}
      <motion.div className="absolute -top-1.5 size-5 -ml-2.5 rounded-full bg-white border-[3px] border-ink shadow" animate={{ left: pos(value) }} transition={{ type: 'spring', stiffness: 200, damping: 24 }} />
    </div>
  );
}

function PlanReveal({ p }: { p: Profile }) {
  const t = useMemo(() => computeTargets(p, p.startWeightKg), [p]);
  const plan = useMemo(() => generatePlan(p), [p]);
  const weeks = Math.ceil((p.startWeightKg - p.goalWeightKg) / t.weeklyLossKg);
  const eta = addDays(today(), weeks * 7);
  return (
    <div>
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}>
        <div className="flex items-center gap-3">
          <Oyo pose="celebrate" size={96} />
          <div className="t-foot text-brand2">Your cut is ready, {p.name || 'athlete'}!</div>
        </div>
        <h1 className="t-large mt-2">
          <Count value={t.kcal} /> kcal
          <br />
          <span className="text-ink3">a day.</span>
        </h1>
      </motion.div>
      <div className="grid grid-cols-3 gap-2.5 mt-6">
        {[
          { l: 'Protein', v: t.protein, c: 'var(--color-protein)' },
          { l: 'Carbs', v: t.carbs, c: 'var(--color-carbs)' },
          { l: 'Fat', v: t.fat, c: 'var(--color-fat)' },
        ].map((m, idx) => (
          <motion.div key={m.l} className="card p-3.5" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.15 + idx * 0.07 }}>
            <div className="size-2 rounded-full mb-3" style={{ background: m.c }} />
            <div className="num t-title">
              <Count value={m.v} />
              <span className="text-[13px] text-ink3">g</span>
            </div>
            <div className="text-[13px] text-ink3">{m.l}</div>
          </motion.div>
        ))}
      </div>
      <motion.div className="card p-5 mt-2.5" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.4 }}>
        <div className="flex justify-between text-[15px]">
          <span className="text-ink3">Maintenance</span>
          <span className="num">{t.tdee} kcal</span>
        </div>
        <div className="flex justify-between text-[15px] mt-2">
          <span className="text-ink3">Daily deficit</span>
          <span className="num text-ember2 font-semibold">−{t.tdee - t.kcal} kcal</span>
        </div>
        <div className="flex justify-between text-[15px] mt-2">
          <span className="text-ink3">Goal around</span>
          <span className="num">{fmtDay(eta, { month: 'short', year: 'numeric' })}</span>
        </div>
        <div className="flex justify-between text-[15px] mt-2">
          <span className="text-ink3">Water · Steps</span>
          <span className="num">
            {(t.waterMl / 1000).toFixed(1)} L · {(t.steps / 1000).toFixed(0)}k
          </span>
        </div>
      </motion.div>
      <motion.div className="card p-5 mt-2.5" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }}>
        <div className="flex items-baseline justify-between">
          <div className="text-[15px] font-semibold">{plan.name}</div>
          <div className="t-foot text-ink3">{p.daysPerWeek}× / week</div>
        </div>
        <div className="grid grid-cols-7 gap-1.5 mt-4">
          {plan.cycle.map((k, idx) => (
            <div key={idx} className="flex flex-col items-center gap-1.5">
              <div className={cx('w-full aspect-[3/4] rounded-xl grid place-items-center text-[12px] font-medium', k === 'REST' ? 'bg-mint-soft text-good' : 'bg-ember-soft text-ember2')}>
                {k === 'REST' ? <Plant size={14} /> : k.replace('2', '')}
              </div>
              <span className="text-[12px] text-ink3 num">D{idx + 1}</span>
            </div>
          ))}
        </div>
        <p className="text-[13px] text-ink3 mt-3">Miss a day? Your session just waits for you. Rest days slide with it.</p>
      </motion.div>
    </div>
  );
}
