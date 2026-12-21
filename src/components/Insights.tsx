import { CheckCircle, Lightning, Sparkle, Warning } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { briefFingerprint } from '../lib/brief';
import { aiContext, localInsights, useDerived } from '../lib/derived';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import type { Insight } from '../lib/types';
import { useTick } from './SmartCard';
import { cx, useToast } from './ui';

const TONE_STYLE = {
  win: { I: CheckCircle, c: 'text-good', bg: 'bg-mint-soft' },
  nudge: { I: Lightning, c: 'text-amber-ink', bg: 'bg-amber-soft' },
  warn: { I: Warning, c: 'text-warn', bg: 'bg-warn/10' },
};

const INSIGHT_GAP_MS = 30 * 60 * 1000;
const MAX_AI_INSIGHTS_PER_DAY = 10;

/** Swipeable insight cards. Rule-based ones are free; "Ask AI" layers model-written ones on top. */
export function Insights() {
  const s = useStore((x) => x);
  const d = useDerived();
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const local = useMemo(() => localInsights(s, d), [s, d]);
  const ai = s.insights?.at === d.t ? s.insights.items : [];
  const all: (Insight & { ai?: boolean })[] = [...ai.map((x) => ({ ...x, ai: true })), ...local];
  const fp = briefFingerprint(s, d);
  const tick = useTick();
  const inFlight = useRef(false);

  const refresh = async (quiet = false) => {
    if (inFlight.current) return;
    inFlight.current = true;
    if (!quiet) setLoading(true);
    try {
      const r = await api<{ insights: Insight[] }>('/ai/insight', { body: { context: aiContext(getState(), d) } });
      actions.setInsights(r.insights, fp);
      if (!quiet) sfx.scanned();
    } catch (e) {
      if (!quiet) {
        sfx.error();
        toast({ text: (e as Error).message, tone: 'err' });
      }
    } finally {
      inFlight.current = false;
      if (!quiet) setLoading(false);
    }
  };

  // Once you've used AI insights, keep them in step with new meals, workouts and Health data.
  useEffect(() => {
    const cur = s.insights;
    if (!cur || cur.fp === fp || !navigator.onLine || document.visibilityState !== 'visible') return;
    if (cur.at === d.t && (Date.now() - (cur.ts ?? 0) < INSIGHT_GAP_MS || (cur.count ?? 1) >= MAX_AI_INSIGHTS_PER_DAY)) return;
    const id = setTimeout(() => void refresh(true), 2500);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fp, tick, d.t]);

  if (!all.length) return null;

  return (
    <section>
      <div className="flex items-center justify-between mb-3 px-1">
        <h2 className="t-title">Insights</h2>
        <button type="button" onClick={() => refresh()} disabled={loading} className="h-9 px-3.5 -mr-1 rounded-full bg-card t-foot !font-semibold text-brand2 flex items-center gap-1.5 disabled:opacity-60">
          {loading ? (
            <motion.span animate={{ rotate: 360 }} transition={{ repeat: Infinity, duration: 1, ease: 'linear' }}>
              <Sparkle size={15} weight="fill" />
            </motion.span>
          ) : (
            <Sparkle size={15} weight="fill" />
          )}
          {ai.length ? 'Refresh' : 'Ask AI'}
        </button>
      </div>
      <div className="-mx-5 px-5 scroll-px-5 flex gap-3 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1">
        <AnimatePresence initial={false}>
          {all.map((x, i) => {
            const t = TONE_STYLE[x.tone] ?? TONE_STYLE.nudge;
            return (
              <motion.div key={x.title + i} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.04 }} className="card snap-start shrink-0 w-[82%] p-5">
                <div className="flex items-center gap-2.5">
                  <span className={cx('size-8 rounded-full grid place-items-center shrink-0', t.bg, t.c)}>
                    <t.I size={16} weight="fill" />
                  </span>
                  {x.ai && <span className="t-cap text-brand2 bg-brand-soft rounded-full px-2 h-6 grid place-items-center">AI</span>}
                </div>
                <div className="t-headline mt-3">{x.title}</div>
                <p className="t-sub text-ink2 mt-1 line-clamp-3">{x.body}</p>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </section>
  );
}
