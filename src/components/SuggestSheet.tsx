import { ArrowClockwise, CaretDown, CheckCircle, ClockCounterClockwise, Plus, Sparkle } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import { sumItems } from '../lib/calc';
import { useDerived } from '../lib/derived';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import { ZERO_CAL_IDEAS, mealSlot, mealTarget, remainingToday, usualPicks, usualTitles, type Remaining } from '../lib/suggest';
import type { FoodEntry, FoodItem } from '../lib/types';
import { Bar, Button, Pill, Press, Sheet, cx, useToast } from './ui';

interface Idea {
  title: string;
  items: FoodItem[];
  tag: string;
  why: string;
  prep: string;
}

const INTENTS = [
  { id: '', label: 'Anything' },
  { id: 'quick, little or no cooking', label: 'Quick' },
  { id: 'as much protein as possible', label: 'Max protein' },
  { id: 'eating out / ordering food', label: 'Eating out' },
  { id: 'something sweet that still fits', label: 'Sweet' },
  { id: 'vegetarian', label: 'Veg' },
];

const TAG_LABEL: Record<string, string> = {
  usual: 'Your usual',
  quick: 'Quick',
  'high-protein': 'High protein',
  filling: 'Filling',
  treat: 'Treat',
  'eat-out': 'Eating out',
};

// Remember the last ideas per budget bucket so reopening the sheet doesn't spend AI quota.
const cache = new Map<string, Idea[]>();

