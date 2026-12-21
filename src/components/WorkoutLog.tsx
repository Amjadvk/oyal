import { ArrowClockwise, Check, Microphone, Plus, Sparkle, Stop, Timer, Trash, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { addDays, fmtClock, relDay, today } from '../lib/date';
import { GROUP_LABEL, exName, knownExerciseNames, matchExercise, slug } from '../lib/flex';
import { useRecorder } from '../lib/recorder';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import type { MuscleGroup, Workout } from '../lib/types';
import { Button, Pill, Sheet, cx, inputCls, useToast } from './ui';
import { Oyo } from './Oyo';

interface DraftExercise {
  name: string;
  group: MuscleGroup;
  sets: { w: number; r: number }[];
  note?: string;
}
interface DraftCardio {
  name: string;
  minutes: number;
  distanceKm?: number;
  kcal?: number;
  detail?: string;
}
interface Draft {
  title: string;
  groups: MuscleGroup[];
  durationMin: number | null;
  exercises: DraftExercise[];
  cardio: DraftCardio[];
  notes: string;
  aiFallback?: boolean;
}

type Phase = 'compose' | 'recording' | 'transcribing' | 'parsing' | 'review';

const ALL_GROUPS: MuscleGroup[] = ['chest', 'back', 'shoulders', 'biceps', 'triceps', 'legs', 'core'];

function fromWorkout(w: Workout): Draft {
  return {
    title: w.title,
    groups: (w.groups ?? []) as MuscleGroup[],
    durationMin: w.durationMin ?? (w.finishedAt ? Math.round((w.finishedAt - w.startedAt) / 60000) : null),
    exercises: w.exercises.map((e) => ({ name: exName(e), group: (e.group ?? 'core') as MuscleGroup, sets: e.sets.filter((s) => s.done).map((s) => ({ w: s.w, r: s.r })), note: e.note })),
    cardio: w.cardio ? [{ name: w.cardio.name, minutes: w.cardio.minutes, distanceKm: w.cardio.km, kcal: w.cardio.kcal, detail: w.cardio.detail }] : [],
    notes: w.note ?? '',
  };
}

/**
 * Log a freestyle workout by voice or text. Whisper transcribes, the AI organises it into
 * exercises/sets, and everything stays editable before saving. Also edits past freestyle logs.
 */
export function WorkoutLogSheet({ open, onClose, editing }: { open: boolean; onClose: () => void; editing?: Workout | null }) {
  const toast = useToast();
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const rec = useRecorder();
  const [phase, setPhase] = useState<Phase>('compose');
  const [text, setText] = useState('');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [date, setDate] = useState(today());
  const [error, setError] = useState('');
  const appendMode = useRef(false);

  useEffect(() => {
    if (!open) {
      rec.cancel();
      return;
    }
    setError('');
    if (editing) {
      setDraft(fromWorkout(editing));
      setDate(editing.date);
      setText(editing.note ?? '');
      setPhase('review');
    } else {
      setDraft(null);
      setText('');
      setDate(today());
      setPhase('compose');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editing]);

  const organise = async (input: string) => {
    if (!input.trim()) return;
    setPhase('parsing');
    setError('');
    try {
      const r = await api<Draft>('/ai/workout-parse', { body: { text: input, knownExercises: knownExerciseNames(getState().workouts), units } });
      if (!r.exercises.length && !r.cardio?.length) throw new Error("Couldn't find any exercises in that — add names, weights and reps.");
      r.cardio = r.cardio ?? [];
      setDraft(r);
      setPhase('review');
      sfx.scanned();
    } catch (e) {
      sfx.error();
      setError((e as Error).message);
      setPhase('compose');
    }
  };

  const startRecording = async (append = false) => {
    sfx.tap();
    appendMode.current = append;
    const ok = await rec.start();
    if (ok) setPhase('recording');
  };

  const stopRecording = async () => {
    sfx.toggle();
    const audio = await rec.stop();
    if (!audio) {
      setPhase(appendMode.current && draft ? 'review' : 'compose');
      setError("Didn't catch anything — hold the phone closer and try again.");
      return;
    }
    setPhase('transcribing');
    try {
      const vocab = knownExerciseNames(getState().workouts).slice(0, 30);
      const r = await api<{ text: string }>('/ai/transcribe', { body: { audio, vocab } });
      const combined = appendMode.current && text ? `${text}\n${r.text}` : r.text;
      setText(combined);
      setPhase('compose'); // show what was heard so it can be checked before organising
      sfx.tick();
    } catch (e) {
      sfx.error();
      setError((e as Error).message);
      setPhase(appendMode.current && draft ? 'review' : 'compose');
    }
  };

  /** Lifting is saved as one session; every cardio activity becomes its own entry. */
  const save = () => {
    if (!draft) return;
    const now = Date.now();
    const at = (offsetMin: number) => (date === today() ? now - offsetMin * 60_000 : new Date(`${date}T18:00:00`).getTime() + offsetMin * 60_000);
    const exercises = draft.exercises
      .filter((e) => e.name.trim() && e.sets.length)
      .map((e, i) => ({
        slotKey: `free-${i}`,
        exId: matchExercise(e.name) ?? `custom:${slug(e.name)}`,
        name: e.name.trim(),
        group: e.group,
        note: e.note,
        sets: e.sets.map((st) => ({ w: st.w, r: st.r, done: true })),
      }));
    const groups = (draft.groups.length ? draft.groups : [...new Set(exercises.map((e) => e.group))]).filter((g) => g !== 'cardio') as MuscleGroup[];
    const cardio = draft.cardio.filter((c) => c.name.trim() && c.minutes > 0);
    const out: Workout[] = [];
    let reuseId = editing?.id;
    if (exercises.length) {
      const mins = draft.durationMin ?? 60;
      out.push({
        id: reuseId ?? crypto.randomUUID(),
        date,
        sessionKey: 'FREE',
        title: draft.title.trim() || 'Workout',
        startedAt: editing?.startedAt ?? at(mins),
        finishedAt: editing?.finishedAt ?? at(0),
        exercises,
        kind: 'free',
        groups,
        durationMin: draft.durationMin ?? undefined,
        note: draft.notes || undefined,
      });
      reuseId = undefined;
    }
    cardio.forEach((c, i) => {
      out.push({
        id: reuseId ?? crypto.randomUUID(),
        date,
        sessionKey: 'FREE',
        title: c.name.trim(),
        startedAt: at(c.minutes + i),
        finishedAt: at(i),
        exercises: [],
        kind: 'free',
        groups: ['cardio'],
        durationMin: c.minutes,
        cardio: { name: c.name.trim(), minutes: c.minutes, km: c.distanceKm, kcal: c.kcal, detail: c.detail },
        cardioDone: true,
        note: !exercises.length && i === 0 ? draft.notes || undefined : undefined,
      });
      reuseId = undefined;
    });
    if (!out.length) return;
    out.forEach((w) => actions.saveWorkout(w));
    sfx.success();
    const sets = exercises.reduce((a, e) => a + e.sets.length, 0);
    toast({ text: [exercises.length ? `${draft.title.trim() || 'Workout'} · ${sets} sets` : '', cardio.length ? `${cardio.length} cardio ${cardio.length === 1 ? 'entry' : 'entries'}` : ''].filter(Boolean).join(' + ') + ' saved' });
    onClose();
  };

  const upd = (fn: (d: Draft) => Draft) => setDraft((d) => (d ? fn(structuredClone(d)) : d));

  return (
    <Sheet open={open} onClose={onClose} full>
      <div className="pb-10">
        <div className="flex items-center gap-3 mt-1">
          <div className="size-12 rounded-full bg-ember-soft grid place-items-center text-ember2 shrink-0">
            <Microphone size={24} weight="fill" />
          </div>
          <div className="flex-1">
            <h2 className="t-title">{editing ? 'Edit workout' : 'Log workout'}</h2>
            <p className="text-[15px] text-ink3 mt-1">Say it or type it</p>
          </div>
        </div>

        <div className="flex gap-1.5 mt-5">
          {[0, -1, -2].map((n) => {
            const d = addDays(today(), n);
            return (
              <button key={n} type="button" onClick={() => (sfx.tick(), setDate(d))} className={cx('h-9 px-3.5 rounded-full border text-[15px]', date === d ? 'bg-ink text-on-ink border-ink' : 'border-transparent bg-card2 text-ink2')}>
                {relDay(d)}
              </button>
            );
          })}
        </div>

        <AnimatePresence mode="wait">
          {(phase === 'compose' || phase === 'recording') && (
            <motion.div key="compose" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-6">
              <div className="flex flex-col items-center">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.92 }}
                  onClick={() => (phase === 'recording' ? stopRecording() : startRecording(!!text.trim()))}
                  disabled={rec.state === 'unsupported'}
                  className={cx('relative size-28 rounded-full grid place-items-center transition-colors disabled:opacity-40', phase === 'recording' ? 'bg-warn text-white' : 'bg-ink text-on-ink')}
                  aria-label={phase === 'recording' ? 'Stop recording' : 'Start recording'}
                >
                  {phase === 'recording' && (
                    <motion.span className="absolute inset-0 rounded-full border-4 border-warn" animate={{ scale: 1 + rec.level * 0.45, opacity: 0.25 + rec.level * 0.5 }} transition={{ duration: 0.08 }} />
                  )}
                  {phase === 'recording' ? <Stop size={40} weight="fill" /> : <Microphone size={44} weight="fill" />}
                </motion.button>
                <div className="h-12 mt-4 flex items-center gap-[3px]">
                  {phase === 'recording' ? (
                    Array.from({ length: 24 }).map((_, i) => (
                      <motion.span key={i} className="w-1 rounded-full bg-warn/80" animate={{ height: 6 + Math.abs(Math.sin(i * 1.7 + rec.elapsed / 120)) * rec.level * 40 }} transition={{ duration: 0.08 }} />
                    ))
                  ) : (
                    <span className="text-[15px] text-ink2">{rec.state === 'denied' ? 'Microphone blocked in Settings' : rec.state === 'unsupported' ? 'Voice not available here — type below' : text.trim() ? 'Tap to add more' : 'Tap and say what you did'}</span>
                  )}
                </div>
                {phase === 'recording' && (
                  <div className="num text-[15px] text-ink2 -mt-1">
                    {fmtClock(rec.elapsed)} · tap to finish
                  </div>
                )}
              </div>

              {phase === 'compose' && (
                <>
                  <div className="t-foot text-ink2 mt-6 mb-2">{text.trim() ? 'Check and edit' : 'Or type it'}</div>
                  <textarea rows={text.length > 160 ? 6 : 4} className={cx(inputCls, 'h-auto py-3.5 resize-none leading-relaxed')} placeholder="Bench 60×10,8,8 · Incline DB 22.5×10×3 · Pushdown 25×12×4" value={text} onChange={(e) => setText(e.target.value)} />
                  <Button size="lg" className="w-full mt-4" disabled={!text.trim()} onClick={() => organise(text)} icon={<Sparkle size={18} weight="fill" />}>
                    Organise workout
                  </Button>
                </>
              )}
              {error && <p className="text-warn text-[15px] mt-4 text-center">{error}</p>}
            </motion.div>
          )}

          {(phase === 'transcribing' || phase === 'parsing') && (
            <motion.div key="busy" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-10 text-center">
              <div className="mx-auto w-fit">
                <Oyo pose={phase === 'transcribing' ? 'think' : 'lift'} size={120} float />
              </div>
              <div className="t-title mt-2">{phase === 'transcribing' ? 'Listening back…' : 'Organising your sets…'}</div>
              {text && phase === 'parsing' && <p className="text-[15px] text-ink3 mt-3 max-w-[34ch] mx-auto line-clamp-4">“{text}”</p>}
              <div className="space-y-2 mt-6">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="h-14 rounded-2xl shimmer" style={{ animationDelay: `${i * 0.12}s` }} />
                ))}
              </div>
            </motion.div>
          )}

          {phase === 'review' && draft && (
            <motion.div key="review" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-5">
              {draft.aiFallback && <Pill tone="muted" className="mb-3">Organised by the backup model — double-check numbers</Pill>}
              {draft.exercises.length > 0 ? (
                <>
              <input value={draft.title} onChange={(e) => upd((d) => ((d.title = e.target.value), d))} className="t-title bg-transparent w-full outline-none" aria-label="Workout title" />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {ALL_GROUPS.map((g) => {
                  const on = draft.groups.includes(g);
                  return (
                    <button key={g} type="button" onClick={() => (sfx.tick(), upd((d) => ((d.groups = on ? d.groups.filter((x) => x !== g) : [...d.groups, g]), d)))} className={cx('h-8 px-3 rounded-full border text-[13px]', on ? 'bg-ember-soft border-ember text-ember2 font-semibold' : 'border-transparent bg-card2 text-ink3')}>
                      {GROUP_LABEL[g]}
                    </button>
                  );
                })}
              </div>

                </>
              ) : (
                <div className="t-title">Cardio session</div>
              )}
              <div className="space-y-2.5 mt-5">
                {draft.exercises.map((ex, i) => (
                  <ExerciseEditor
                    key={i}
                    ex={ex}
                    index={i}
                    onChange={(next) => upd((d) => ((d.exercises[i] = next), d))}
                    onRemove={() => (sfx.tick(), upd((d) => ((d.exercises = d.exercises.filter((_, k) => k !== i)), d)))}
                  />
                ))}
                <button
                  type="button"
                  onClick={() => (sfx.tap(), upd((d) => (d.exercises.push({ name: '', group: d.groups.find((g) => g !== 'cardio') ?? 'chest', sets: [{ w: 0, r: 10 }] }), d)))}
                  className="w-full h-12 rounded-[22px] border-2 border-dashed border-line2 text-ink3 text-[15px] flex items-center justify-center gap-1.5"
                >
                  <Plus size={15} /> Add exercise
                </button>
              </div>

              {draft.exercises.length > 0 && (
                <label className="rounded-[20px] bg-card2 p-3.5 mt-4 flex items-center gap-3">
                  <Timer size={16} className="text-ink3" />
                  <span className="text-[15px] text-ink2 flex-1">Lifting duration</span>
                  <input type="number" inputMode="numeric" className="num text-[17px] bg-transparent w-14 text-right outline-none" placeholder="60" value={draft.durationMin ?? ''} onChange={(e) => upd((d) => ((d.durationMin = e.target.value ? Number(e.target.value) : null), d))} />
                  <span className="text-[13px] text-ink3">min</span>
                </label>
              )}

              <div className="mt-5">
                <div className="flex items-center justify-between mb-2">
                  <span className="eyebrow">Cardio · each saved separately</span>
                  <button type="button" className="h-8 px-2 -mr-2 text-[13px] text-ember2 flex items-center gap-1" onClick={() => (sfx.tap(), upd((d) => (d.cardio.push({ name: '', minutes: 10 }), d)))}>
                    <Plus size={13} /> Add
                  </button>
                </div>
                {draft.cardio.length === 0 ? (
                  <div className="text-[13px] text-ink3 px-1">No cardio in this log.</div>
                ) : (
                  <div className="space-y-2">
                    {draft.cardio.map((c, i) => (
                      <motion.div key={i} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.04 }} className="card p-3.5">
                        <div className="flex items-center gap-2">
                          <input value={c.name} placeholder="e.g. Incline treadmill walk" onChange={(e) => upd((d) => ((d.cardio[i].name = e.target.value), d))} className="flex-1 min-w-0 text-[15px] font-semibold bg-transparent outline-none" aria-label="Cardio activity" />
                          <button type="button" onClick={() => (sfx.tick(), upd((d) => ((d.cardio = d.cardio.filter((_, k) => k !== i)), d)))} className="size-8 grid place-items-center text-ink4" aria-label="Remove cardio">
                            <X size={15} />
                          </button>
                        </div>
                        <div className="flex items-center gap-2 mt-2 text-[15px]">
                          <span className="h-9 px-3 rounded-xl bg-card2 flex items-center gap-1 num">
                            <input type="number" inputMode="numeric" className="w-9 bg-transparent outline-none text-right" value={c.minutes} onChange={(e) => upd((d) => ((d.cardio[i].minutes = Number(e.target.value) || 0), d))} aria-label="Minutes" />
                            <span className="text-ink3">min</span>
                          </span>
                          <span className="h-9 px-3 rounded-xl bg-card2 flex items-center gap-1 num">
                            <input type="number" inputMode="decimal" className="w-10 bg-transparent outline-none text-right" placeholder="—" value={c.distanceKm ?? ''} onChange={(e) => upd((d) => ((d.cardio[i].distanceKm = e.target.value ? Number(e.target.value) : undefined), d))} aria-label="Distance in km" />
                            <span className="text-ink3">km</span>
                          </span>
                          {c.detail && <span className="text-[13px] text-ink3 truncate">{c.detail}</span>}
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex gap-2 mt-4">
                <Button variant="secondary" className="flex-1" onClick={() => startRecording(true)} icon={<Microphone size={16} weight="fill" />}>
                  Add by voice
                </Button>
                {text && (
                  <Button variant="secondary" onClick={() => organise(text)} icon={<ArrowClockwise size={15} />}>
                    Redo
                  </Button>
                )}
              </div>
              {error && <p className="text-warn text-[15px] mt-3">{error}</p>}

              <Button size="lg" className="w-full mt-6" onClick={save} disabled={!draft.exercises.some((e) => e.name.trim() && e.sets.length) && !draft.cardio.some((c) => c.name.trim() && c.minutes > 0)} icon={<Check size={19} weight="bold" />}>
                {editing ? 'Save changes' : 'Save workout'}
              </Button>
              {editing && (
                <Button
                  variant="ghost"
                  className="w-full mt-1 text-warn"
                  icon={<Trash size={16} />}
                  onClick={() => {
                    if (!confirm('Delete this workout?')) return;
                    actions.deleteWorkout(editing.id);
                    onClose();
                  }}
                >
                  Delete
                </Button>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Sheet>
  );
}

function ExerciseEditor({ ex, index, onChange, onRemove }: { ex: DraftExercise; index: number; onChange: (e: DraftExercise) => void; onRemove: () => void }) {
  const [editSet, setEditSet] = useState<number | null>(null);
  return (
    <motion.div layout initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: index * 0.03 }} className="card p-3.5">
      <div className="flex items-center gap-2">
        <input value={ex.name} placeholder="Exercise name" onChange={(e) => onChange({ ...ex, name: e.target.value })} className="flex-1 min-w-0 text-[15px] font-semibold bg-transparent outline-none" aria-label="Exercise name" />
        <span className="text-[12px] text-ink3">{GROUP_LABEL[ex.group]}</span>
        <button type="button" onClick={onRemove} className="size-8 grid place-items-center text-ink4" aria-label="Remove exercise">
          <X size={15} />
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 mt-2.5">
        {ex.sets.map((s, j) =>
          editSet === j ? (
            <span key={j} className="h-9 px-2 rounded-xl bg-ember-soft flex items-center gap-1 num text-[15px]">
              <input autoFocus type="number" inputMode="decimal" className="w-12 bg-transparent outline-none text-right" value={s.w} onChange={(e) => onChange({ ...ex, sets: ex.sets.map((x, k) => (k === j ? { ...x, w: Number(e.target.value) || 0 } : x)) })} aria-label="Weight in kg" />
              <span className="text-ink3">×</span>
              <input type="number" inputMode="numeric" className="w-9 bg-transparent outline-none" value={s.r} onChange={(e) => onChange({ ...ex, sets: ex.sets.map((x, k) => (k === j ? { ...x, r: Number(e.target.value) || 0 } : x)) })} onBlur={() => setEditSet(null)} aria-label="Reps" />
              <button type="button" className="text-ink3 pl-1" onClick={() => (onChange({ ...ex, sets: ex.sets.filter((_, k) => k !== j) }), setEditSet(null))} aria-label="Remove set">
                <X size={12} />
              </button>
            </span>
          ) : (
            <button key={j} type="button" onClick={() => (sfx.tick(), setEditSet(j))} className="h-9 px-3 rounded-xl bg-card2 num text-[15px]">
              {s.w ? `${s.w}×${s.r}` : `BW×${s.r}`}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => {
            sfx.tick();
            const last = ex.sets[ex.sets.length - 1] ?? { w: 0, r: 10 };
            onChange({ ...ex, sets: [...ex.sets, { ...last }] });
          }}
          className="h-9 w-9 rounded-xl border-2 border-dashed border-line2 grid place-items-center text-ink3"
          aria-label="Add set"
        >
          <Plus size={13} />
        </button>
      </div>
      {ex.note && <div className="text-[13px] text-ink3 mt-2">{ex.note}</div>}
    </motion.div>
  );
}
