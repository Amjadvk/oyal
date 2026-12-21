import { ArrowsClockwise, ArrowsLeftRight, Barbell, Bicycle, CaretRight, CheckCircle, Heart, PersonSimpleRun, PersonSimpleWalk, Plant, SkipForward, Trash } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { useApp } from '../app-context';
import { SwapSheet } from '../components/Workout';
import { Button, Press, Segmented, Sheet, cx, useToast } from '../components/ui';
import { FlexCard } from '../components/FlexCard';
import { Oyo } from '../components/Oyo';
import { useDerived } from '../lib/derived';
import { addDays, fmtDay, relDay } from '../lib/date';
import { EX_BY_ID, gearLabel } from '../lib/exercises';
import { exName } from '../lib/flex';
import { sessionMinutes, setsDone, suggest, upcoming, volume } from '../lib/plan';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import { train } from '../lib/train';
import type { SessionPlan, Workout } from '../lib/types';

export function Train() {
  const d = useDerived();
  const plan = useStore((s) => s.plan)!;
  const tr = useStore((s) => s.train);
  const workouts = useStore((s) => s.workouts);
  const { openWorkout, openWorkoutLog } = useApp();
  const flex = useStore((s) => s.profile?.trainingMode === 'flex');
  const toast = useToast();
  const day = d.day!;
  const focusKey = tr.active?.sessionKey ?? (day.kind === 'workout' ? day.sessionKey : day.kind === 'rest' || day.kind === 'done' ? day.next : null);
  const [viewKey, setViewKey] = useState<string | null>(null);
  const shownKey = viewKey ?? focusKey;
  const session = shownKey ? plan.sessions[shownKey] : null;
  // Today's slot reflects what actually happens today; the cycle continues from tomorrow.
  const week =
    day.kind === 'done' || (day.kind === 'rest' && day.chosen)
      ? [{ date: d.t, key: day.kind === 'done' ? day.workout.sessionKey : 'REST' }, ...upcoming(plan, tr.cursor, 6).map((x) => ({ ...x, date: addDays(x.date, 1) }))]
      : upcoming(plan, tr.cursor);
  const history = useMemo(() => [...workouts].reverse().slice(0, 30), [workouts]);
  const [detail, setDetail] = useState<Workout | null>(null);

  const isToday = shownKey === focusKey;
  const headline = tr.active ? 'In progress' : day.kind === 'workout' ? (day.rolledOver ? `Waiting ${day.rolledOver} day${day.rolledOver > 1 ? 's' : ''}` : 'Up today') : day.kind === 'rest' ? 'Next session' : 'Tomorrow';

  return (
    <div className="px-5 pt-safe pb-36">
      <header className="pt-3 pb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="t-foot text-ink3 truncate">{flex ? 'Freestyle' : plan.name}</div>
          <h1 className="t-large">Train</h1>
        </div>
        <Segmented
          size="sm"
          className="w-[176px] shrink-0 mb-0.5 !bg-card"
          value={flex ? 'flex' : 'plan'}
          onChange={(v) => actions.saveProfile({ ...getState().profile!, trainingMode: v })}
          options={[
            { value: 'flex', label: 'Free' },
            { value: 'plan', label: 'Plan' },
          ]}
        />
      </header>

      {flex ? (
        <>
          <FlexCard onLog={() => openWorkoutLog()} />
        </>
      ) : (
        <>
      {/* Week rail */}
      <div className="-mx-5 px-5 flex gap-2 overflow-x-auto no-scrollbar pb-1">
        {week.map((x, i) => {
          const s = x.key !== 'REST' ? plan.sessions[x.key] : null;
          const sel = shownKey === x.key && x.key !== 'REST';
          return (
            <Press
              key={x.date}
              silent
              scale={0.95}
              onClick={() => {
                if (!s) return;
                sfx.tap();
                setViewKey(x.key === focusKey ? null : x.key);
              }}
              className={cx('shrink-0 w-[96px] rounded-[20px] p-3 text-left transition-colors', sel ? 'bg-ink text-on-ink' : 'bg-card', !s && 'opacity-70')}
            >
              <div className={cx('t-foot', sel ? 'opacity-70' : 'text-ink3')}>{i === 0 ? 'Today' : fmtDay(x.date, { weekday: 'short' })}</div>
              <div className="mt-4">
                {i === 0 && day.kind === 'done' ? <CheckCircle size={20} weight="fill" className="text-good" /> : s ? <Barbell size={20} weight="fill" className={sel ? '' : 'text-ink3'} /> : <Plant size={20} weight="fill" className="text-good" />}
              </div>
              <div className="t-foot !text-[14px] !font-semibold mt-1 truncate">{s ? s.title : 'Rest'}</div>
            </Press>
          );
        })}
      </div>

      {session && (
        <motion.section key={session.key} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="mt-5">
          <div className="card p-5">
            <div className="flex items-center gap-2">
              <span className={cx('t-callout', isToday ? 'text-ember2' : 'text-ink3')}>{isToday ? headline : 'Preview'}</span>
              <span className="h-7 px-2.5 rounded-full bg-card2 t-cap text-ink2 grid place-items-center num">{sessionMinutes(session)} min</span>
            </div>
            <h2 className="t-title mt-2">{session.title}</h2>
            {isToday && (
              <div className="flex gap-2 mt-5">
                <Button
                  className="flex-1"
                  onClick={() => {
                    train.start(session.key);
                    openWorkout();
                  }}
                >
                  {tr.active ? 'Resume workout' : 'Start workout'}
                </Button>
                {!tr.active && day.kind === 'workout' && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      if (!confirm(`Skip ${session.title} and move to the next session?`)) return;
                      train.skip(session.key);
                      toast({ text: `${session.title} skipped`, tone: 'info' });
                    }}
                    icon={<SkipForward size={16} />}
                  >
                    Skip
                  </Button>
                )}
              </div>
            )}
          </div>
          <SessionList session={session} />
        </motion.section>
      )}

        </>
      )}

      <HealthActivity />

      <section className="mt-8">
        <h2 className="t-title mb-3 px-1">History</h2>
        {history.length === 0 ? (
          <div className="card p-6 flex flex-col items-center text-center">
            <Oyo pose="lift" size={96} />
            <div className="t-headline mt-2">No workouts yet</div>
          </div>
        ) : (
          <div className="card divide-y divide-line overflow-hidden">
            {history.map((w) => (
              <button key={w.id} type="button" onClick={() => (sfx.tap(), w.kind === 'free' ? openWorkoutLog(w) : setDetail(w))} className="w-full flex items-center gap-3 px-4 py-3.5 text-left active:bg-card2">
                <div className={cx('size-11 rounded-full grid place-items-center shrink-0', w.skipped ? 'bg-card2 text-ink3' : w.cardio && !w.exercises.length ? 'bg-mint-soft text-good' : 'bg-ember-soft text-ember2')}>
                  {w.skipped ? <SkipForward size={17} /> : w.cardio && !w.exercises.length ? <PersonSimpleRun size={18} weight="fill" /> : <Barbell size={18} weight="fill" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="t-callout !font-semibold truncate">{w.title}</div>
                  <div className="t-foot text-ink3">{relDay(w.date)}</div>
                </div>
                <div className="text-right">
                  {w.cardio && !w.exercises.length ? (
                    <>
                      <div className="num t-callout !font-semibold">{w.cardio.minutes} min</div>
                      <div className="num t-foot text-ink3">{w.cardio.km ? `${w.cardio.km} km` : 'Cardio'}</div>
                    </>
                  ) : (
                    <>
                      <div className="num t-callout !font-semibold">{setsDone(w)} sets</div>
                      <div className="num t-foot text-ink3">{(volume(w) / 1000).toFixed(1)} t</div>
                    </>
                  )}
                </div>
                <CaretRight size={16} className="text-ink4" />
              </button>
            ))}
          </div>
        )}
      </section>

      <Sheet open={!!detail} onClose={() => setDetail(null)} title={detail?.title}>
        {detail && (
          <div className="pb-4">
            <div className="text-ink3 t-sub -mt-2 mb-4">
              {fmtDay(detail.date, { weekday: 'long', day: 'numeric', month: 'long' })}
              {detail.finishedAt ? ` · ${Math.round((detail.finishedAt - detail.startedAt) / 60000)} min` : ''}
            </div>
            <div className="space-y-2">
              {detail.exercises.map((e) => {
                const done = e.sets.filter((s) => s.done);
                if (!done.length) return null;
                return (
                  <div key={e.slotKey} className="rounded-[20px] bg-card p-4">
                    <div className="t-headline">{exName(e)}</div>
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {done.map((s, i) => (
                        <span key={i} className="h-8 px-3 rounded-full bg-card2 num t-foot flex items-center">
                          {s.w ? `${s.w} × ${s.r}` : `${s.r} reps`}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
            <Button
              variant="danger"
              size="sm"
              className="mt-5"
              icon={<Trash size={15} />}
              onClick={() => {
                if (!confirm('Delete this workout from history?')) return;
                actions.deleteWorkout(detail.id);
                setDetail(null);
              }}
            >
              Delete workout
            </Button>
          </div>
        )}
      </Sheet>
    </div>
  );
}

function SessionList({ session }: { session: SessionPlan }) {
  const tr = useStore((s) => s.train);
  const workouts = useStore((s) => s.workouts);
  const [swapSlot, setSwapSlot] = useState<string | null>(null);
  const slot = session.slots.find((s) => s.key === swapSlot);
  return (
    <div className="mt-3 card divide-y divide-line overflow-hidden">
      {session.slots.map((slot, i) => {
        const exId = tr.overrides[slot.key] ?? slot.exId;
        const ex = EX_BY_ID[exId];
        const sug = suggest(workouts, slot, exId);
        return (
          <motion.div key={slot.key} initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.035 }} className="px-4 py-3.5 flex items-center gap-3.5">
            <div className="size-9 rounded-full bg-card2 grid place-items-center num t-foot !font-bold text-ink2 shrink-0">{i + 1}</div>
            <div className="flex-1 min-w-0">
              <div className="t-callout !font-semibold truncate">
                {ex?.name}
                {tr.overrides[slot.key] && <span className="ml-1.5 t-cap text-ember2">Swapped</span>}
              </div>
              <div className="t-foot text-ink3 num">
                {slot.sets} × {slot.reps[0]}–{slot.reps[1]}
                {sug.weight ? ` · ${sug.weight} kg` : ''} · {gearLabel(ex?.gear ?? [])}
              </div>
            </div>
            <Press onClick={() => setSwapSlot(slot.key)} className="size-10 rounded-full bg-card2 grid place-items-center text-ink2 shrink-0" aria-label="Alternatives">
              <ArrowsLeftRight size={18} />
            </Press>
          </motion.div>
        );
      })}
      <div className="px-4 py-3.5 flex items-center gap-3.5">
        <div className="size-9 rounded-full bg-mint-soft text-good grid place-items-center shrink-0">
          <ArrowsClockwise size={17} />
        </div>
        <div className="min-w-0">
          <div className="t-callout !font-semibold">
            {session.cardio.name} · {session.cardio.minutes} min
          </div>
        </div>
      </div>
      {slot && <SwapSheet open={!!swapSlot} onClose={() => setSwapSlot(null)} slot={slot} current={tr.overrides[slot.key] ?? slot.exId} />}
    </div>
  );
}

const activityIcon = (type: string) =>
  /walk|hik/i.test(type) ? PersonSimpleWalk : /run/i.test(type) ? PersonSimpleRun : /cycl|bike/i.test(type) ? Bicycle : /strength|weight|functional|core|hiit|cross/i.test(type) ? Barbell : Heart;

/** Exercise minutes and workouts recorded in Apple Health over the last 7 days. */
function HealthActivity() {
  const daily = useStore((s) => s.daily);
  const t = useDerived().t;
  const days = Array.from({ length: 7 }, (_, i) => addDays(t, i - 6));
  const minutes = days.map((d) => daily[d]?.exerciseMin ?? 0);
  const workouts = days.flatMap((d) => (daily[d]?.activities ?? []).map((a) => ({ ...a, date: d }))).reverse();
  if (!minutes.some(Boolean) && !workouts.length) return null;
  const max = Math.max(30, ...minutes);
  const total = minutes.reduce((a, b) => a + b, 0);
  return (
    <section className="mt-8">
      <h2 className="t-title mb-3 px-1">Activity</h2>
      <div className="card p-5">
        <div className="flex items-baseline justify-between">
          <span className="t-headline">Exercise minutes</span>
          <span className="num t-foot text-ink3">{total} min · 7 days</span>
        </div>
        <div className="grid grid-cols-7 gap-1.5 mt-4 items-end h-20">
          {minutes.map((m, i) => (
            <div key={days[i]} className="flex flex-col items-center justify-end h-full gap-1">
              {m > 0 && <span className="num text-[12px] text-ink3">{m}</span>}
              <motion.div
                className={cx('w-full rounded-md', m >= 30 ? 'bg-health' : m > 0 ? 'bg-health/45' : 'bg-card3')}
                initial={{ height: 2 }}
                animate={{ height: m ? Math.max(4, (m / max) * 52) : 3 }}
                transition={{ type: 'spring', stiffness: 160, damping: 18, delay: i * 0.03 }}
              />
              <span className={cx('text-[12px]', i === 6 ? 'text-ink' : 'text-ink3')}>{fmtDay(days[i], { weekday: 'narrow' })}</span>
            </div>
          ))}
        </div>
        {workouts.length > 0 && (
          <div className="mt-5 divide-y divide-line border-t border-line">
            {workouts.slice(0, 8).map((w) => {
              const Icon = activityIcon(w.type);
              return (
                <div key={w.date + w.start} className="flex items-center gap-3 py-3">
                  <div className="size-9 rounded-full bg-rose-soft text-health grid place-items-center shrink-0">
                    <Icon size={17} weight="fill" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="t-callout !font-semibold truncate">{w.type}</div>
                    <div className="t-foot text-ink3">{relDay(w.date)}</div>
                  </div>
                  <div className="text-right num t-callout">
                    <div>{w.minutes} min</div>
                    <div className="text-ink3 t-foot">
                      {w.kcal ? `${w.kcal} kcal` : ''}
                      {w.km ? ` · ${w.km} km` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
