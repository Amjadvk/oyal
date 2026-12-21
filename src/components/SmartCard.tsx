import { Sparkle, X } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { buildBrief, briefFingerprint, type BriefItem } from '../lib/brief';
import { aiContext, useDerived } from '../lib/derived';
import { sfx } from '../lib/sound';
import { sumItems } from '../lib/calc';
import { addDays } from '../lib/date';
import { actions, getState, useStore, type State } from '../lib/store';

const DAY = 24 * 60 * 60 * 1000;
const EVERY_MS = 30 * DAY;
const SHOW_MS = 3 * DAY;

/**
 * Re-renders every `ms` and whenever the app comes back to the foreground, so AI cards that were
 * rate-limited when the data changed still catch up later instead of waiting for the next change.
 */
export function useTick(ms = 5 * 60 * 1000) {
  const [n, setN] = useState(0);
  useEffect(() => {
    const bump = () => document.visibilityState === 'visible' && setN((x) => x + 1);
    const id = setInterval(bump, ms);
    document.addEventListener('visibilitychange', bump);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', bump);
    };
  }, [ms]);
  return n;
}

/** Monthly AI brief on Today. Renders nothing between briefs. */
export function SmartCard() {
  const s = useStore((x) => x);
  const d = useDerived();
  const items = useMemo(() => buildBrief(s, d), [s, d]);
  useAutoBrief(items);
  const b = s.brief;
  // Monthly brief: written once every 30 days, shown on Today for 3 days or until dismissed.
  if (!b?.monthly || b.hidden || Date.now() - b.at > SHOW_MS) return null;
  return (
    <motion.section initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} className="card p-5" aria-label="Monthly brief">
      <div className="flex items-center gap-2.5">
        <span className="size-8 rounded-full grid place-items-center shrink-0 bg-brand-soft text-brand">
          <Sparkle size={16} weight="fill" />
        </span>
        <span className="t-callout text-ink2 flex-1">Monthly brief</span>
        <button type="button" aria-label="Dismiss brief" onClick={() => (sfx.tap(), actions.setBrief({ ...b, hidden: true }))} className="size-8 -mr-1.5 rounded-full grid place-items-center text-ink3 active:bg-card2">
          <X size={16} weight="bold" />
        </button>
      </div>
      <div className="t-headline mt-3">{b.headline}</div>
      <p className="t-sub text-ink2 mt-1">{b.body}</p>
    </motion.section>
  );
}

/** The last 30 days in one line, since the regular AI context only covers a week. */
function monthSummary(s: State, t: string, targetKcal?: number) {
  const from = addDays(t, -30);
  const w = s.weights.filter((x) => x.date >= from && x.date <= t);
  const days = new Map<string, number>();
  for (const f of s.foods) if (f.date >= from && f.date < t) days.set(f.date, (days.get(f.date) ?? 0) + sumItems(f.items).kcal);
  const avg = days.size ? Math.round([...days.values()].reduce((a, b) => a + b, 0) / days.size) : 0;
  const sessions = s.workouts.filter((x) => x.date >= from && x.date <= t && !x.skipped).length;
  const steps = Object.entries(s.daily).filter(([k, v]) => k >= from && k < t && v.steps).map(([, v]) => v.steps!);
  return [
    'LAST 30 DAYS:',
    w.length > 1 ? `weight ${w[0].kg} kg (${w[0].date}) → ${w[w.length - 1].kg} kg (${w[w.length - 1].date}), ${w.length} weigh-ins` : `${w.length} weigh-ins`,
    days.size ? `food logged on ${days.size}/30 days, average ${avg} kcal on logged days${targetKcal ? ` vs target ${Math.round(targetKcal)}` : ''}` : 'no food logged',
    `${sessions} workouts`,
    steps.length ? `average ${Math.round(steps.reduce((a, b) => a + b, 0) / steps.length)} steps on ${steps.length} days` : '',
  ]
    .filter(Boolean)
    .join('; ');
}

/** Writes the monthly AI brief in the background, once every 30 days. */
function useAutoBrief(items: BriefItem[]) {
  const d = useDerived();
  const s = useStore((x) => x);
  const inFlight = useRef(false);
  const tick = useTick(60 * 60 * 1000);
  const enoughData = s.weights.length > 1 && s.foods.length > 0;

  useEffect(() => {
    if (!enoughData || inFlight.current || !navigator.onLine || document.visibilityState !== 'visible') return;
    const b = s.brief;
    if (b?.monthly && Date.now() - b.at < EVERY_MS) return;
    inFlight.current = true;
    let fired = false;
    const timer = setTimeout(async () => {
      fired = true;
      try {
        const signals = [monthSummary(getState(), d.t, d.targets?.kcal), ...items.map((i) => `${i.headline}${i.detail ? ` — ${i.detail}` : ''}`)].join(' | ');
        const r = await api<{ headline: string; body: string }>('/ai/brief', { body: { context: aiContext(getState(), d), signals } });
        actions.setBrief({ date: d.t, at: Date.now(), fp: briefFingerprint(getState(), d), count: 1, headline: r.headline, body: r.body, monthly: true });
      } catch {
        /* AI unavailable — try again on a later tick */
      } finally {
        inFlight.current = false;
      }
    }, 2500);
    return () => {
      clearTimeout(timer);
      if (!fired) inFlight.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enoughData, tick]);
}
