import { ArrowsLeftRight, CaretDown, Check, CheckCircle, Info, Lightning, Minus, Pause, Play, Plus, Timer, Trophy, X, YoutubeLogo } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { alternatives, EX_BY_ID, gearLabel, PATTERN_LABEL } from '../lib/exercises';
import { fmtClock, fmtDuration } from '../lib/date';
import { findPRs, setsDone, setsTotal, suggest, volume } from '../lib/plan';
import { sfx } from '../lib/sound';
import { getState, useStore } from '../lib/store';
import { train } from '../lib/train';
import type { ExerciseLog, SlotPlan, Workout } from '../lib/types';
import { Bar, Burst, Button, Pill, Press, Ring, Sheet, Stepper, cx, spring, useCountdown, useToast } from './ui';

export function WorkoutSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const active = useStore((s) => s.train.active);
  const plan = useStore((s) => s.plan);
  const [restEnd, setRestEnd] = useState<number | null>(null);
  const [restTotal, setRestTotal] = useState(90);
  const [finishing, setFinishing] = useState(false);
  const [result, setResult] = useState<{ w: Workout; prs: { exId: string; e1rm: number }[] } | null>(null);
  const [focusIdx, setFocusIdx] = useState(0);

  useEffect(() => {
    if (!open) {
      setResult(null);
      setFinishing(false);
    }
  }, [open]);

  // Focus the first exercise with work left.
  useEffect(() => {
    if (!active) return;
    const idx = active.exercises.findIndex((e) => e.sets.some((s) => !s.done));
    if (idx >= 0) setFocusIdx(idx);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active?.id]);

  if (result) {
    return (
      <Sheet open={open} onClose={onClose} full>
        <Celebrate result={result} onClose={onClose} />
      </Sheet>
    );
  }

  if (!active || !plan) return <Sheet open={open} onClose={onClose}>{null}</Sheet>;
  const session = plan.sessions[active.sessionKey];
  const done = setsDone(active);
  const total = setsTotal(active);

  const update = (w: Workout) => train.update(w);

  const onSetDone = (exIdx: number, setIdx: number, slot: SlotPlan) => {
    const ex = active.exercises[exIdx];
    const nowDone = !ex.sets[setIdx].done;
    const next: Workout = {
      ...active,
      exercises: active.exercises.map((e, i) => (i === exIdx ? { ...e, sets: e.sets.map((s, j) => (j === setIdx ? { ...s, done: nowDone } : s)) } : e)),
    };
    update(next);
    if (!nowDone) {
      sfx.tick();
      return;
    }
    const exDone = next.exercises[exIdx].sets.every((s) => s.done);
    if (exDone) {
      sfx.exercise();
      const nextIdx = next.exercises.findIndex((e, i) => i > exIdx && e.sets.some((s) => !s.done));
      if (nextIdx >= 0) setTimeout(() => setFocusIdx(nextIdx), 450);
    } else sfx.set();
    // Auto rest timer
    const allDone = next.exercises.every((e) => e.sets.every((s) => s.done));
    if (!allDone) {
      setRestTotal(slot.restSec);
      setRestEnd(Date.now() + slot.restSec * 1000);
    } else setRestEnd(null);
  };

  const finish = (energy?: 1 | 2 | 3) => {
    // Nothing ticked? Treat it as "did it as planned" — logging should never be a chore.
    const extra: Partial<Workout> = { energy };
    if (setsDone(active) === 0) {
      extra.exercises = active.exercises.map((e) => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) }));
      extra.cardioDone = true;
    }
    const w = train.finish(extra);
    if (!w) return;
    setRestEnd(null);
    const prs = findPRs(w, getState().workouts);
    sfx.success();
    setResult({ w, prs });
  };

  return (
    <Sheet open={open} onClose={onClose} full>
      <div className="pb-40">
        <div className="sticky top-0 z-10 -mx-5 px-5 pt-1 pb-3 bg-card/95 backdrop-blur-xl">
          <div className="flex items-start justify-between">
            <div>
              <div className="eyebrow">{session?.focus}</div>
              <h2 className="t-title">{active.title}</h2>
            </div>
            <Elapsed start={active.startedAt} />
          </div>
          <div className="flex items-center gap-3 mt-3">
            <Bar value={done / total} color="var(--color-ember)" height={6} className="flex-1" />
            <span className="num text-[13px] text-ink3">
              {done}/{total} sets
            </span>
          </div>
        </div>

        <div className="space-y-2.5 mt-2">
          {active.exercises.map((ex, i) => {
            const slot = session.slots.find((s) => s.key === ex.slotKey)!;
            return (
              <ExerciseCard
                key={ex.slotKey}
                ex={ex}
                slot={slot}
                index={i}
                open={focusIdx === i}
                onToggle={() => {
                  sfx.tap();
                  setFocusIdx(focusIdx === i ? -1 : i);
                }}
                onSet={(j) => onSetDone(i, j, slot)}
                onChange={(e) => update({ ...active, exercises: active.exercises.map((x, k) => (k === i ? e : x)) })}
              />
            );
          })}

          <Press
            silent
            scale={0.98}
            onClick={() => {
              sfx[active.cardioDone ? 'tick' : 'set']();
              update({ ...active, cardioDone: !active.cardioDone });
            }}
            className={cx('card w-full p-4 flex items-center gap-4 text-left', active.cardioDone && 'bg-mint-soft')}
          >
            <div className={cx('size-11 rounded-2xl grid place-items-center', active.cardioDone ? 'bg-good text-white' : 'bg-card2 text-good')}>{active.cardioDone ? <Check size={20} weight="bold" /> : <Timer size={22} weight="duotone" />}</div>
            <div className="flex-1">
              <div className="text-[15px] font-semibold">
                {session.cardio.name} · {session.cardio.minutes} min
              </div>
              <div className="text-[13px] text-ink3">{session.cardio.note}</div>
            </div>
          </Press>

          <div className="pt-4">
            <Button size="lg" className="w-full" onClick={() => (sfx.tap(), setFinishing(true))} icon={<CheckCircle size={20} weight="fill" />}>
              Finish workout
            </Button>
            <button
              type="button"
              className="w-full h-11 mt-2 text-[15px] text-ink3"
              onClick={() => {
                if (confirm('Discard this workout? Nothing will be saved.')) {
                  train.discard();
                  onClose();
                }
              }}
            >
              Discard workout
            </button>
          </div>
        </div>
      </div>

      <RestTimer endAt={restEnd} total={restTotal} onEnd={() => setRestEnd(null)} onAdd={(s) => setRestEnd((e) => (e ? e + s * 1000 : e))} />

      <Sheet open={finishing} onClose={() => setFinishing(false)} title="How did it feel?">
        <p className="text-ink3 text-[15px] -mt-1">
          {done === 0 ? "Nothing ticked — we'll log the whole session as planned." : done < total ? `${total - done} sets left unticked — they won't be logged.` : 'Every set done. Strong work.'}
        </p>
        <div className="grid grid-cols-3 gap-2.5 mt-5 mb-3">
          {(
            [
              [1, 'Drained', 'Low energy'],
              [2, 'Solid', 'Normal day'],
              [3, 'Strong', 'Felt great'],
            ] as const
          ).map(([v, l, h]) => (
            <Press key={v} onClick={() => finish(v)} className="card h-28 flex flex-col items-center justify-center gap-1.5">
              <div className="flex gap-0.5">
                {[1, 2, 3].map((n) => (
                  <Lightning key={n} size={16} weight="fill" className={n <= v ? 'text-ember' : 'text-ink4'} />
                ))}
              </div>
              <span className="text-[15px] font-semibold">{l}</span>
              <span className="text-[12px] text-ink3">{h}</span>
            </Press>
          ))}
        </div>
      </Sheet>
    </Sheet>
  );
}

