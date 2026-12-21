import { Barbell, CaretDown, CaretUp, Microphone, Moon, Plant, Sparkle } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { api } from '../lib/api';
import { useDerived } from '../lib/derived';
import { flexSuggestion, historyText } from '../lib/flex';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import type { NextWorkoutAI } from '../lib/types';
import { Button, cx, useToast } from './ui';

/** "3 × 7+ reps" → "3×7+", "3 × 8 @ 62.5 kg" → "3×8 @ 62.5kg" — keeps rows to one line. */
const shorthand = (t: string) => t.replace(/ × /g, '×').replace(/ reps$/, '').replace(/ kg$/, 'kg');

/** "Next up" for freestyle training: pattern-based suggestion + optional AI-planned session. */
export function FlexCard({ onLog }: { onLog: () => void }) {
  const workouts = useStore((s) => s.workouts);
  const nextAI = useStore((s) => s.nextWorkout);
  const d = useDerived();
  const toast = useToast();
  const restToday = useStore((s) => !!s.daily[d.t]?.rest);
  const sug = useMemo(() => flexSuggestion(workouts, d.t, restToday), [workouts, d.t, restToday]);
  const latest = [...workouts].filter((w) => !w.skipped).sort((a, b) => a.date.localeCompare(b.date) || a.startedAt - b.startedAt).pop();
  const ai = nextAI && latest && nextAI.basedOn === latest.id ? nextAI : null;
  const [loading, setLoading] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const doneToday = workouts.filter((w) => w.date === d.t && !w.skipped);

  const planWithAI = async () => {
    setLoading(true);
    try {
      const s = getState();
      const p = s.profile!;
      const r = await api<Omit<NextWorkoutAI, 'date' | 'basedOn'>>('/ai/next-workout', {
        body: {
          history: historyText(s.workouts),
          suggestion: `${sug.kind === 'rest' ? 'Suggests rest. ' : ''}Next: ${sug.title}. ${sug.why}${sug.pattern ? ` Pattern: ${sug.pattern}.` : ''}`,
          profile: `${p.sex}, ${p.age}y, ${p.experience}, on a fat-loss cut, ${p.equipment}, limitations: ${p.limitations.join(', ') || 'none'}`,
        },
      });
      actions.setNextWorkout({ ...r, date: d.t, basedOn: latest?.id ?? '' });
      sfx.scanned();
    } catch (e) {
      sfx.error();
      toast({ text: (e as Error).message, tone: 'err' });
    } finally {
      setLoading(false);
    }
  };

  const Icon = sug.kind === 'rest' ? Plant : Barbell;
  const list = ai
    ? ai.exercises.map((e) => ({ name: e.name, last: '', line: `${e.sets} × ${e.reps}${e.weight ? ` · ${e.weight}` : ''}` }))
    : sug.exercises.map((e) => ({ name: e.name, last: e.last.map((s) => (s.w ? `${s.w}×${s.r}` : `${s.r}`)).join(','), line: shorthand(e.target) }));
  // Once today is done (or resting), the next session is reference material — keep it folded.
  const folded = (doneToday.length > 0 || restToday) && !showAll;
  const shown = showAll ? list : list.slice(0, 3);
  const label = restToday ? 'Rest day' : doneToday.length ? (sug.when === 'tomorrow' ? 'Up next tomorrow' : 'Up next') : sug.when === 'today' ? 'Suggested today' : 'Up next';
  // A short reason chip instead of a sentence; the full reasoning lives on the Train tab.
  const rested = sug.groups.length ? Math.min(...sug.groups.map((g) => sug.daysSince[g] ?? 30)) : null;
  const chip = ai ? 'AI plan' : sug.kind === 'rest' ? 'Recovery' : rested != null && rested >= 2 ? `Rested ${rested}d` : null;

  return (
    <div className="card p-5">
      <div className="flex items-center gap-2.5">
        <span className={cx('size-8 rounded-full grid place-items-center shrink-0', sug.kind === 'rest' || restToday ? 'bg-mint-soft text-good' : 'bg-ember-soft text-ember2')}>
          <Icon size={17} weight="fill" />
        </span>
        <span className="t-callout text-ink2 flex-1 min-w-0 truncate">{label}</span>
        {chip && <span className={cx('h-7 px-2.5 rounded-full t-cap grid place-items-center shrink-0', ai ? 'bg-brand-soft text-brand2' : 'bg-card2 text-ink2')}>{chip}</span>}
      </div>
      <div className="t-title mt-3">{ai?.title ?? sug.title}</div>
      {restToday && (
        <div className="mt-3 rounded-2xl bg-mint-soft px-3.5 h-11 flex items-center gap-2 t-sub">
          <Plant size={16} weight="fill" className="text-good shrink-0" />
          <span className="flex-1">Resting today</span>
          <button type="button" className="text-brand2 font-semibold h-9 px-1" onClick={() => (sfx.tick(), actions.patchDaily(d.t, { rest: false }))}>
            Undo
          </button>
        </div>
      )}

      {list.length > 0 &&
        (folded ? (
          <button type="button" onClick={() => (sfx.tap(), setShowAll(true))} className="mt-4 w-full rounded-2xl bg-card2 px-4 h-12 flex items-center gap-2 t-sub text-ink3">
            <span className="text-ink font-semibold shrink-0">{list.length} exercises</span>
            <span className="truncate flex-1 text-left">{list.map((e) => e.name).join(' · ')}</span>
            <CaretDown size={13} className="shrink-0" />
          </button>
        ) : (
          <div className="mt-4 divide-y divide-line">
            {shown.map((e) => (
              <div key={e.name} className="py-3 flex items-baseline gap-3">
                <span className="t-callout flex-1 min-w-0 truncate">{e.name}</span>
                <span className="num t-callout !font-semibold text-ink shrink-0">{e.line}</span>
              </div>
            ))}
            {list.length > shown.length && (
              <button type="button" onClick={() => (sfx.tap(), setShowAll(true))} className="w-full h-11 t-foot text-ink3 flex items-center justify-center gap-1">
                {list.length - shown.length} more <CaretDown size={12} />
              </button>
            )}
            {showAll && (list.length > 3 || doneToday.length > 0 || restToday) && (
              <button type="button" onClick={() => (sfx.tap(), setShowAll(false))} className="w-full h-11 t-foot text-ink3 flex items-center justify-center gap-1">
                Show less <CaretUp size={12} />
              </button>
            )}
          </div>
        ))}

      <div className="flex gap-2 mt-4">
        <Button className="flex-1 min-w-0" onClick={onLog} icon={doneToday.length || restToday ? <Microphone size={17} weight="fill" /> : undefined}>
          {doneToday.length ? 'Log more' : 'Log workout'}
        </Button>
        {sug.kind !== 'start' && (
          <Button variant="secondary" className="!px-0 w-12" loading={loading} onClick={planWithAI} aria-label={ai ? 'Re-plan with AI' : 'Plan with AI'} icon={!loading ? <Sparkle size={19} weight="fill" className="text-brand" /> : undefined} />
        )}
        {!doneToday.length && !restToday && (
          <Button
            variant="secondary"
            className="!px-0 w-12"
            aria-label="Rest today"
            onClick={() => {
              sfx.toggle();
              actions.patchDaily(d.t, { rest: true });
              toast({ text: 'Rest day logged', tone: 'info', action: { label: 'Undo', run: () => actions.patchDaily(d.t, { rest: false }) } });
            }}
            icon={<Moon size={19} />}
          />
        )}
      </div>
    </div>
  );
}
