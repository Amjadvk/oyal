import { ArrowClockwise, CaretDown, CaretRight, Check, CloudArrowUp, Lightning, Microphone, Minus, PencilSimple, Plus, Sparkle, Stop, Trash, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api';
import { dayTotals, mealForNow, scaleItem, sumItems } from '../lib/calc';
import { isNetworkError, queueScan } from '../lib/pendingScans';
import { foodContext, useDerived } from '../lib/derived';
import { addDays, fmtClock, relDay, today } from '../lib/date';
import { useRecorder } from '../lib/recorder';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import type { FoodEntry, FoodItem, Meal } from '../lib/types';
import { Confetti } from './Game';
import { Oyo } from './Oyo';
import { Companion } from '../companion/Companion';
import { react } from '../companion/bus';
import { Button, Count, Sheet, Spinner, cx, inputCls, useToast } from './ui';

export interface AIFood {
  title: string;
  items: FoodItem[];
  confidence: number;
  notes: string;
  cutScore: number;
  tip: string;
  aiFallback?: boolean;
}

const MEALS: { v: Meal; l: string }[] = [
  { v: 'breakfast', l: 'Breakfast' },
  { v: 'lunch', l: 'Lunch' },
  { v: 'dinner', l: 'Dinner' },
  { v: 'snack', l: 'Snack' },
];

/** A sensible clock time for back-dated meals. */
function mealTime(date: string, meal: Meal) {
  const hour = { breakfast: '08:30', lunch: '13:00', snack: '16:30', dinner: '20:00' }[meal];
  return new Date(`${date}T${hour}:00`).getTime();
}

const STATUS = ['Scanning plate', 'Spotting every item', 'Estimating portions', 'Hunting hidden oil', 'Crunching macros', 'Double-checking'];

type Phase = 'compose' | 'analyzing' | 'result' | 'error' | 'queued' | 'saved';

/**
 * One sheet for: camera/library scan, text description, and editing an existing entry.
 */
export function FoodSheet({
  open,
  onClose,
  photo,
  mode,
  existing,
  date,
  hint,
}: {
  open: boolean;
  onClose: () => void;
  photo?: { full: string; thumb: string } | null;
  mode: 'photo' | 'text' | 'edit';
  existing?: FoodEntry | null;
  /** Day to log to (defaults to today). */
  date?: string;
  /** Optional note typed in the camera before the shot. */
  hint?: string;
}) {
  const d = useDerived();
  const toast = useToast();
  const rec = useRecorder();
  const foods = useStore((st) => st.foods);
  const [listening, setListening] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [heard, setHeard] = useState(false); // text box was filled by voice — ask to check it
  const [logDate, setLogDate] = useState(date ?? today());
  const [phase, setPhase] = useState<Phase>('compose');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [ai, setAi] = useState<AIFood | null>(null);
  const [items, setItems] = useState<FoodItem[]>([]);
  const [title, setTitle] = useState('');
  const [meal, setMeal] = useState<Meal>(mealForNow());
  const [mult, setMult] = useState(1);
  const [editIdx, setEditIdx] = useState<number | null>(null);
  const [statusIdx, setStatusIdx] = useState(0);
  const [editingTitle, setEditingTitle] = useState(false);
  const [celebrateAt, setCelebrateAt] = useState(0);
  const [savedLine, setSavedLine] = useState(false);
  const [changing, setChanging] = useState(false);
  const [changes, setChanges] = useState('');
  const [refining, setRefining] = useState(false);

  // Reset whenever the sheet opens with a new source.
  useEffect(() => {
    if (!open) {
      rec.cancel();
      setListening('idle');
      return;
    }
    setLogDate(existing?.date ?? date ?? today());
    setError('');
    setMult(1);
    setEditIdx(null);
    setHeard(false);
    setChanging(false);
    setChanges('');
    if (mode === 'edit' && existing) {
      setItems(existing.items);
      setTitle(existing.title);
      setMeal(existing.meal);
      setAi({ title: existing.title, items: existing.items, confidence: existing.confidence ?? 0, notes: existing.notes ?? '', cutScore: existing.cutScore ?? 0, tip: existing.tip ?? '' });
      setPhase('result');
    } else {
      setItems([]);
      setTitle('');
      setAi(null);
      setNote(hint ?? '');
      setMeal(mealForNow());
      if (mode === 'photo' && photo) void analyse(hint ?? '');
      else setPhase('compose');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, photo, mode, existing, date, hint]);

  useEffect(() => {
    if (phase !== 'analyzing') return;
    setStatusIdx(0);
    const id = setInterval(() => setStatusIdx((i) => (i + 1) % STATUS.length), 1700);
    return () => clearInterval(id);
  }, [phase]);

  /** Voice → Whisper (with food vocabulary) → text box, so it can be checked before estimating. */
  async function toggleVoice() {
    if (listening === 'recording') {
      sfx.toggle();
      const audio = await rec.stop();
      if (!audio) {
        setListening('idle');
        return;
      }
      setListening('transcribing');
      try {
        const cuisine = getState().profile?.cuisine;
        const r = await api<{ text: string }>('/ai/transcribe', { body: { audio, kind: 'food', vocab: cuisine ? [cuisine] : [] } });
        const text = note.trim() ? `${note.trim()}, ${r.text}` : r.text;
        setNote(text);
        setListening('idle');
        setHeard(true);
        sfx.tick();
      } catch (e) {
        sfx.error();
        setListening('idle');
        toast({ text: (e as Error).message, tone: 'err' });
      }
      return;
    }
    sfx.tap();
    if (await rec.start()) setListening('recording');
  }

  async function analyse(extra: string) {
    setPhase('analyzing');
    setError('');
    try {
      const s = getState();
      const correction = (extra || note).trim();
      const body = { image: mode === 'photo' ? photo?.full : undefined, note: correction || undefined, context: foodContext(s, d) };
      if (!body.image && !body.note) {
        setPhase('compose');
        return;
      }
      // Offline with a photo: keep it and analyse automatically when the connection is back.
      if (mode === 'photo' && photo && !navigator.onLine) {
        await queueScan(photo, body.note);
        setPhase('queued');
        sfx.pop();
        return;
      }
      const r = await api<AIFood>('/ai/food', { body });
      if (!r.items.length) {
        setError(r.notes || "Couldn't find food in that. Try another angle or describe it.");
        setPhase('error');
        sfx.error();
        return;
      }
      sfx.scanned();
      setAi(r);
      setItems(r.items);
      setTitle(r.title);
      setMult(1);
      setPhase('result');
    } catch (e) {
      if (mode === 'photo' && photo && isNetworkError(e)) {
        await queueScan(photo, (extra || note).trim() || undefined);
        setPhase('queued');
        sfx.pop();
        return;
      }
      sfx.error();
      setError((e as Error).message);
      setPhase('error');
    }
  }

  /**
   * "Make changes": one AI call with the photo, the result as it stands now (including manual edits)
   * and everything the user wants changed, so several fixes land together.
   */
  async function refine(text: string) {
    const t = text.trim();
    if (!t || refining) return;
    setRefining(true);
    react('thinking', 20000);
    try {
      const r = await api<AIFood>('/ai/food', {
        body: { image: photo?.full ?? existing?.thumb, note: note.trim() || undefined, previous: { title, items: scaled }, changes: t, context: foodContext(getState(), d) },
      });
      if (!r.items.length) throw new Error(r.notes || 'Nothing left after that change');
      sfx.scanned();
      react('happy', 1800);
      setAi((a) => ({ ...r, confidence: r.confidence || a?.confidence || 0 }));
      setItems(r.items);
      setTitle(r.title);
      setMult(1);
      setChanges('');
      setChanging(false);
      setEditIdx(null);
    } catch (e) {
      sfx.error();
      react('sad', 1800);
      toast({ text: (e as Error).message, tone: 'err' });
    } finally {
      setRefining(false);
    }
  }

  const scaled = useMemo(() => items.map((i) => scaleItem(i, mult)), [items, mult]);
  const tot = sumItems(scaled);

  const save = () => {
    const entry: FoodEntry = {
      id: existing?.id ?? crypto.randomUUID(),
      date: logDate,
      time: existing && existing.date === logDate ? existing.time : logDate === today() ? Date.now() : mealTime(logDate, meal),
      meal,
      title: title.trim() || 'Meal',
      items: scaled,
      source: existing?.source ?? (mode === 'photo' ? 'scan' : 'text'),
      cutScore: ai?.cutScore,
      tip: ai?.tip,
      notes: ai?.notes,
      confidence: ai?.confidence,
      thumb: existing?.thumb ?? photo?.thumb,
    };
    actions.saveFood(entry);
    // Little victory lap: ring draws around the plate, Oyo cheers, then the sheet closes.
    setSavedLine(false);
    setPhase('saved');
    sfx.pop();
    window.setTimeout(() => {
      setCelebrateAt(Date.now());
      setSavedLine(true);
      sfx.success();
    }, 1000);
    window.setTimeout(() => {
      onClose();
      toast({ text: `${entry.title} · ${Math.round(tot.kcal)} kcal logged` });
    }, 2600);
  };

  const remove = () => {
    if (!existing) return;
    const copy = existing;
    actions.deleteFood(existing.id);
    sfx.tick();
    toast({ text: 'Meal removed', tone: 'info', action: { label: 'Undo', run: () => actions.saveFood(copy) } });
    onClose();
  };

  const img = photo?.full ?? existing?.thumb;
  const onStage = phase !== 'compose';
  const tagged = phase === 'result' && mode === 'photo' && !!photo?.full && scaled.some((i) => i.pos);
  const circle = phase === 'result' ? 148 : 264;
  const dayOptions = [...new Set([today(), addDays(today(), -1), addDays(today(), -2), logDate])].sort().reverse().map((k) => ({ v: k, l: relDay(k) }));
  const leftAfter = d.targets ? Math.round(d.targets.kcal - (logDate === d.t ? d.totals.kcal : dayTotals(foods, logDate).kcal) - (existing && existing.date === logDate ? -sumItems(existing.items).kcal : 0) - tot.kcal) : null;

  return (
    <Sheet open={open} onClose={onClose} full className={onStage ? '!bg-card2' : undefined}>
      {phase === 'compose' ? (
        <div className="pt-1 pb-8">
          <h2 className="t-title !text-[24px] !leading-[30px]">What did you eat?</h2>
          <div className="flex items-center gap-3 mt-5 rounded-[22px] bg-card2 p-3">
            <motion.button
              type="button"
              whileTap={{ scale: 0.92 }}
              disabled={rec.state === 'unsupported' || listening === 'transcribing'}
              onClick={toggleVoice}
              className={cx('relative size-14 rounded-full grid place-items-center shrink-0 disabled:opacity-40', listening === 'recording' ? 'bg-warn text-white' : 'bg-ink text-on-ink')}
              aria-label={listening === 'recording' ? 'Stop and use what I said' : 'Say what you ate'}
            >
              {listening === 'recording' && <motion.span className="absolute inset-0 rounded-full border-4 border-warn" animate={{ scale: 1 + rec.level * 0.4, opacity: 0.3 + rec.level * 0.5 }} transition={{ duration: 0.08 }} />}
              {listening === 'recording' ? <Stop size={24} weight="fill" /> : listening === 'transcribing' ? <Spinner /> : <Microphone size={26} weight="fill" />}
            </motion.button>
            <div className="t-sub text-ink2">
              {listening === 'recording'
                ? `Listening… ${fmtClock(rec.elapsed)}`
                : listening === 'transcribing'
                  ? 'Getting that down…'
                  : heard && note.trim()
                    ? 'Check it below'
                    : rec.state === 'denied'
                      ? 'Microphone blocked in Settings'
                      : rec.state === 'unsupported'
                        ? 'Voice not available here'
                        : 'Tap to speak'}
            </div>
          </div>
          <textarea
            rows={4}
            className={cx(inputCls, 'h-auto py-3.5 mt-3 resize-none leading-relaxed', heard && note.trim() && '!border-brand/50 !bg-surface')}
            placeholder="2 chapatis, a bowl of chicken curry, salad, black coffee"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <div className="flex flex-wrap gap-2 mt-3">
            {['3 egg omelette + toast', 'Chicken biryani, 1 plate', 'Protein shake with milk', 'Masala dosa + sambar'].map((ex) => (
              <button key={ex} type="button" onClick={() => (sfx.tick(), setNote(ex))} className="h-8 px-3 rounded-full bg-card2 t-foot !font-medium text-ink2">
                {ex}
              </button>
            ))}
          </div>
          <Button size="lg" className="w-full mt-6" disabled={!note.trim()} onClick={() => analyse(note)} icon={<Sparkle size={18} weight="fill" />}>
            Estimate with AI
          </Button>
        </div>
      ) : (
        <div className="relative flex flex-col min-h-full -mx-5">
          {/* The plate */}
          <div className={cx('flex flex-col items-center px-5', phase === 'result' ? 'pt-0' : 'pt-6')}>
            {tagged ? (
              <TaggedPhoto src={photo!.full} items={scaled} onTap={(i) => (sfx.tap(), setEditIdx(i))} />
            ) : (
            <div className="relative grid place-items-center">
              <motion.div
                layout
                transition={{ type: 'spring', stiffness: 200, damping: 26 }}
                className="relative rounded-full overflow-hidden bg-card shadow-[var(--shadow-float)]"
                style={{ width: circle, height: circle }}
              >
                {img ? (
                  <motion.img src={img} alt="Your meal" className="absolute inset-0 w-full h-full object-cover" animate={{ scale: phase === 'analyzing' ? [1, 1.05, 1] : 1 }} transition={phase === 'analyzing' ? { repeat: Infinity, duration: 3.2, ease: 'easeInOut' } : { duration: 0.4 }} />
                ) : (
                  <div className="absolute inset-0 grid place-items-center" style={{ background: 'var(--fill-photo)' }}>
                    <Oyo pose={phase === 'analyzing' ? 'think' : 'salad'} size={circle * 0.72} pop={false} />
                  </div>
                )}
                <AnimatePresence>{phase === 'analyzing' && <FrostWipe />}</AnimatePresence>
                {phase === 'saved' && (
                  <>
                    <motion.div className="absolute inset-0 bg-mint/45" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.95, duration: 0.35 }} />
                    <motion.div className="absolute inset-0 grid place-items-center text-white" initial={{ scale: 0, rotate: -30 }} animate={{ scale: 1, rotate: 0 }} transition={{ delay: 1.05, type: 'spring', stiffness: 420, damping: 14 }}>
                      <Check size={64} weight="bold" className="drop-shadow-[0_4px_10px_rgb(0_0_0/0.2)]" />
                    </motion.div>
                  </>
                )}
              </motion.div>
              {phase === 'saved' && (
                <>
                  <svg width={circle + 22} height={circle + 22} className="absolute -rotate-90 pointer-events-none" aria-hidden>
                    <motion.circle
                      cx={(circle + 22) / 2}
                      cy={(circle + 22) / 2}
                      r={circle / 2 + 7}
                      fill="none"
                      stroke="var(--color-mint)"
                      strokeWidth={6}
                      strokeLinecap="round"
                      initial={{ pathLength: 0 }}
                      animate={{ pathLength: 1 }}
                      transition={{ duration: 0.9, ease: [0.65, 0, 0.35, 1] }}
                    />
                  </svg>
                  <Confetti fire={celebrateAt} count={30} />
                </>
              )}
            </div>
            )}

            {phase === 'analyzing' && (
              <div className="text-center mt-7">
                <AnimatePresence mode="wait">
                  <motion.div key={statusIdx} className="t-headline" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.2 }}>
                    {STATUS[statusIdx]}
                    <Dots />
                  </motion.div>
                </AnimatePresence>
                <div className="t-foot !font-medium text-ink3 mt-1 flex items-center justify-center gap-1">
                  Powered by AI <Sparkle size={11} weight="fill" className="text-amber" />
                </div>
              </div>
            )}

            {phase === 'saved' && (
              <div className="text-center mt-7 h-12">
                <AnimatePresence mode="wait">
                  {!savedLine ? (
                    <motion.div key="tasty" className="t-headline" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                      Hmm, something tasty
                      <Dots />
                    </motion.div>
                  ) : (
                    <motion.div key="logged" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }}>
                      <div className="t-headline">{existing ? 'Saved!' : 'Logged — nice one!'}</div>
                      <div className="t-sub text-ink3 num">
                        {Math.round(tot.kcal)} kcal · {Math.round(tot.protein)} g protein
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}

            {phase === 'queued' && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="text-center mt-7">
                <div className="t-title">Saved for later</div>
                <p className="t-sub text-ink2 mt-1.5 max-w-[30ch] mx-auto">Logs as {mealForNow()} when you're back online.</p>
                <div className="mt-3 h-8 px-3 rounded-full bg-sky-soft text-sky t-foot inline-flex items-center gap-1.5">
                  <CloudArrowUp size={15} weight="fill" /> Waiting for connection
                </div>
                <Button size="lg" className="w-full mt-6" onClick={onClose}>
                  Done
                </Button>
              </motion.div>
            )}

            {phase === 'error' && (
              <div className="w-full mt-6">
                <div className="text-center">
                  <div className="t-title">That didn't work</div>
                  <p className="t-sub text-ink2 mt-1 max-w-[32ch] mx-auto">{error}</p>
                </div>
                <textarea rows={2} className={cx(inputCls, 'h-auto py-3 mt-5 resize-none !bg-surface')} placeholder="Add a hint, e.g. ‘paneer butter masala with 2 naan’" value={note} onChange={(e) => setNote(e.target.value)} />
                <div className="flex gap-2 mt-3">
                  <Button className="flex-1" onClick={() => analyse(note)} icon={<ArrowClockwise size={17} weight="bold" />}>
                    Try again
                  </Button>
                  <Button variant="secondary" className="!bg-surface" onClick={onClose}>
                    Close
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Oyo peeking up from the bottom edge */}
          {phase !== 'result' && (
            <div className="mt-auto pt-6 flex justify-center overflow-hidden">
              <motion.div initial={{ y: 120 }} animate={{ y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 18 }}>
                <Companion mood={phase === 'saved' ? 'excited' : phase === 'error' ? 'sad' : 'thinking'} className="size-[168px]" />
              </motion.div>
            </div>
          )}

          {/* Review panel */}
          <AnimatePresence>
            {phase === 'result' && (
              <motion.div
                key="panel"
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring', stiffness: 260, damping: 30 }}
                className="relative mt-5 flex-1 rounded-t-[28px] bg-card shadow-[var(--shadow-float)] px-5 pt-4 pb-6"
              >
                <div className="flex items-center justify-between">
                  <ChipSelect value={logDate} options={dayOptions} onChange={setLogDate} />
                  <ChipSelect value={meal} options={MEALS.map((m) => ({ v: m.v, l: m.l }))} onChange={setMeal} />
                </div>

                {editingTitle ? (
                  <input autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => setEditingTitle(false)} onKeyDown={(e) => e.key === 'Enter' && setEditingTitle(false)} className="t-title bg-transparent w-full outline-none border-b-2 border-brand/50 mt-3" aria-label="Meal name" />
                ) : (
                  <button type="button" onClick={() => setEditingTitle(true)} className="t-title text-left w-full flex items-center gap-2 mt-3" aria-label="Rename meal">
                    <span className="min-w-0">{title}</span>
                    <PencilSimple size={16} className="text-ink3 shrink-0" />
                  </button>
                )}
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {ai && ai.confidence > 0 && <span className="h-6 px-2.5 rounded-full bg-mint-soft text-good t-cap grid place-items-center">{Math.round(ai.confidence * 100)}% confident</span>}
                  {ai && ai.cutScore > 0 && <span className={cx('h-6 px-2.5 rounded-full t-cap grid place-items-center', ai.cutScore >= 7 ? 'bg-mint-soft text-good' : ai.cutScore >= 4 ? 'bg-amber-soft text-amber-ink' : 'bg-warn/10 text-warn')}>Cut score {ai.cutScore}/10</span>}
                  {ai?.aiFallback && (
                    <span className="h-6 px-2.5 rounded-full bg-amber-soft text-amber-ink t-cap flex items-center gap-1">
                      <Lightning size={11} weight="fill" /> Backup model answered
                    </span>
                  )}
                </div>

                {/* Calories & macros */}
                <div className="rounded-[20px] bg-card2 p-4 mt-4">
                  <div className="flex items-end justify-between">
                    <div className="num">
                      <span className="t-metric">
                        <Count value={tot.kcal} />
                      </span>
                      <span className="t-callout text-ink3 ml-1">kcal</span>
                    </div>
                    {d.targets && (
                      <div className="text-right">
                        <div className="t-foot text-ink2">{Math.round((tot.kcal / d.targets.kcal) * 100)}% of your day</div>
                        {leftAfter !== null && (
                          <div className="t-cap !font-medium text-ink3 num">
                            {leftAfter.toLocaleString()} left {logDate === d.t ? 'after' : `on ${relDay(logDate).toLowerCase()}`}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <MacroBar p={tot.protein} c={tot.carbs} f={tot.fat} />
                </div>

                {/* Servings */}
                <div className="flex items-center justify-between py-3.5 mt-2 border-b border-line">
                  <span className="t-callout !font-semibold">Serving(s)</span>
                  <div className="flex items-center gap-1 rounded-full bg-card2 p-1">
                    <button type="button" className="size-8 rounded-full bg-surface grid place-items-center text-ink2 disabled:opacity-40" disabled={mult <= 0.25} onClick={() => (sfx.tick(), setMult((m) => Math.max(0.25, m - 0.25)))} aria-label="Fewer servings">
                      <Minus size={14} weight="bold" />
                    </button>
                    <span className="w-12 text-center num t-callout !font-bold">{fmtServing(mult)}</span>
                    <button type="button" className="size-8 rounded-full bg-surface grid place-items-center text-ink2 disabled:opacity-40" disabled={mult >= 5} onClick={() => (sfx.tick(), setMult((m) => Math.min(5, m + 0.25)))} aria-label="More servings">
                      <Plus size={14} weight="bold" />
                    </button>
                  </div>
                </div>

                {/* Ingredients */}
                <div className="t-foot text-ink3 mt-4 flex items-center gap-1.5">
                  <Sparkle size={12} weight="fill" className="text-brand" /> AI-detected ingredients · tap to adjust
                </div>
                <div className="mt-1">
                  <AnimatePresence initial={false}>
                    {scaled.map((it, i) => (
                      <motion.button
                        key={it.name + i}
                        type="button"
                        layout
                        initial={{ opacity: 0, x: -14 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -40, height: 0 }}
                        transition={{ delay: 0.25 + i * 0.06 }}
                        onClick={() => (sfx.tap(), setEditIdx(i))}
                        className="w-full flex items-center gap-3 py-3 border-b border-line text-left"
                      >
                        <PencilSimple size={15} className="text-ink3 shrink-0" />
                        <span className="flex-1 min-w-0">
                          <span className="block t-callout !font-semibold truncate">
                            {showCount(it.count) && <span className="num text-brand2 mr-1">{it.count}×</span>}
                            {it.name}
                          </span>
                          <span className="block t-cap !font-medium text-ink3 num">
                            {it.kcal} kcal · P {it.protein} · C {it.carbs} · F {it.fat}
                          </span>
                        </span>
                        <span className="t-sub text-ink2 num shrink-0">{it.grams ? `${it.grams} g` : it.portion}</span>
                      </motion.button>
                    ))}
                  </AnimatePresence>
                  <AddItem onAdd={(it) => setItems((x) => [...x, scaleItem(it, 1 / mult)])} />
                </div>

                {ai?.tip && (
                  <div className="mt-4 rounded-[18px] bg-amber-soft p-3.5 flex gap-2.5">
                    <Sparkle size={16} weight="fill" className="text-amber-ink shrink-0 mt-0.5" />
                    <p className="t-sub text-ink2">{ai.tip}</p>
                  </div>
                )}

                <AnimatePresence initial={false} mode="wait">
                  {changing ? (
                    <motion.div key="changes" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }} className="mt-4 rounded-[20px] bg-card2 p-3">
                      <textarea
                        autoFocus
                        rows={2}
                        value={changes}
                        onChange={(e) => setChanges(e.target.value)}
                        placeholder="e.g. 2 eggs not 3, no oil, add a black coffee"
                        className="w-full bg-transparent outline-none resize-none text-[16px] leading-relaxed px-1"
                        aria-label="What should change"
                      />
                      <div className="flex gap-2 mt-2">
                        <Button variant="secondary" size="sm" className="!bg-surface" disabled={refining} onClick={() => (sfx.tap(), setChanging(false))}>
                          Cancel
                        </Button>
                        <Button size="sm" className="flex-1" loading={refining} disabled={!changes.trim()} onClick={() => refine(changes)} icon={!refining ? <Sparkle size={15} weight="fill" /> : undefined}>
                          Apply changes
                        </Button>
                      </div>
                    </motion.div>
                  ) : (
                    <motion.div key="btn" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-4">
                      <Button variant="secondary" className="w-full" onClick={() => (sfx.tap(), setChanging(true))} icon={<PencilSimple size={16} />}>
                        Make changes
                      </Button>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className={cx('sticky bottom-0 -mx-5 px-5 pt-4 pb-1 mt-2 bg-gradient-to-t from-card via-card to-transparent flex flex-col items-center', changing && 'hidden')}>
                  <Button size="lg" className="min-w-[200px] !px-8" disabled={!scaled.length} onClick={save}>
                    {existing ? 'Save changes' : 'Confirm'} <CaretRight size={16} weight="bold" />
                  </Button>
                  {existing && (
                    <button type="button" className="h-10 mt-1 t-callout text-warn flex items-center gap-1.5" onClick={remove}>
                      <Trash size={15} /> Delete meal
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <ItemEditor
        open={editIdx !== null}
        item={editIdx !== null ? scaled[editIdx] : null}
        onClose={() => setEditIdx(null)}
        onSave={(it) => {
          setItems((x) => x.map((y, i) => (i === editIdx ? scaleItem(it, 1 / mult) : y)));
          setEditIdx(null);
        }}
        onDelete={() => {
          setItems((x) => x.filter((_, i) => i !== editIdx));
          setEditIdx(null);
        }}
        asking={refining}
        onAsk={(text) => editIdx !== null && refine(`${scaled[editIdx].name}: ${text}`)}
      />
    </Sheet>
  );
}

const showCount = (n?: number): n is number => !!n && n > 1 && Number.isInteger(n);

/** The scan photo at its own aspect ratio with a tag on each item the AI located. Tap a tag to edit that item. */
function TaggedPhoto({ src, items, onTap }: { src: string; items: FoodItem[]; onTap: (i: number) => void }) {
  const [ratio, setRatio] = useState(3 / 4);
  return (
    <div className="relative mx-auto" style={{ aspectRatio: String(ratio), width: `min(100%, ${Math.round(320 * ratio)}px)` }}>
      <div className="absolute inset-0 rounded-[26px] overflow-hidden bg-card shadow-[var(--shadow-float)]">
        <img
          src={src}
          alt="Your meal"
          className="absolute inset-0 w-full h-full object-cover"
          onLoad={(e) => {
            const im = e.currentTarget;
            if (im.naturalWidth && im.naturalHeight) setRatio(im.naturalWidth / im.naturalHeight);
          }}
        />
      </div>
      {items.map((it, i) => {
        if (!it.pos) return null;
        // The dot sits on the food; the label runs toward the middle so it stays on the photo.
        const right = it.pos[0] > 0.55;
        return (
          <div
            key={i}
            className="absolute"
            style={{ left: `${it.pos[0] * 100}%`, top: `${Math.min(94, Math.max(6, it.pos[1] * 100))}%`, transform: right ? 'translate(calc(-100% + 11px), -50%)' : 'translate(-11px, -50%)' }}
          >
            <motion.button
              type="button"
              onClick={() => onTap(i)}
              initial={{ opacity: 0, scale: 0.6 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.35 + i * 0.08, type: 'spring', stiffness: 420, damping: 22 }}
              whileTap={{ scale: 0.92 }}
              style={{ transformOrigin: right ? '100% 50%' : '0% 50%' }}
              className={cx('h-7 px-1.5 rounded-full bg-black/55 backdrop-blur-md text-white flex items-center gap-1.5 whitespace-nowrap shadow-[0_2px_8px_rgb(0_0_0/0.25)]', right ? 'pl-2.5' : 'pr-2.5')}
              aria-label={`Edit ${it.name}`}
            >
              {!right && <TagDot />}
              <span className="t-cap !font-semibold max-w-[104px] truncate">
                {showCount(it.count) ? `${it.count}× ` : ''}
                {it.name}
              </span>
              <span className="t-cap num text-white/75">{it.kcal}</span>
              {right && <TagDot />}
            </motion.button>
          </div>
        );
      })}
    </div>
  );
}

const TagDot = () => <span className="size-2 rounded-full bg-white shrink-0 ring-2 ring-white/30" />;

const fmtServing = (m: number) => ({ 0.25: '¼', 0.5: '½', 0.75: '¾', 1.25: '1¼', 1.5: '1½', 1.75: '1¾', 2.25: '2¼', 2.5: '2½', 2.75: '2¾' })[m] ?? String(m);

/** Trailing "." → ".." → "..." while something is in progress. */
function Dots() {
  const [n, setN] = useState(1);
  useEffect(() => {
    const id = setInterval(() => setN((x) => (x % 3) + 1), 420);
    return () => clearInterval(id);
  }, []);
  return (
    <span className="inline-block w-5 text-left" aria-hidden>
      {'.'.repeat(n)}
    </span>
  );
}

/** Native picker dressed as a pill (day, meal). */
function ChipSelect<T extends string>({ value, options, onChange }: { value: T; options: { v: T; l: string }[]; onChange: (v: T) => void }) {
  const cur = options.find((o) => o.v === value);
  return (
    <label className="relative h-8 pl-3 pr-2.5 rounded-full bg-card2 t-foot text-ink2 flex items-center gap-1 cursor-pointer">
      {cur?.l}
      <CaretDown size={11} weight="bold" />
      <select
        className="absolute inset-0 opacity-0 cursor-pointer"
        value={value}
        onChange={(e) => {
          sfx.tick();
          onChange(e.target.value as T);
        }}
      >
        {options.map((o) => (
          <option key={o.v} value={o.v}>
            {o.l}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Stacked macro bar with gram legend. */
function MacroBar({ p, c, f }: { p: number; c: number; f: number }) {
  const parts = [
    { l: 'Carbs', g: c, k: c * 4, col: 'var(--color-carbs)' },
    { l: 'Fat', g: f, k: f * 9, col: 'var(--color-fat)' },
    { l: 'Protein', g: p, k: p * 4, col: 'var(--color-protein)' },
  ];
  const sum = parts.reduce((a, x) => a + x.k, 0) || 1;
  return (
    <div className="mt-3">
      <div className="h-2.5 flex gap-[3px]">
        {parts.map((x, i) => (
          <motion.div key={x.l} className="h-full rounded-full" style={{ background: x.col }} initial={{ flexGrow: 0.001 }} animate={{ flexGrow: Math.max(0.001, x.k / sum) }} transition={{ type: 'spring', stiffness: 90, damping: 18, delay: 0.2 + i * 0.05 }} />
        ))}
      </div>
      <div className="grid grid-cols-3 mt-2.5">
        {parts.map((x) => (
          <div key={x.l}>
            <div className="t-cap !font-medium text-ink3 flex items-center gap-1">
              <span className="size-1.5 rounded-full" style={{ background: x.col }} />
              {x.l}
            </div>
            <div className="num t-headline">
              <Count value={x.g} />
              <span className="t-cap text-ink3 ml-0.5">g</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** The "developing" veil: a frosted layer that sweeps off the plate, top to bottom, while the AI looks. */
function FrostWipe() {
  return (
    <motion.div className="absolute inset-0 pointer-events-none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.4 } }}>
      <motion.div
        className="absolute inset-x-0 bottom-0 bg-surface/60 backdrop-blur-[6px]"
        initial={{ top: '0%' }}
        animate={{ top: ['0%', '100%'] }}
        transition={{ duration: 1.9, repeat: Infinity, repeatDelay: 0.45, ease: [0.45, 0, 0.55, 1] }}
      >
        <div className="absolute inset-x-0 -top-8 h-8 bg-gradient-to-b from-white/0 to-white/60" />
        <div className="absolute inset-x-0 top-0 h-[2px] bg-white shadow-[0_0_16px_4px_rgb(255_255_255/0.95)]" />
      </motion.div>
      {[
        [26, 30, 0.4],
        [70, 24, 1.2],
        [58, 66, 2.0],
        [30, 70, 2.8],
      ].map(([x, y, delay], i) => (
        <motion.span key={i} className="absolute" style={{ left: `${x}%`, top: `${y}%` }} initial={{ scale: 0, opacity: 0 }} animate={{ scale: [0, 1, 0], opacity: [0, 1, 0] }} transition={{ duration: 1, delay, repeat: Infinity, repeatDelay: 2.2 }}>
          <svg width="16" height="16" viewBox="0 0 24 24" className="-translate-x-1/2 -translate-y-1/2 drop-shadow-[0_0_4px_rgb(255_255_255/0.9)]">
            <path d="M12 0c.6 6.6 5.4 11.4 12 12-6.6.6-11.4 5.4-12 12-.6-6.6-5.4-11.4-12-12C6.6 11.4 11.4 6.6 12 0z" fill="white" />
          </svg>
        </motion.span>
      ))}
    </motion.div>
  );
}

export function MacroSplit({ p, c, f }: { p: number; c: number; f: number }) {
  const kp = p * 4;
  const kc = c * 4;
  const kf = f * 9;
  const sum = kp + kc + kf || 1;
  return (
    <div className="mt-4">
      <div className="h-2 rounded-full overflow-hidden flex gap-[3px]">
        {[
          { v: kp, c: 'var(--color-protein)' },
          { v: kc, c: 'var(--color-carbs)' },
          { v: kf, c: 'var(--color-fat)' },
        ].map((x, i) => (
          <motion.div key={i} className="h-full rounded-full" style={{ background: x.c }} initial={{ flexGrow: 0 }} animate={{ flexGrow: x.v / sum }} transition={{ type: 'spring', stiffness: 90, damping: 18 }} />
        ))}
      </div>
      <div className="flex justify-between t-foot text-ink3 mt-2 num">
        <span>Protein {Math.round((kp / sum) * 100)}%</span>
        <span>Carbs {Math.round((kc / sum) * 100)}%</span>
        <span>Fat {Math.round((kf / sum) * 100)}%</span>
      </div>
    </div>
  );
}

function ItemEditor({
  open,
  item,
  onClose,
  onSave,
  onDelete,
  onAsk,
  asking,
}: {
  open: boolean;
  item: FoodItem | null;
  onClose: () => void;
  onSave: (i: FoodItem) => void;
  onDelete: () => void;
  onAsk?: (text: string) => void;
  asking?: boolean;
}) {
  const [factor, setFactor] = useState(1);
  const [name, setName] = useState('');
  const [ask, setAsk] = useState('');
  useEffect(() => {
    if (item) {
      setFactor(1);
      setName(item.name);
      setAsk('');
    }
  }, [item]);
  if (!item) return <Sheet open={false} onClose={onClose}>{null}</Sheet>;
  const s = scaleItem(item, factor);
  return (
    <Sheet open={open} onClose={onClose}>
      <input value={name} onChange={(e) => setName(e.target.value)} className="t-title bg-transparent w-full outline-none mt-1" aria-label="Item name" />
      <div className="text-ink3 t-sub">{item.portion}</div>
      {showCount(item.count) && (
        <div className="flex items-center justify-between mt-5 rounded-[18px] bg-card2 p-1.5 pl-4">
          <span className="t-callout !font-semibold">Pieces</span>
          <div className="flex items-center gap-1">
            <button type="button" className="size-9 rounded-full bg-surface grid place-items-center text-ink2 disabled:opacity-40" disabled={item.count * factor <= 1} onClick={() => (sfx.tick(), setFactor((f) => Math.max(1, Math.round(item.count! * f) - 1) / item.count!))} aria-label="One fewer">
              <Minus size={14} weight="bold" />
            </button>
            <span className="w-10 text-center num t-headline">{Math.round(item.count * factor * 10) / 10}</span>
            <button type="button" className="size-9 rounded-full bg-surface grid place-items-center text-ink2" onClick={() => (sfx.tick(), setFactor((f) => (Math.round(item.count! * f) + 1) / item.count!))} aria-label="One more">
              <Plus size={14} weight="bold" />
            </button>
          </div>
        </div>
      )}
      <div className="text-center mt-6">
        <div className="text-[44px] leading-[48px] font-bold tracking-[-0.03em] num">
          {s.grams || '—'}
          <span className="t-headline text-ink3 ml-1">g</span>
        </div>
        <div className="num t-sub text-ink2 mt-2">
          {s.kcal} kcal · P {s.protein} · C {s.carbs} · F {s.fat}
        </div>
      </div>
      <input
        type="range"
        min={0.1}
        max={3}
        step={0.05}
        value={factor}
        onChange={(e) => {
          const v = parseFloat(e.target.value);
          if (Math.round(v * 10) !== Math.round(factor * 10)) sfx.tick();
          setFactor(v);
        }}
        className="w-full mt-6 accent-[var(--color-brand)] h-10"
        aria-label="Portion size"
      />
      <div className="flex justify-between t-cap !font-medium text-ink3 num -mt-1">
        <span>0.1×</span>
        <span>{factor.toFixed(2)}×</span>
        <span>3×</span>
      </div>
      {onAsk && (
        <div className="mt-5 flex gap-2">
          <input className={cx(inputCls, 'h-11 text-[16px]')} placeholder="Ask AI, e.g. ‘it was fried’" value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && ask.trim() && onAsk(ask)} />
          <Button variant="secondary" size="sm" className="!h-11 shrink-0" loading={asking} disabled={!ask.trim()} onClick={() => onAsk(ask)} icon={!asking ? <Sparkle size={15} weight="fill" /> : undefined}>
            Ask
          </Button>
        </div>
      )}
      <div className="flex gap-2 mt-6 mb-2">
        <Button variant="danger" onClick={() => (sfx.tick(), onDelete())} icon={<X size={16} />}>
          Remove
        </Button>
        <Button className="flex-1" onClick={() => (sfx.pop(), onSave({ ...s, name: name.trim() || item.name }))}>
          Update
        </Button>
      </div>
    </Sheet>
  );
}

function AddItem({ onAdd }: { onAdd: (i: FoodItem) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const add = async () => {
    setBusy(true);
    try {
      const r = await api<AIFood>('/ai/food', { body: { note: text } });
      r.items.forEach(onAdd);
      sfx.pop();
      setText('');
      setOpen(false);
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'err' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" onClick={() => (sfx.tap(), setOpen(true))} className="w-full flex items-center gap-3 py-3 text-left t-callout !font-semibold text-brand2">
        <Plus size={15} weight="bold" /> Add new ingredient
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Add item">
        <input autoFocus className={inputCls} placeholder="e.g. 1 tbsp olive oil, a glass of milk" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && text.trim() && add()} />
        <Button size="lg" className="w-full mt-4 mb-2" loading={busy} disabled={!text.trim()} onClick={add} icon={<Sparkle size={17} weight="fill" />}>
          Add with AI
        </Button>
      </Sheet>
    </>
  );
}
