import { Bed, Fire, ForkKnife, Heart, Info, Lightning, Scales, CaretRight } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useMemo } from 'react';
import { fmtWeight, wUnit } from '../lib/calc';
import { useDerived } from '../lib/derived';
import { fmtDay } from '../lib/date';
import { BONUS_CAP, BONUS_SHARE, accuracyText, weekEnergy, type DayEnergy } from '../lib/energy';
import { sfx } from '../lib/sound';
import { actions, useStore } from '../lib/store';
import { Count, Press, Sheet, cx } from './ui';

/** Eaten vs burned — today in detail, the last 7 days, and how well logs match the scale. */
export function EnergySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const d = useDerived();
  const s = useStore((x) => x);
  const profile = s.profile!;
  const e = d.energy;
  const week = useMemo(() => weekEnergy(s, d.t, d.trendKg), [s, d.t, d.trendKg]);
  if (!e) return <Sheet open={open} onClose={onClose}>{null}</Sheet>;
  const u = profile.units;
  const health = s.health.connected;

  return (
    <Sheet open={open} onClose={onClose} full>
      <div className="pb-10">
        <div className="flex items-center gap-3 mt-1">
          <div className="size-12 rounded-full bg-rose-soft grid place-items-center text-health">
            <Fire size={24} weight="fill" />
          </div>
          <div>
            <h2 className="t-title">Energy balance</h2>
            <p className="text-[15px] text-ink3 mt-1">What you ate vs what you burned</p>
          </div>
        </div>

        {/* Today */}
        <div className="card p-5 mt-5">
          <div className="flex items-end justify-between">
            <div>
              <div className="eyebrow">Today so far</div>
              <div className={cx('text-[40px] leading-[44px] font-bold tracking-[-0.03em] mt-1.5 num', e.deficit >= 0 ? 'text-good' : 'text-warn')}>
                <Count value={Math.abs(e.deficit)} />
                <span className="text-[15px] text-ink3 font-medium ml-1.5">{e.deficit >= 0 ? 'kcal deficit' : 'kcal surplus'}</span>
              </div>
            </div>
            <div className="text-right text-[13px] text-ink3 num">≈ {fmtWeight(Math.max(0, e.deficit) / 7700, u, 2)} {wUnit(u)} fat</div>
          </div>
          <BalanceBars eaten={e.eaten} resting={e.resting} active={e.active} digestion={e.digestion} />
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 mt-5 text-[15px]">
            <Row icon={<ForkKnife size={14} weight="fill" />} color="text-ember2" label="Eaten" value={e.eaten} />
            <Row icon={<Bed size={14} weight="fill" />} color="text-fat" label={s.daily[d.t]?.restingKcal ? 'Resting (Health)' : 'Resting (est.)'} value={e.resting} />
            <Row icon={<Heart size={14} weight="fill" />} color="text-health" label={e.activeFromHealth ? 'Active (Health)' : 'Active (est.)'} value={e.active} />
            <Row icon={<Lightning size={14} weight="fill" />} color="text-amber-ink" label="Digestion" value={e.digestion} />
          </div>
          {!e.activeFromHealth && (
            <p className="text-[13px] text-ink3 mt-4 flex gap-1.5">
              <Info size={14} className="shrink-0 mt-px" />
              {health ? 'Estimated until Oyal Sync runs today.' : 'Estimated. Connect Apple Health for real numbers.'}
            </p>
          )}
        </div>

        {/* Activity bonus */}
        <div className="card p-5 mt-3">
          <div className="flex items-start gap-3">
            <div className="flex-1">
              <div className="text-[15px] font-semibold">Activity bonus</div>
              <p className="text-[15px] text-ink3 mt-1 leading-relaxed">
                Your target already covers your usual ~{d.bonus.baseline} active kcal. On days you move more, eat back {Math.round(BONUS_SHARE * 100)}% of the extra (max {BONUS_CAP}) — the rest stays as bonus fat loss.
              </p>
            </div>
            <Press
              silent
              onClick={() => {
                sfx.toggle();
                actions.saveProfile({ ...profile, activityBonus: !profile.activityBonus });
              }}
              className={cx('w-11 h-6 rounded-full p-0.5 transition-colors shrink-0 mt-1', profile.activityBonus ? 'bg-brand' : 'bg-card3')}
              aria-label="Toggle activity bonus"
              role="switch"
              aria-checked={!!profile.activityBonus}
            >
              <motion.span className="block size-5 rounded-full bg-white shadow-[0_1px_3px_rgb(29_27_41/0.25)]" animate={{ x: profile.activityBonus ? 20 : 0 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }} />
            </Press>
          </div>
          <div className="mt-4 rounded-2xl bg-card2 px-4 py-3 text-[15px] flex items-center justify-between">
            <span className="text-ink2">{d.bonus.extra ? `${d.bonus.extra} kcal above your usual today` : 'No extra activity yet today'}</span>
            <span className={cx('num', d.bonus.bonus ? 'text-good' : 'text-ink3')}>{profile.activityBonus ? `+${d.bonus.bonus} kcal` : 'off'}</span>
          </div>
        </div>

        {/* Week */}
        <div className="card p-5 mt-3">
          <div className="flex items-baseline justify-between">
            <span className="text-[15px] font-semibold">Last 7 days</span>
            <span className="text-[13px] text-ink3 num">{week.complete.length ? `${week.totalDeficit.toLocaleString()} kcal deficit` : 'log a few full days'}</span>
          </div>
          <WeekChart days={week.days} />
          <div className="flex gap-4 text-[12px] text-ink3 mt-2">
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-ember" /> Eaten
            </span>
            <span className="flex items-center gap-1.5">
              <span className="size-2 rounded-sm bg-ink/25" /> Burned
            </span>
          </div>
        </div>

        {/* Accuracy */}
        {week.complete.length >= 4 && (
          <div className="card p-5 mt-3">
            <div className="flex items-center gap-2">
              <Scales size={17} weight="duotone" className="text-amber-ink" />
              <span className="text-[15px] font-semibold">Logs vs scale</span>
            </div>
            <div className="grid grid-cols-2 gap-3 mt-4">
              <div className="rounded-2xl bg-card2 p-3.5">
                <div className="text-[12px] text-ink3">Your logs predict</div>
                <div className="num text-[20px] mt-0.5">−{fmtWeight(Math.max(0, week.predictedKg), u, 2)}</div>
              </div>
              <div className="rounded-2xl bg-card2 p-3.5">
                <div className="text-[12px] text-ink3">Scale trend shows</div>
                <div className="num text-[20px] mt-0.5">{week.actualKg === null ? '—' : `${week.actualKg >= 0 ? '−' : '+'}${fmtWeight(Math.abs(week.actualKg), u, 2)}`}</div>
              </div>
            </div>
            <p className="text-[15px] text-ink2 mt-3 leading-relaxed">{accuracyText(week.gapPerDay)}</p>
          </div>
        )}
      </div>
    </Sheet>
  );
}


