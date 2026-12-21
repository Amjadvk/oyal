import { CaretLeft, CaretRight, Camera, Fire, ForkKnife, ImageSquare, NotePencil, Plus, Sparkle, TextAa, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useApp } from '../app-context';
import { FoodSheet } from '../components/FoodEditor';
import { QuickAdd } from '../components/QuickAdd';
import { EnergyStrip } from '../components/EnergySheet';
import { Oyo } from '../components/Oyo';
import { Bar, Count, Press, Ring, cx, useToast } from '../components/ui';
import { dayTotals, mealForNow, sumItems } from '../lib/calc';
import { mealSlot } from '../lib/suggest';
import { processPending, removePending, retryPending, usePendingScans } from '../lib/pendingScans';
import { useDerived } from '../lib/derived';
import { addDays, relDay } from '../lib/date';
import { sfx } from '../lib/sound';
import { actions, useStore } from '../lib/store';
import type { FoodEntry, Meal } from '../lib/types';

const MEAL_LABEL: Record<Meal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };
const MEAL_TINT: Record<Meal, string> = { breakfast: 'var(--color-amber-soft)', lunch: 'var(--color-mint-soft)', dinner: 'var(--color-brand-soft)', snack: 'var(--color-rose-soft)' };

export function Fuel() {
  const d = useDerived();
  const foods = useStore((s) => s.foods);
  const { openScan, openEnergy } = useApp();
  const toast = useToast();
  const [date, setDate] = useState(d.t);
  const [edit, setEdit] = useState<FoodEntry | null>(null);
  const [quick, setQuick] = useState(false);
  const [dir, setDir] = useState(0);
  const t = d.targets!;
  const dayFoods = foods.filter((f) => f.date === date);
  const tot = dayTotals(foods, date);
  const left = Math.round(t.kcal - tot.kcal);

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: FoodEntry[] = [];
    for (let i = foods.length - 1; i >= 0 && out.length < 8; i--) {
      const f = foods[i];
      const key = f.title.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(f);
    }
    return out;
  }, [foods]);

  const shift = (n: number) => {
    const next = addDays(date, n);
    if (next > d.t) return;
    sfx.tick();
    setDir(n);
    setDate(next);
  };

  const repeat = (f: FoodEntry) => {
    const copy: FoodEntry = { ...f, id: crypto.randomUUID(), date, time: Date.now(), meal: date === d.t ? mealForNow() : f.meal, source: 'repeat' };
    actions.saveFood(copy);
    sfx.pop();
    toast({ text: `${f.title} added again`, action: { label: 'Undo', run: () => actions.deleteFood(copy.id) } });
  };

  return (
    <div className="px-5 pt-safe pb-36">
      <header className="pt-3 pb-4 flex items-end justify-between gap-3">
        <div>
          <div className="t-foot text-ink3 num">{t.kcal.toLocaleString()} kcal a day</div>
          <h1 className="t-large">Fuel</h1>
        </div>
        <div className="flex items-center h-11 rounded-full bg-card px-1 mb-0.5">
          <Press onClick={() => shift(-1)} className="size-9 rounded-full grid place-items-center text-ink2" aria-label="Previous day">
            <CaretLeft size={16} weight="bold" />
          </Press>
          <div className="w-[84px] text-center t-callout !font-semibold">{relDay(date)}</div>
          <Press onClick={() => shift(1)} disabled={date >= d.t} className="size-9 rounded-full grid place-items-center text-ink2 disabled:opacity-30" aria-label="Next day">
            <CaretRight size={16} weight="bold" />
          </Press>
        </div>
      </header>

      <AnimatePresence mode="popLayout" initial={false} custom={dir}>
        <motion.div
          key={date}
          custom={dir}
          initial={{ opacity: 0, x: dir * 40 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -40 }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
        >
          {/* Summary */}
          <div className="card p-5">
            <div className="flex items-center gap-4">
              <div className="flex-1 min-w-0">
                <div className="t-metric !text-[48px] !leading-[52px]">
                  <Count value={Math.abs(left)} />
                </div>
                <div className={cx('t-sub mt-0.5', left < 0 ? 'text-warn' : 'text-ink3')}>{left < 0 ? 'Calories over' : 'Calories left'}</div>
                <div className="t-foot text-ink3 num mt-2">
                  {Math.round(tot.kcal).toLocaleString()} eaten · {Math.round(tot.sugar)} g sugar
                </div>
              </div>
              <Ring value={tot.kcal / t.kcal} size={96} stroke={10} color="var(--color-ember)">
                <Fire size={26} weight="fill" className="text-ember" />
              </Ring>
            </div>
            <div className="grid grid-cols-4 gap-3 mt-5 pt-4 border-t border-line">
              {[
                { l: 'Protein', v: tot.protein, t: t.protein, c: 'var(--color-protein)' },
                { l: 'Carbs', v: tot.carbs, t: t.carbs, c: 'var(--color-carbs)' },
                { l: 'Fat', v: tot.fat, t: t.fat, c: 'var(--color-fat)' },
                { l: 'Fiber', v: tot.fiber, t: t.fiber, c: 'var(--color-fiber)' },
              ].map((m) => (
                <div key={m.l} className="min-w-0">
                  <div className="num t-headline truncate">
                    {Math.round(m.v)}
                    <span className="t-foot text-ink3">/{m.t}</span>
                  </div>
                  <div className="t-foot text-ink3 mb-2">{m.l}</div>
                  <Bar value={m.v / m.t} color={m.c} height={5} />
                </div>
              ))}
            </div>
            {date === d.t && <EnergyStrip onOpen={openEnergy} />}
          </div>

          {/* Log actions */}
          <div className="grid grid-cols-4 gap-2 mt-3">
            {[
              { l: 'Camera', I: Camera, run: () => openScan('camera', date), hl: true },
              { l: 'Gallery', I: ImageSquare, run: () => openScan('library', date) },
              { l: 'Describe', I: TextAa, run: () => openScan('text', date) },
              { l: 'Quick add', I: NotePencil, run: () => setQuick(true) },
            ].map((a) => (
              <Press key={a.l} onClick={a.run} className={cx('h-[76px] rounded-[22px] flex flex-col items-center justify-center gap-1.5', a.hl ? 'bg-ink text-on-ink' : 'bg-card text-ink')}>
                <a.I size={22} weight={a.hl ? 'fill' : 'regular'} />
                <span className="t-foot">{a.l}</span>
              </Press>
            ))}
          </div>

          {date === d.t && <NextMealCard left={left} proteinLeft={Math.round(t.protein - tot.protein)} />}

          {date === d.t && <PendingScans />}

          {/* Meals */}
          <div className="mt-7 space-y-6">
            {dayFoods.length === 0 ? (
              <EmptyMeals onScan={() => openScan('camera', date)} today={date === d.t} />
            ) : (
              (['breakfast', 'lunch', 'dinner', 'snack'] as Meal[]).map((m) => {
                const list = dayFoods.filter((f) => f.meal === m);
                if (!list.length) return null;
                const k = Math.round(sumItems(list.flatMap((f) => f.items)).kcal);
                return (
                  <section key={m}>
                    <div className="flex items-baseline justify-between mb-2.5 px-1">
                      <h3 className="t-title">{MEAL_LABEL[m]}</h3>
                      <span className="num t-sub text-ink3">{k} kcal</span>
                    </div>
                    <div className="card divide-y divide-line overflow-hidden">
                      {list.map((f, i) => (
                        <FoodRow key={f.id} f={f} i={i} onClick={() => (sfx.tap(), setEdit(f))} />
                      ))}
                    </div>
                  </section>
                );
              })
            )}
          </div>

          {/* Recent */}
          {recent.length > 0 && (
            <section className="mt-8">
              <h3 className="t-title mb-3 px-1">Eat again</h3>
              <div className="-mx-5 px-5 scroll-px-5 flex gap-3 overflow-x-auto no-scrollbar pb-2">
                {recent.map((f) => {
                  const k = Math.round(sumItems(f.items).kcal);
                  return (
                    <Press key={f.id} silent onClick={() => repeat(f)} scale={0.95} className="shrink-0 w-[140px] card p-2.5 text-left">
                      <div className="relative aspect-[4/3] rounded-[16px] overflow-hidden grid place-items-center" style={{ background: MEAL_TINT[f.meal] }}>
                        {f.thumb ? <img src={f.thumb} alt="" className="w-full h-full object-cover" /> : <ForkKnife size={24} weight="fill" className="text-ink3/50" />}
                      </div>
                      <div className="t-foot !text-[14px] !font-semibold mt-2 truncate px-0.5">{f.title}</div>
                      <div className="flex items-center justify-between px-0.5">
                        <span className="t-foot text-ink3 num">{k} kcal</span>
                        <span className="size-7 rounded-full bg-card2 text-ink grid place-items-center">
                          <Plus size={14} weight="bold" />
                        </span>
                      </div>
                    </Press>
                  );
                })}
              </div>
            </section>
          )}
        </motion.div>
      </AnimatePresence>

      <FoodSheet open={!!edit} onClose={() => setEdit(null)} mode="edit" existing={edit} />
      <QuickAdd open={quick} onClose={() => setQuick(false)} date={date} />
    </div>
  );
}

