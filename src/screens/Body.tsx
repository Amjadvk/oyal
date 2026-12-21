import { Brain, Fire, Flag, Footprints, Heart, Moon, Plus, Trash, TrendDown, TrendUp } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { useApp } from '../app-context';
import { WeightChart } from '../components/WeightChart';
import { Insights } from '../components/Insights';
import { Button, Count, Press, Segmented, cx, useToast } from '../components/ui';
import { BmiScale } from './Onboarding';
import { bmiBand, fmtWeight, kgToLb, wUnit } from '../lib/calc';
import { useDerived } from '../lib/derived';
import { addDays, daysBetween, fmtDay, relDay } from '../lib/date';
import { sfx } from '../lib/sound';
import { actions, useStore } from '../lib/store';

export function Body() {
  const d = useDerived();
  const profile = useStore((s) => s.profile)!;
  const weights = useStore((s) => s.weights);
  const { openWeight, openSettings } = useApp();
  const toast = useToast();
  const [range, setRange] = useState<'14' | '30' | '90' | 'all'>('30');
  const [allW, setAllW] = useState(false);
  const u = profile.units;
  const conv = (kg: number) => (u === 'imperial' ? kgToLb(kg) : kg);

  const lost = profile.startWeightKg - d.trendKg;
  const toGo = Math.max(0, d.trendKg - profile.goalWeightKg);
  const total = profile.startWeightKg - profile.goalWeightKg;
  const progress = total > 0 ? Math.max(0, Math.min(1, lost / total)) : 0;
  const band = d.bmi ? bmiBand(d.bmi) : null;
  const weeksIn = Math.max(0, Math.floor(daysBetween(profile.startDate, d.t) / 7));

  return (
    <div className="px-5 pt-safe pb-36 space-y-3">
      <header className="pt-3 pb-1 flex items-end justify-between">
        <div>
          <div className="t-foot text-ink3">Week {weeksIn + 1} of your cut</div>
          <h1 className="t-large">Body</h1>
        </div>
        <div className="flex items-center gap-2 mb-0.5">
          <Button size="sm" onClick={openWeight} icon={<Plus size={16} weight="bold" />}>
            Weigh in
          </Button>
          <Press onClick={openSettings} scale={0.94} className="size-9 rounded-full bg-brand-soft text-brand grid place-items-center t-sub !font-semibold" aria-label="Profile and settings">
            {(profile.name.trim()[0] || 'A').toUpperCase()}
          </Press>
        </div>
      </header>

      <div className="card p-5 pb-4">
        <div className="flex items-end justify-between">
          <div>
            <div className="t-sub text-ink3">Trend weight</div>
            <div className="t-metric !text-[48px] !leading-[52px] mt-0.5">
              <Count value={conv(d.trendKg)} decimals={1} />
              <span className="t-headline !font-medium text-ink3 ml-1">{wUnit(u)}</span>
            </div>
          </div>
          {d.rate !== null && (
            <div className={cx('h-8 px-3 mb-2 rounded-full flex items-center gap-1 t-foot !font-semibold num', d.rate <= 0 ? 'bg-mint-soft text-good' : 'bg-warn/10 text-warn')}>
              {d.rate <= 0 ? <TrendDown size={16} weight="bold" /> : <TrendUp size={16} weight="bold" />}
              {fmtWeight(Math.abs(d.rate), u, 2)}/wk
            </div>
          )}
        </div>
        <div className="mt-4 -mx-1">
          <WeightChart series={d.series} goalKg={profile.goalWeightKg} units={u} rangeDays={range === 'all' ? null : Number(range)} />
        </div>
        <Segmented size="sm" className="mt-3" value={range} onChange={setRange} options={[{ value: '14', label: '2W' }, { value: '30', label: '1M' }, { value: '90', label: '3M' }, { value: 'all', label: 'All' }]} />
      </div>

      {/* Goal progress */}
      <div className="card p-5">
        <div className="flex items-baseline justify-between">
          <span className="t-headline">Goal</span>
          <span className="t-sub text-ink3 num">{Math.round(progress * 100)}% there</span>
        </div>
        <div className="relative mt-4 h-2.5 rounded-full bg-card3">
          <motion.div className="absolute inset-y-0 left-0 rounded-full bg-brand" initial={{ width: 0 }} animate={{ width: `${Math.max(2, progress * 100)}%` }} transition={{ type: 'spring', stiffness: 60, damping: 18 }} />
        </div>
        <div className="flex justify-between mt-2 t-foot num text-ink3">
          <span>
            {fmtWeight(profile.startWeightKg, u)} {wUnit(u)}
          </span>
          <span className="flex items-center gap-1 text-good !font-semibold">
            <Flag size={13} weight="fill" /> {fmtWeight(profile.goalWeightKg, u)} {wUnit(u)}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3 mt-5 pt-4 border-t border-line">
          <Stat label="Lost" value={`${lost >= 0 ? '' : '+'}${fmtWeight(Math.abs(lost), u)}`} unit={wUnit(u)} tone={lost >= 0 ? 'good' : 'warn'} />
          <Stat label="To go" value={fmtWeight(toGo, u)} unit={wUnit(u)} />
          <Stat label="Goal date" value={d.goalDate ? fmtDay(d.goalDate, { day: 'numeric', month: 'short' }) : '—'} />
        </div>
      </div>

      <div className="pt-5">
        <Insights />
      </div>

      <Vitals />

      {/* Adaptive TDEE */}
      <div className="card p-5">
        <div className="flex items-center gap-2.5">
          <span className="size-8 rounded-full bg-brand-soft text-brand grid place-items-center">
            <Brain size={17} weight="fill" />
          </span>
          <span className="t-callout text-ink2">Real maintenance</span>
        </div>
        {d.adaptive ? (
          <>
            <div className="t-title num mt-3">
              {d.adaptive.tdee.toLocaleString()} <span className="t-sub text-ink3">kcal/day</span>
            </div>
            <div className="t-sub text-ink3 num">
              From {d.adaptive.loggedDays} logged days · formula said {Math.round(d.targets!.tdee).toLocaleString()}
            </div>
            <Press
              silent
              onClick={() => {
                sfx.toggle();
                actions.saveProfile({ ...profile, useAdaptive: !profile.useAdaptive });
                toast({ text: profile.useAdaptive ? 'Back to the formula estimate' : 'Targets now use your real maintenance' });
              }}
              className="mt-4 w-full flex items-center justify-between gap-3"
            >
              <span className="t-callout">Use for my target</span>
              <span className={cx('w-[51px] h-[31px] rounded-full p-0.5 transition-colors shrink-0', profile.useAdaptive ? 'bg-good' : 'bg-card3')}>
                <motion.span className="block size-[27px] rounded-full bg-white shadow-[var(--shadow-press)]" animate={{ x: profile.useAdaptive ? 20 : 0 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }} />
              </span>
            </Press>
          </>
        ) : (
          <div className="t-sub text-ink3 mt-3">Unlocks after about 2 weeks of logging and weigh-ins.</div>
        )}
      </div>

      {d.bmi && band && (
        <div className="card p-5">
          <div className="flex justify-between items-baseline">
            <span className="t-headline">BMI</span>
            <span className={cx('t-callout !font-semibold', band.tone === 'win' ? 'text-good' : band.tone === 'warn' ? 'text-warn' : 'text-amber-ink')}>{band.label}</span>
          </div>
          <div className="t-title num mt-1">{d.bmi.toFixed(1)}</div>
          <BmiScale value={d.bmi} goal={profile.goalWeightKg / (profile.heightCm / 100) ** 2} />
        </div>
      )}


      {/* Log list */}
      <section className="pt-5">
        <h2 className="t-title mb-3 px-1">Weigh-ins</h2>
        <div className="card divide-y divide-line overflow-hidden">
          {[...d.series].reverse().slice(0, allW ? 60 : 7).map((w) => {
            const idx = d.series.findIndex((x) => x.date === w.date);
            const prev = d.series[idx - 1];
            const delta = prev ? w.kg - prev.kg : 0;
            return (
              <div key={w.date} className="flex items-center gap-3 pl-4 pr-2 py-3">
                <div className="flex-1">
                  <div className="t-callout flex items-center gap-1.5">
                    {relDay(w.date)}
                    {weights.find((x) => x.date === w.date)?.note === 'health' && <Heart size={12} weight="fill" className="text-health" aria-label="From Apple Health" />}
                  </div>
                  <div className="t-foot text-ink3 num">Trend {fmtWeight(w.trend, u)}</div>
                </div>
                {prev && Math.abs(delta) >= 0.05 && <span className={cx('num t-foot !font-semibold', delta < 0 ? 'text-good' : 'text-warn')}>{delta < 0 ? '−' : '+'}{fmtWeight(Math.abs(delta), u)}</span>}
                <span className="num t-headline w-16 text-right">{fmtWeight(w.kg, u)}</span>
                <button
                  type="button"
                  aria-label="Delete weigh-in"
                  className="size-10 rounded-full grid place-items-center text-ink4 active:text-warn"
                  onClick={() => {
                    const copy = weights.find((x) => x.date === w.date);
                    actions.deleteWeight(w.date);
                    sfx.tick();
                    if (copy) toast({ text: 'Weigh-in deleted', tone: 'info', action: { label: 'Undo', run: () => actions.logWeight(copy.date, copy.kg) } });
                  }}
                >
                  <Trash size={17} />
                </button>
              </div>
            );
          })}
          {!d.series.length && <div className="p-6 text-center text-ink3 t-sub">No weigh-ins yet</div>}
          {d.series.length > 7 && (
            <button type="button" onClick={() => (sfx.tap(), setAllW((x) => !x))} className="w-full h-12 t-callout !font-semibold text-brand2">
              {allW ? 'Show less' : `Show all ${Math.min(60, d.series.length)}`}
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function Stat({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: 'good' | 'warn' }) {
  return (
    <div className="min-w-0">
      <div className={cx('num t-headline truncate', tone === 'good' && 'text-good', tone === 'warn' && 'text-warn')}>
        {value}
        {unit && <span className="t-foot text-ink3 ml-0.5">{unit}</span>}
      </div>
      <div className="t-foot text-ink3">{label}</div>
    </div>
  );
}

function Vitals() {
  const daily = useStore((s) => s.daily);
  const t = useDerived().t;
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const series = (k: 'sleep' | 'rhr' | 'activeKcal' | 'steps' | 'exerciseMin') => days.map((d) => daily[d]?.[k] ?? 0);
  const avg = (xs: number[]) => {
    const v = xs.filter((x) => x > 0);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
  };
  const bodyFat = [...days].reverse().map((d) => daily[d]?.bodyFat).find((x) => x);
  const metrics = [
    { k: 'sleep' as const, label: 'Sleep', unit: 'h avg', fmt: (v: number) => v.toFixed(1), color: 'var(--color-fat)', Icon: Moon },
    { k: 'rhr' as const, label: 'Resting HR', unit: 'bpm avg', fmt: (v: number) => Math.round(v).toString(), color: 'var(--color-health)', Icon: Heart },
    { k: 'activeKcal' as const, label: 'Active energy', unit: 'kcal/day', fmt: (v: number) => Math.round(v).toString(), color: 'var(--color-ember)', Icon: Fire },
    { k: 'exerciseMin' as const, label: 'Exercise', unit: 'min/day', fmt: (v: number) => Math.round(v).toString(), color: 'var(--color-health)', Icon: Heart },
    { k: 'steps' as const, label: 'Steps', unit: 'avg/day', fmt: (v: number) => (v >= 1000 ? `${(v / 1000).toFixed(1)}k` : Math.round(v).toString()), color: 'var(--color-fiber)', Icon: Footprints },
  ].map((m) => ({ ...m, data: series(m.k), avg: avg(series(m.k)) }));
  const shown = metrics.filter((m) => m.avg > 0);
  if (!shown.length && !bodyFat) return null;
  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between">
        <span className="t-headline">Recovery & activity</span>
        <span className="t-foot text-ink3">7 days</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-5 mt-4">
        {shown.map((m) => {
          const nz = m.data.filter((v) => v > 0);
          const max = Math.max(...m.data, 1);
          const lo = nz.length ? Math.min(...nz) * 0.7 : 0; // baseline so day-to-day changes are visible
          return (
            <div key={m.k}>
              <div className="flex items-center gap-1.5 text-ink3 t-foot">
                <m.Icon size={14} weight="fill" style={{ color: m.color }} />
                {m.label}
              </div>
              <div className="num t-title mt-1">
                {m.fmt(m.avg)} <span className="t-foot text-ink3">{m.unit}</span>
              </div>
              <div className="flex items-end gap-[3px] h-7 mt-2">
                {m.data.map((v, i) => (
                  <motion.span
                    key={i}
                    className="flex-1 rounded-[3px]"
                    style={{ background: v ? m.color : 'var(--color-card3)', opacity: v ? (i === 6 ? 1 : 0.55) : 1 }}
                    initial={{ height: 2 }}
                    animate={{ height: v ? Math.max(4, ((v - lo) / (max - lo || 1)) * 28) : 2 }}
                    transition={{ type: 'spring', stiffness: 160, damping: 18, delay: i * 0.03 }}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {bodyFat && (
        <div className="flex justify-between items-baseline border-t border-line mt-5 pt-4 t-callout">
          <span className="text-ink3">Body fat (latest)</span>
          <span className="num">{bodyFat}%</span>
        </div>
      )}
    </div>
  );
}