function Row({ icon, color, label, value }: { icon: React.ReactNode; color: string; label: string; value: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className={color}>{icon}</span>
      <span className="text-ink3 flex-1">{label}</span>
      <span className="num">{value.toLocaleString()}</span>
    </div>
  );
}

/** Two horizontal bars on one scale: eaten vs burned (split into its parts). */
export function BalanceBars({ eaten, resting, active, digestion, compact }: { eaten: number; resting: number; active: number; digestion: number; compact?: boolean }) {
  const burned = resting + active + digestion;
  const max = Math.max(eaten, burned, 1);
  const h = compact ? 'h-2' : 'h-3';
  const seg = (v: number, cls: string, delay: number) => (
    <motion.div className={cx('h-full', cls)} initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} transition={{ type: 'spring', stiffness: 90, damping: 20, delay }} />
  );
  return (
    <div className={cx('space-y-1.5', compact ? 'mt-3' : 'mt-5')}>
      <div className={cx('w-full rounded-full bg-ink/[0.06] overflow-hidden flex', h)}>{seg(eaten, 'bg-ember rounded-full', 0)}</div>
      <div className={cx('w-full rounded-full bg-ink/[0.06] overflow-hidden flex gap-px', h)}>
        {seg(resting, 'bg-fat/80', 0.05)}
        {seg(active, 'bg-health', 0.1)}
        {seg(digestion, 'bg-amber/80', 0.15)}
      </div>
    </div>
  );
}

function WeekChart({ days }: { days: DayEnergy[] }) {
  const max = Math.max(1, ...days.flatMap((x) => [x.eaten, x.burned]));
  return (
    <div className="grid grid-cols-7 gap-2 mt-4 h-36 items-end">
      {days.map((x, i) => (
        <div key={x.date} className="flex flex-col items-center gap-1 h-full justify-end">
          <span className={cx('num text-[12px]', !x.logged ? 'text-ink4' : x.deficit >= 0 ? 'text-good' : 'text-warn')}>
            {x.logged ? `${x.deficit >= 0 ? '−' : '+'}${Math.abs(Math.round(x.deficit / 10) * 10)}` : '—'}
          </span>
          <div className="flex items-end gap-[3px] w-full justify-center flex-1">
            <motion.div className={cx('w-2.5 rounded-t-[4px]', x.logged ? 'bg-ember' : 'bg-ember/25')} initial={{ height: 0 }} animate={{ height: `${(x.eaten / max) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 18, delay: i * 0.04 }} />
            <motion.div className={cx('w-2.5 rounded-t-[4px]', x.activeFromHealth ? 'bg-ink/35' : 'bg-ink/15')} initial={{ height: 0 }} animate={{ height: `${(x.burned / max) * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 18, delay: i * 0.04 + 0.03 }} />
          </div>
          <span className={cx('text-[12px]', x.partial ? 'text-ink' : 'text-ink3')}>{fmtDay(x.date, { weekday: 'narrow' })}</span>
        </div>
      ))}
    </div>
  );
}

/** Compact "burned / deficit" row used on Fuel; opens the full energy sheet. */
export function EnergyStrip({ onOpen }: { onOpen: () => void }) {
  const d = useDerived();
  const e = d.energy;
  if (!e) return null;
  return (
    <Press silent scale={0.985} onClick={() => (sfx.tap(), onOpen())} className="w-full text-left mt-4 pt-4 border-t border-line flex items-center gap-4">
      <div className="flex-1">
        <div className="num t-headline">{e.burned.toLocaleString()}</div>
        <div className="t-foot text-ink3">Burned</div>
      </div>
      <div className="flex-1">
        <div className={cx('num t-headline', e.deficit >= 0 ? 'text-good' : 'text-warn')}>{Math.abs(e.deficit).toLocaleString()}</div>
        <div className="t-foot text-ink3">{e.deficit >= 0 ? 'Deficit' : 'Surplus'}</div>
      </div>
      {d.bonus.bonus > 0 && (
        <div className="flex-1">
          <div className="num t-headline text-good">+{d.bonus.bonus}</div>
          <div className="t-foot text-ink3">Earned</div>
        </div>
      )}
      <CaretRight size={16} weight="bold" className="text-ink4" />
    </Press>
  );
}