function FoodRow({ f, i, onClick }: { f: FoodEntry; i: number; onClick: () => void }) {
  const t = sumItems(f.items);
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }}>
      <Press silent scale={0.99} onClick={onClick} className="w-full p-3 pr-4 flex items-center gap-3.5 text-left active:bg-card2">
        <div className="size-14 rounded-[14px] overflow-hidden shrink-0 grid place-items-center" style={{ background: MEAL_TINT[f.meal] }}>
          {f.thumb ? <img src={f.thumb} alt="" className="w-full h-full object-cover" /> : f.source === 'manual' ? <NotePencil size={22} weight="fill" className="text-ink3/70" /> : <TextAa size={22} weight="bold" className="text-ink3/70" />}
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <span className="t-callout !font-semibold truncate">{f.title}</span>
            {f.needsReview && <span className="shrink-0 h-6 px-2 rounded-full bg-amber-soft text-amber-ink t-cap grid place-items-center">Review</span>}
          </div>
          <div className="t-foot text-ink3 num mt-0.5">
            P {Math.round(t.protein)} · C {Math.round(t.carbs)} · F {Math.round(t.fat)}
          </div>
        </div>
        <div className="num t-headline shrink-0">
          {Math.round(t.kcal)}
          <span className="t-foot text-ink3 ml-0.5">kcal</span>
        </div>
      </Press>
    </motion.div>
  );
}