function Elapsed({ start }: { start: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return (
    <div className="h-9 px-3 rounded-full bg-card2 flex items-center gap-1.5 num text-[15px] text-ink2">
      <span className="size-1.5 rounded-full bg-ember animate-pulse" />
      {fmtClock(now - start)}
    </div>
  );
}

/* ───────── Exercise card ───────── */

function ExerciseCard({
  ex,
  slot,
  index,
  open,
  onToggle,
  onSet,
  onChange,
}: {
  ex: ExerciseLog;
  slot: SlotPlan;
  index: number;
  open: boolean;
  onToggle: () => void;
  onSet: (j: number) => void;
  onChange: (e: ExerciseLog) => void;
}) {
  const info = EX_BY_ID[ex.exId];
  const workouts = useStore((s) => s.workouts);
  const sug = useMemo(() => suggest(workouts, slot, ex.exId), [workouts, slot, ex.exId]);
  const doneCount = ex.sets.filter((s) => s.done).length;
  const complete = doneCount === ex.sets.length;
  const [edit, setEdit] = useState<number | null>(null);
  const [swap, setSwap] = useState(false);
  const [cue, setCue] = useState(false);
  const [bursts, setBursts] = useState<Record<number, number>>({});

  return (
    <motion.div layout transition={spring} className={cx('card overflow-hidden', complete && 'bg-mint-soft')}>
      <button type="button" onClick={onToggle} className="w-full flex items-center gap-3.5 p-4 text-left">
        <div className={cx('size-10 rounded-[14px] grid place-items-center num text-[15px] shrink-0 transition-colors', complete ? 'bg-good text-white' : open ? 'bg-brand text-white' : 'bg-card2 text-ink2')}>
          {complete ? <Check size={18} weight="bold" /> : index + 1}
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[15px] font-semibold leading-tight truncate">{info?.name}</div>
          <div className="text-[13px] text-ink3 mt-0.5 num">
            {ex.sets.length} × {slot.reps[0]}–{slot.reps[1]} · {doneCount}/{ex.sets.length} done
          </div>
        </div>
        <motion.span animate={{ rotate: open ? 180 : 0 }} className="text-ink3">
          <CaretDown size={18} />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ type: 'spring', stiffness: 300, damping: 32 }}>
            <div className="px-4 pb-4">
              <div className="flex flex-wrap gap-1.5 -mt-1">
                <Pill>{PATTERN_LABEL[info?.pattern ?? ''] ?? 'Exercise'}</Pill>
                <Pill>{gearLabel(info?.gear ?? [])}</Pill>
                {info?.muscles.slice(0, 2).map((m) => (
                  <Pill key={m} tone="ember">
                    {m}
                  </Pill>
                ))}
              </div>

              <div className="mt-3 rounded-2xl bg-card2 px-3.5 py-3 text-[15px]">
                <div className="flex items-start gap-2">
                  <Lightning size={15} weight="fill" className="text-amber-ink mt-0.5 shrink-0" />
                  <div>
                    <span className="text-ink">{sug.reason}</span>
                    {sug.last && (
                      <div className="text-ink3 num mt-0.5">
                        Last: {sug.last.map((s) => (s.w ? `${s.w}×${s.r}` : `${s.r}`)).join(', ')}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="mt-3 space-y-2">
                {ex.sets.map((s, j) => (
                  <motion.div
                    key={j}
                    layout
                    className={cx('flex items-center gap-2 rounded-2xl p-1.5 pl-3 transition-colors', s.done ? 'bg-ember-soft' : 'bg-card2/60')}
                  >
                    <span className={cx('num text-[13px] w-5', s.done ? 'text-ember2' : 'text-ink3')}>{j + 1}</span>
                    <button type="button" onClick={() => (sfx.tap(), setEdit(j))} className="flex-1 h-12 rounded-xl bg-surface flex items-center justify-center gap-1.5">
                      <span className="num text-[17px]">{s.w || (info?.bodyweight ? 'BW' : '0')}</span>
                      {(s.w > 0 || !info?.bodyweight) && <span className="text-[12px] text-ink3">kg</span>}
                    </button>
                    <span className="text-ink4">×</span>
                    <button type="button" onClick={() => (sfx.tap(), setEdit(j))} className="flex-1 h-12 rounded-xl bg-surface flex items-center justify-center gap-1.5">
                      <span className="num text-[17px]">{s.r}</span>
                      <span className="text-[12px] text-ink3">reps</span>
                    </button>
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.85 }}
                      onClick={() => {
                        if (!s.done) setBursts((b) => ({ ...b, [j]: Date.now() }));
                        onSet(j);
                      }}
                      className={cx('relative size-12 rounded-xl grid place-items-center transition-colors shrink-0', s.done ? 'bg-brand text-white' : 'bg-card3 text-ink3 border border-line2')}
                      aria-label={s.done ? `Undo set ${j + 1}` : `Complete set ${j + 1}`}
                    >
                      <Burst trigger={bursts[j] ?? 0} />
                      <AnimatePresence mode="wait" initial={false}>
                        <motion.span key={String(s.done)} initial={{ scale: 0.3, rotate: -30, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} exit={{ scale: 0.3, opacity: 0 }} transition={spring}>
                          <Check size={22} weight="bold" />
                        </motion.span>
                      </AnimatePresence>
                    </motion.button>
                  </motion.div>
                ))}
              </div>

              <div className="flex items-center gap-1 mt-3 -mx-1">
                <ChipBtn
                  onClick={() => {
                    sfx.tick();
                    const last = ex.sets[ex.sets.length - 1] ?? { w: sug.weight, r: sug.reps };
                    onChange({ ...ex, sets: [...ex.sets, { w: last.w, r: last.r, done: false }] });
                  }}
                >
                  <Plus size={14} /> Set
                </ChipBtn>
                {ex.sets.length > 1 && (
                  <ChipBtn
                    onClick={() => {
                      sfx.tick();
                      onChange({ ...ex, sets: ex.sets.slice(0, -1) });
                    }}
                  >
                    <Minus size={14} /> Set
                  </ChipBtn>
                )}
                <ChipBtn onClick={() => (sfx.tap(), setSwap(true))}>
                  <ArrowsLeftRight size={14} /> Swap
                </ChipBtn>
                <ChipBtn onClick={() => (sfx.tap(), setCue((c) => !c))}>
                  <Info size={14} /> Form
                </ChipBtn>
              </div>
              <AnimatePresence>
                {cue && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="mt-2 rounded-2xl border border-line p-3.5 text-[15px] text-ink2 leading-relaxed">
                      {info?.cue}
                      <a
                        className="mt-2.5 flex items-center gap-1.5 text-[15px] text-ember2"
                        href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${info?.name} proper form`)}`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <YoutubeLogo size={16} weight="fill" /> Watch form videos
                      </a>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <SetEditor
        open={edit !== null}
        onClose={() => setEdit(null)}
        set={edit !== null ? ex.sets[edit] : null}
        bodyweight={!!info?.bodyweight}
        lower={!!info?.lower}
        onSave={(w, r, all) => {
          if (edit === null) return;
          onChange({ ...ex, sets: ex.sets.map((s, j) => (j === edit || (all && j > edit && !s.done) ? { ...s, w, r } : s)) });
          setEdit(null);
        }}
      />
      <SwapSheet open={swap} onClose={() => setSwap(false)} slot={slot} current={ex.exId} />
    </motion.div>
  );
}

function ChipBtn({ children, onClick }: { children: React.ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="h-9 px-3 rounded-full text-[13px] text-ink2 flex items-center gap-1.5 active:bg-card2">
      {children}
    </button>
  );
}

/* ───────── Set editor ───────── */

function SetEditor({
  open,
  onClose,
  set,
  onSave,
  bodyweight,
  lower,
}: {
  open: boolean;
  onClose: () => void;
  set: { w: number; r: number } | null;
  onSave: (w: number, r: number, all: boolean) => void;
  bodyweight: boolean;
  lower: boolean;
}) {
  const [w, setW] = useState(0);
  const [r, setR] = useState(0);
  const [all, setAll] = useState(true);
  useEffect(() => {
    if (set) {
      setW(set.w);
      setR(set.r);
    }
  }, [set]);
  return (
    <Sheet open={open} onClose={onClose} title="Edit set">
      <div className="space-y-6 pt-2">
        <div>
          <div className="eyebrow mb-3">Weight (kg){bodyweight ? ' · 0 = bodyweight' : ''}</div>
          <Stepper value={w} onChange={setW} step={lower ? 2.5 : 1.25} max={500} decimals={w % 1 ? 2 : 0} suffix="kg" big />
          <div className="flex gap-1.5 mt-3 justify-center">
            {[-5, -2.5, +2.5, +5].map((d) => (
              <button key={d} type="button" className="h-9 px-3 rounded-full bg-card2 text-[15px] num" onClick={() => (sfx.tick(), setW((x) => Math.max(0, x + d)))}>
                {d > 0 ? '+' : ''}
                {d}
              </button>
            ))}
          </div>
        </div>
        <div>
          <div className="eyebrow mb-3">Reps</div>
          <Stepper value={r} onChange={setR} step={1} min={0} max={100} big />
        </div>
        <button type="button" onClick={() => (sfx.toggle(), setAll(!all))} className="flex items-center gap-3 text-[15px] text-ink2">
          <span className={cx('size-6 rounded-lg grid place-items-center border', all ? 'bg-ember border-ember text-bg' : 'border-ink4')}>{all && <Check size={14} weight="bold" />}</span>
          Apply to the remaining sets
        </button>
        <Button size="lg" className="w-full mb-2" onClick={() => (sfx.pop(), onSave(w, r, all))}>
          Save
        </Button>
      </div>
    </Sheet>
  );
}

/* ───────── Swap ───────── */

export function SwapSheet({ open, onClose, slot, current }: { open: boolean; onClose: () => void; slot: SlotPlan; current: string }) {
  const profile = useStore((s) => s.profile)!;
  const overrides = useStore((s) => s.train.overrides);
  const [always, setAlways] = useState(false);
  const toast = useToast();
  const alts = useMemo(() => alternatives(current, profile.equipment, profile.limitations), [current, profile]);
  const LIM: Record<string, string> = { knees: 'knees', lowerBack: 'lower back', shoulders: 'shoulders', wrists: 'wrists' };
  return (
    <Sheet open={open} onClose={onClose} title={`Swap ${PATTERN_LABEL[slot.pattern]?.toLowerCase() ?? 'exercise'}`}>
      <div className="space-y-2">
        {alts.map(({ ex, fits, flagged }) => (
          <Press
            key={ex.id}
            onClick={() => {
              train.swap(slot.key, ex.id, always);
              sfx.pop();
              toast({ text: `Swapped to ${ex.name}` });
              onClose();
            }}
            scale={0.98}
            className={cx('w-full card p-3.5 flex items-center gap-3 text-left', !fits && 'opacity-50')}
          >
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-semibold">{ex.name}</div>
              <div className="text-[13px] text-ink3 mt-0.5">
                {gearLabel(ex.gear)} · {ex.muscles.slice(0, 2).join(', ')}
              </div>
              {flagged && <div className="text-[13px] text-warn mt-1">Careful with your {(ex.avoid ?? []).filter((l) => profile.limitations.includes(l)).map((l) => LIM[l]).join(', ')}</div>}
              {!fits && <div className="text-[13px] text-ink3 mt-1">Needs equipment you said you don't have</div>}
            </div>
            <ArrowsLeftRight size={18} className="text-ink3" />
          </Press>
        ))}
      </div>
      <button type="button" onClick={() => (sfx.toggle(), setAlways(!always))} className="flex items-center gap-3 text-[15px] text-ink2 mt-5">
        <span className={cx('size-6 rounded-lg grid place-items-center border', always ? 'bg-ember border-ember text-bg' : 'border-ink4')}>{always && <Check size={14} weight="bold" />}</span>
        Always use the swap in this plan
      </button>
      {overrides[slot.key] && (
        <button
          type="button"
          className="text-[15px] text-ember2 mt-4 h-9"
          onClick={() => {
            train.resetSwap(slot.key);
            toast({ text: 'Back to the plan default for next time', tone: 'info' });
            onClose();
          }}
        >
          Reset to original ({EX_BY_ID[slot.exId]?.name})
        </button>
      )}
      <div className="h-4" />
    </Sheet>
  );
}

/* ───────── Rest timer ───────── */

function RestTimer({ endAt, total, onEnd, onAdd }: { endAt: number | null; total: number; onEnd: () => void; onAdd: (s: number) => void }) {
  const left = useCountdown(endAt);
  const fired = useRef<number | null>(null);
  const [paused, setPaused] = useState<number | null>(null);
  useEffect(() => {
    if (endAt && left <= 0 && fired.current !== endAt) {
      fired.current = endAt;
      sfx.timerEnd();
      onEnd();
    }
  }, [left, endAt, onEnd]);
  useEffect(() => setPaused(null), [endAt]);
  const shown = paused ?? left;
  return (
    <AnimatePresence>
      {endAt && (
        <motion.div
          initial={{ y: 120, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: 120, opacity: 0 }}
          transition={spring}
          className="fixed left-0 right-0 bottom-0 z-[55] flex justify-center px-4 pb-safe pointer-events-none"
        >
          <div className="glass pointer-events-auto rounded-[28px] p-2.5 pr-3 flex items-center gap-3 shadow-[var(--shadow-float)] w-full max-w-[420px]">
            <Ring value={shown / (total * 1000)} size={52} stroke={5} color="var(--color-amber)">
              <Timer size={18} className="text-amber-ink" weight="fill" />
            </Ring>
            <div className="flex-1">
              <div className="eyebrow">Rest</div>
              <div className="num text-[26px] leading-none mt-0.5">{fmtClock(shown)}</div>
            </div>
            <button type="button" className="h-10 px-3 rounded-full bg-card2 text-[15px] num" onClick={() => (sfx.tick(), onAdd(30))}>
              +30s
            </button>
            <button
              type="button"
              className="size-10 rounded-full bg-card2 grid place-items-center"
              onClick={() => {
                sfx.tick();
                if (paused !== null) {
                  onAdd(Math.round((paused - left) / 1000));
                  setPaused(null);
                } else setPaused(left);
              }}
              aria-label={paused !== null ? 'Resume' : 'Pause'}
            >
              {paused !== null ? <Play size={16} weight="fill" /> : <Pause size={16} weight="fill" />}
            </button>
            <button type="button" className="size-10 rounded-full bg-ink text-on-ink grid place-items-center" onClick={() => (sfx.tap(), onEnd())} aria-label="Skip rest">
              <X size={16} weight="bold" />
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ───────── Celebration ───────── */

function Celebrate({ result, onClose }: { result: { w: Workout; prs: { exId: string; e1rm: number }[] }; onClose: () => void }) {
  const { w, prs } = result;
  const dur = (w.finishedAt ?? Date.now()) - w.startedAt;
  return (
    <div className="relative min-h-[80dvh] flex flex-col items-center text-center pt-10 pb-6">
      <Confetti />
      <motion.div initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 14, delay: 0.1 }} className="size-24 rounded-[30px] bg-ember grid place-items-center ember-glow text-white">
        <Trophy size={46} weight="fill" />
      </motion.div>
      <motion.h2 initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="t-large mt-7 leading-none">
        Session done.
      </motion.h2>
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} className="text-ink2 mt-2">
        {w.title} · {fmtDuration(dur)}
      </motion.p>
      <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.5 }} className="grid grid-cols-3 gap-2 w-full mt-8">
        {[
          { l: 'Sets', v: setsDone(w) },
          { l: 'Volume', v: `${(volume(w) / 1000).toFixed(1)}t` },
          { l: 'Cardio', v: w.cardioDone ? 'Done' : '—' },
        ].map((x) => (
          <div key={x.l} className="card p-3.5">
            <div className="num text-[22px]">{x.v}</div>
            <div className="text-[13px] text-ink3">{x.l}</div>
          </div>
        ))}
      </motion.div>
      {prs.length > 0 && (
        <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.65 }} className="card w-full p-4 mt-2.5 text-left border-amber/30">
          <div className="flex items-center gap-2 text-amber-ink">
            <Trophy size={16} weight="fill" />
            <span className="eyebrow !text-amber-ink">New strength PRs</span>
          </div>
          {prs.map((p) => (
            <div key={p.exId} className="flex justify-between mt-2.5 text-[15px]">
              <span>{EX_BY_ID[p.exId]?.name ?? p.exId.replace(/^custom:/, '').replace(/-/g, ' ')}</span>
              <span className="num text-ink2">e1RM {p.e1rm} kg</span>
            </div>
          ))}
        </motion.div>
      )}
      <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8 }} className="text-[15px] text-ink3 mt-6 max-w-[30ch]">
        Strength on a cut = muscle kept. Get 30–40 g protein in the next couple of hours.
      </motion.p>
      <Button size="lg" className="w-full mt-auto" onClick={onClose}>
        Done
      </Button>
    </div>
  );
}

function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 46 }, (_, i) => ({
        x: (Math.random() - 0.5) * 360,
        y: -Math.random() * 260 - 80,
        r: Math.random() * 540 - 270,
        c: ['#FF5B1F', '#FFB547', '#F5ECE0', '#FF8A3D', '#86D6AE'][i % 5],
        w: 4 + Math.random() * 6,
        d: Math.random() * 0.25,
      })),
    [],
  );
  return (
    <div className="pointer-events-none absolute top-24 left-1/2">
      {pieces.map((p, i) => (
        <motion.span
          key={i}
          className="absolute rounded-[2px]"
          style={{ width: p.w, height: p.w * 1.8, background: p.c }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }}
          animate={{ x: p.x, y: [0, p.y, p.y + 520], opacity: [1, 1, 0], rotate: p.r }}
          transition={{ duration: 2.2, delay: p.d, ease: [0.2, 0.8, 0.4, 1], times: [0, 0.35, 1] }}
        />
      ))}
    </div>
  );
}