export function SuggestSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const d = useDerived();
  const s = useStore((x) => x);
  const toast = useToast();
  const rem = remainingToday(d);
  const { slot, meal, lastMeal } = mealSlot();
  const [intent, setIntent] = useState('');
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const seen = useRef<string[]>([]);

  const bucket = rem ? `${d.t}|${Math.round(rem.kcal / 50)}|${Math.round(rem.protein / 10)}|${intent}` : '';
  const usual = useMemo(() => (rem ? usualPicks(s, rem, d.t) : []), [s, rem?.kcal, rem?.protein, d.t]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    setError('');
    setIdeas(cache.get(bucket) ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, bucket]);

  if (!rem) return <Sheet open={open} onClose={onClose}>{null}</Sheet>;
  const spent = rem.kcal < 100;
  const goal = mealTarget(rem, lastMeal, slot);

  const fetchIdeas = async (more = false) => {
    setLoading(true);
    setError('');
    try {
      const st = getState();
      const r = await api<{ options: Idea[] }>('/ai/suggest', {
        body: {
          remaining: rem,
          slot,
          lastMeal,
          target: goal,
          diet: st.profile?.diet ?? 'any',
          cuisine: st.profile?.cuisine ?? '',
          usual: usualTitles(st, d.t),
          eatenToday: st.foods.filter((f) => f.date === d.t).map((f) => `${f.title} (${Math.round(sumItems(f.items).kcal)} kcal)`),
          intent: INTENTS.find((i) => i.id === intent)?.id || undefined,
          avoid: more ? seen.current : undefined,
        },
      });
      seen.current = [...seen.current, ...r.options.map((o) => o.title)].slice(-12);
      cache.set(bucket, r.options);
      setIdeas(r.options);
      sfx.scanned();
    } catch (e) {
      sfx.error();
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const log = (title: string, items: FoodItem[], source: FoodEntry['source'], extra: Partial<FoodEntry> = {}) => {
    const entry: FoodEntry = { id: crypto.randomUUID(), date: d.t, time: Date.now(), meal, title, items, source, ...extra };
    actions.saveFood(entry);
    sfx.pop();
    toast({ text: `${title} · ${Math.round(sumItems(items).kcal)} kcal logged`, action: { label: 'Undo', run: () => actions.deleteFood(entry.id) } });
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} full>
      <div className="pb-10">
        <div className="flex items-center gap-3 mt-1">
          <div className="size-12 rounded-full bg-amber-soft grid place-items-center text-amber-ink">
            <Sparkle size={24} weight="fill" />
          </div>
          <div>
            <h2 className="t-title">What to eat</h2>
            <p className="text-[15px] text-ink3 mt-1">
              {slot[0].toUpperCase() + slot.slice(1)} ideas · aim for ~{goal.target} kcal
            </p>
          </div>
        </div>

        <RemainingStrip rem={rem} />

        {spent ? (
          <div className="mt-6">
            <div className="card p-5">
              <div className="flex items-center gap-2 text-good">
                <CheckCircle size={18} weight="fill" />
                <span className="text-[15px] font-semibold">You've hit today's target</span>
              </div>
              <p className="text-[15px] text-ink2 mt-1.5">Still hungry? These barely touch the budget:</p>
              <ul className="mt-3 space-y-2">
                {ZERO_CAL_IDEAS.map((z) => (
                  <li key={z.name} className="flex justify-between text-[15px]">
                    <span>{z.name}</span>
                    <span className="text-ink3">{z.note}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        ) : (
          <>
            {/* Intent */}
            <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar mt-5">
              {INTENTS.map((i) => (
                <button
                  key={i.label}
                  type="button"
                  onClick={() => {
                    sfx.toggle();
                    setIntent(i.id);
                  }}
                  className={cx('shrink-0 h-9 px-3.5 rounded-full border text-[15px] transition-colors', intent === i.id ? 'bg-ink text-on-ink border-ink' : 'border-transparent bg-card2 text-ink2')}
                >
                  {i.label}
                </button>
              ))}
            </div>

            {/* AI ideas */}
            <section className="mt-5">
              <div className="flex items-center justify-between mb-2.5">
                <span className="eyebrow !text-amber-ink flex items-center gap-1.5">
                  <Sparkle size={12} weight="fill" /> Fresh ideas
                </span>
                {ideas && !loading && (
                  <button type="button" onClick={() => fetchIdeas(true)} className="h-8 px-2 -mr-2 text-[13px] text-ink3 flex items-center gap-1.5">
                    <ArrowClockwise size={13} /> More ideas
                  </button>
                )}
              </div>
              {loading ? (
                <div className="space-y-2.5">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="h-[132px] rounded-[24px] shimmer" style={{ animationDelay: `${i * 0.12}s` }} />
                  ))}
                </div>
              ) : ideas ? (
                <div className="space-y-2.5">
                  <AnimatePresence initial>
                    {ideas.map((idea, i) => (
                      <IdeaCard key={idea.title + i} idea={idea} rem={rem} goal={goal} index={i} onLog={() => log(idea.title, idea.items, 'suggest', { tip: idea.why })} />
                    ))}
                  </AnimatePresence>
                </div>
              ) : (
                <Press silent scale={0.985} onClick={() => (sfx.tap(), fetchIdeas())} className="w-full rounded-[24px] border border-dashed border-amber/35 bg-amber/[0.05] p-5 text-left">
                  <div className="text-[15px] font-semibold">Suggest 3 {slot} ideas (~{goal.target} kcal)</div>
                  <div className="text-[15px] text-ink3 mt-1">Built around foods you already eat{s.profile?.cuisine ? ` and ${s.profile.cuisine} cooking` : ''}, protein first.</div>
                </Press>
              )}
              {error && (
                <div className="mt-3 rounded-2xl bg-warn/10 text-warn text-[15px] px-4 py-3 flex items-center justify-between gap-3">
                  <span>{error}</span>
                  <Button size="sm" variant="secondary" onClick={() => fetchIdeas()}>
                    Retry
                  </Button>
                </div>
              )}
            </section>

            {/* From history */}
            {usual.length > 0 && (
              <section className="mt-7">
                <div className="eyebrow mb-2.5 flex items-center gap-1.5">
                  <ClockCounterClockwise size={12} /> From your usual
                </div>
                <div className="space-y-2">
                  {usual.map((u) => (
                    <div key={u.entry.id} className="card p-2.5 pr-3 flex items-center gap-3">
                      <div className="size-14 rounded-[16px] overflow-hidden bg-card2 shrink-0 grid place-items-center">
                        {u.entry.thumb ? <img src={u.entry.thumb} alt="" className="w-full h-full object-cover" /> : <ClockCounterClockwise size={18} className="text-ink4" />}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-[15px] font-semibold truncate">{u.entry.title}</div>
                        <div className="text-[13px] text-ink3 num">
                          {Math.round(u.totals.kcal)} kcal · P {Math.round(u.totals.protein)} · {Math.round(u.fit * 100)}% of what's left
                        </div>
                      </div>
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.9 }}
                        onClick={() => log(u.entry.title, u.entry.items, 'repeat', { thumb: u.entry.thumb })}
                        className="size-10 rounded-full bg-brand text-white grid place-items-center shrink-0"
                        aria-label={`Log ${u.entry.title}`}
                      >
                        <Plus size={16} weight="bold" />
                      </motion.button>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

function RemainingStrip({ rem }: { rem: Remaining }) {
  const chips = [
    { v: rem.kcal, u: 'kcal', c: 'text-ink' },
    { v: rem.protein, u: 'g protein', c: 'text-protein' },
    { v: rem.carbs, u: 'g carbs', c: 'text-carbs' },
    { v: rem.fat, u: 'g fat', c: 'text-fat' },
  ];
  return (
    <div className="mt-5 rounded-[22px] bg-card2 p-4">
      <div className="eyebrow">Left today</div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2">
        {chips.map((c) => (
          <span key={c.u} className="text-[15px] text-ink3">
            <span className={cx('num text-[17px]', c.c)}>{Math.round(c.v).toLocaleString()}</span> {c.u}
          </span>
        ))}
      </div>
    </div>
  );
}

function IdeaCard({ idea, rem, goal, index, onLog }: { idea: Idea; rem: Remaining; goal: { low: number; high: number }; index: number; onLog: () => void }) {
  const [open, setOpen] = useState(false);
  const t = sumItems(idea.items);
  const kcalFill = t.kcal / Math.max(1, rem.kcal);
  const proteinFill = t.protein / Math.max(1, rem.protein);
  const fitsWell = kcalFill <= 1.02 && t.kcal >= goal.low * 0.9 && t.kcal <= goal.high * 1.05;
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.07, type: 'spring', stiffness: 260, damping: 26 }} className="card overflow-hidden">
      <div className="p-4">
        <div className="flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[16px] font-medium">{idea.title}</span>
              {TAG_LABEL[idea.tag] && <Pill tone={idea.tag === 'usual' ? 'ember' : 'muted'}>{TAG_LABEL[idea.tag]}</Pill>}
            </div>
            {idea.why && <p className="text-[15px] text-ink2 mt-1 leading-snug">{idea.why}</p>}
          </div>
          <div className="text-right shrink-0">
            <div className="num text-[20px] leading-none">{Math.round(t.kcal)}</div>
            <div className="text-[12px] text-ink3 mt-0.5">kcal</div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 mt-3.5">
          <div>
            <div className="flex justify-between text-[12px] text-ink3 mb-1">
              <span>of kcal left</span>
              <span className={cx('num', kcalFill > 1.02 ? 'text-warn' : 'text-ink2')}>{Math.round(kcalFill * 100)}%</span>
            </div>
            <Bar value={kcalFill} color="var(--color-ember)" height={5} />
          </div>
          <div>
            <div className="flex justify-between text-[12px] text-ink3 mb-1">
              <span>of protein left</span>
              <span className="num text-ink2">{Math.round(proteinFill * 100)}%</span>
            </div>
            <Bar value={proteinFill} color="var(--color-protein)" height={5} />
          </div>
        </div>

        <div className="flex gap-2.5 mt-3 text-[12px] num whitespace-nowrap">
          <span className="text-protein shrink-0">P {Math.round(t.protein)}</span>
          <span className="text-carbs shrink-0">C {Math.round(t.carbs)}</span>
          <span className="text-fat shrink-0">F {Math.round(t.fat)}</span>
          <span className="text-good shrink-0">Fb {Math.round(t.fiber)}</span>
        </div>
        {idea.prep && <div className="text-[13px] text-ink3 mt-1">{idea.prep}</div>}

        <div className="flex items-center gap-2 mt-3.5">
          <button type="button" onClick={() => (sfx.tap(), setOpen(!open))} className="h-9 px-3 rounded-full bg-card2 text-[13px] text-ink2 flex items-center gap-1.5">
            {idea.items.length} items
            <motion.span animate={{ rotate: open ? 180 : 0 }}>
              <CaretDown size={12} />
            </motion.span>
          </button>
          {fitsWell && <span className="text-[12px] text-good">Fits perfectly</span>}
          <motion.button type="button" whileTap={{ scale: 0.95 }} onClick={onLog} className="ml-auto h-9 px-4 rounded-full bg-brand text-white text-[15px] font-medium ember-glow">
            Log this
          </motion.button>
        </div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0 }} animate={{ height: 'auto' }} exit={{ height: 0 }} className="overflow-hidden">
            <div className="border-t border-line divide-y divide-line">
              {idea.items.map((it, i) => (
                <div key={i} className="px-4 py-2.5 flex justify-between gap-3 text-[15px]">
                  <span className="min-w-0">
                    {it.name} <span className="text-ink3">· {it.portion}</span>
                  </span>
                  <span className="num text-ink2 shrink-0">{it.kcal} kcal</span>
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