function EmptyMeals({ onScan, today }: { onScan: () => void; today: boolean }) {
  return (
    <div className="card p-6 flex flex-col items-center text-center">
      <Oyo pose="salad" size={112} />
      <div className="t-title mt-3">{today ? 'No meals yet' : 'Nothing logged'}</div>
      <div className="t-sub text-ink3 mt-1">Snap a photo and the macros fill in.</div>
      <Press onClick={onScan} className="mt-5 h-12 px-6 rounded-full bg-ink text-on-ink t-callout !font-semibold flex items-center gap-2">
        <Camera size={18} weight="fill" /> Scan a meal
      </Press>
    </div>
  );
}

function NextMealCard({ left, proteinLeft }: { left: number; proteinLeft: number }) {
  const { openSuggest } = useApp();
  const { slot } = mealSlot();
  const done = left < 100;
  return (
    <Press silent scale={0.985} onClick={() => (sfx.tap(), openSuggest())} className="mt-3 w-full card p-4 flex items-center gap-3.5 text-left">
      <span className="size-11 rounded-full bg-amber-soft text-amber-ink grid place-items-center shrink-0">
        <Sparkle size={20} weight="fill" />
      </span>
      <div className="flex-1 min-w-0">
        <div className="t-headline">{done ? 'Still hungry?' : `Ideas for ${slot}`}</div>
        <div className="t-sub text-ink3 num truncate">{done ? 'Near-zero calorie options' : `${left.toLocaleString()} kcal${proteinLeft > 10 ? ` · ${proteinLeft} g protein left` : ' left'}`}</div>
      </div>
      <CaretRight size={16} weight="bold" className="text-ink4" />
    </Press>
  );
}

/** Photos taken offline, waiting to be analysed. */
function PendingScans() {
  const pending = usePendingScans();
  const toast = useToast();
  if (!pending.length) return null;
  return (
    <section className="mt-7">
      <div className="flex items-center justify-between mb-2.5 px-1">
        <h3 className="t-title">Waiting to analyse</h3>
        <span className="t-foot text-ink3">{navigator.onLine ? 'analysing…' : 'offline'}</span>
      </div>
      <div className="space-y-2">
        {pending.map((p) => (
          <div key={p.id} className="card p-3 pr-3 flex items-center gap-3">
            <div className="relative size-14 rounded-[14px] overflow-hidden shrink-0">
              <img src={p.thumb} alt="" className="w-full h-full object-cover" />
              {p.status === 'analysing' && <div className="absolute inset-0 bg-surface/40 shimmer" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="t-callout !font-semibold capitalize">{p.meal} photo</div>
              <div className={cx('t-foot !font-normal', p.status === 'failed' ? 'text-warn' : 'text-ink3')}>
                {p.status === 'failed' ? p.error ?? "Couldn't analyse" : p.status === 'analysing' ? 'Analysing now…' : `Taken ${new Date(p.capturedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · will log when online`}
              </div>
            </div>
            {p.status === 'failed' ? (
              <button
                type="button"
                className="h-9 px-3 rounded-full bg-card2 t-foot"
                onClick={async () => {
                  sfx.tap();
                  await retryPending(p.id);
                  void processPending();
                }}
              >
                Retry
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Discard photo"
              className="size-9 rounded-full grid place-items-center text-ink3"
              onClick={async () => {
                if (!confirm('Discard this photo? It will not be logged.')) return;
                await removePending(p.id);
                sfx.tick();
                toast({ text: 'Photo discarded', tone: 'info' });
              }}
            >
              <X size={16} weight="bold" />
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

export { FoodSheet };
