import { Barbell, Check, Drop, Egg, Footprints, ForkKnife, Scales, type Icon } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef } from 'react';
import { react } from '../companion/bus';
import { useDerived } from '../lib/derived';
import type { Quest, QuestId } from '../lib/game';
import { cx } from './ui';

export const QUEST_ICON: Record<QuestId, Icon> = { meals: ForkKnife, protein: Egg, water: Drop, move: Barbell, steps: Footprints, weigh: Scales };
const QUEST_SHORT: Record<QuestId, string> = { meals: 'Meals', protein: 'Protein', water: 'Water', move: 'Move', steps: 'Steps', weigh: 'Weigh' };

/* ───────── Quest ring ───────── */

export function QuestRing({ q, size = 44 }: { q: Quest; size?: number }) {
  const I = QUEST_ICON[q.id];
  const stroke = 3.5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <span className="relative grid place-items-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill={q.done ? q.color : q.soft} stroke={q.done ? q.color : 'transparent'} strokeWidth={stroke} />
        {!q.done && q.progress > 0 && (
          <motion.circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={q.color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            initial={{ strokeDashoffset: c }}
            animate={{ strokeDashoffset: c * (1 - q.progress) }}
            transition={{ type: 'spring', stiffness: 70, damping: 18 }}
          />
        )}
      </svg>
      <AnimatePresence mode="wait" initial={false}>
        {q.done ? (
          <motion.span key="done" initial={{ scale: 0, rotate: -40 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 16 }} className="relative text-white">
            <Check size={size * 0.42} weight="bold" />
          </motion.span>
        ) : (
          <motion.span key="todo" className="relative" style={{ color: q.color }}>
            <I size={size * 0.44} weight="fill" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}

/* ───────── Daily goals ───────── */

/** Today's goals as rings. No XP, levels or badges (cut on 2026-12-17). Weighing lives on Body, so it is not a goal here. */
export function DailyGoals() {
  const g = useDerived().game;
  const quests = (g?.quests ?? []).filter((q) => q.id !== 'weigh');
  const done = quests.filter((q) => q.done).length;
  const all = quests.length > 0 && done === quests.length;
  const was = useRef<boolean | null>(null);
  // Oyo cheers once when the last goal of the day closes (not on load).
  useEffect(() => {
    if (was.current === false && all) react('excited', 3000);
    was.current = all;
  }, [all]);
  if (!g) return null;
  return (
    <div className="card p-5">
      <div className="flex items-baseline justify-between">
        <span className="t-headline">Daily goals</span>
        <span className="t-foot text-ink3 num">
          {done}/{quests.length}
        </span>
      </div>
      <div className="grid gap-1 mt-4" style={{ gridTemplateColumns: `repeat(${quests.length}, minmax(0, 1fr))` }}>
        {quests.map((q, i) => (
          <motion.div key={q.id} className="flex flex-col items-center gap-1.5" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 + i * 0.04 }}>
            <QuestRing q={q} size={44} />
            <span className={cx('t-cap', q.done ? 'text-ink' : 'text-ink3')}>{QUEST_SHORT[q.id]}</span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}

/* ───────── Confetti ───────── */

const CONFETTI = ['#5b6bff', '#ff8a5c', '#f5b43d', '#3ec28f', '#4aa8f7', '#f27ea9'];

export function Confetti({ fire, count = 46 }: { fire: number; count?: number }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => {
        const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
        const dist = 120 + Math.random() * 160;
        return {
          i,
          color: CONFETTI[i % CONFETTI.length],
          x: Math.cos(a) * dist,
          y: Math.sin(a) * dist * 0.7 - 80,
          fall: 220 + Math.random() * 200,
          rot: (Math.random() - 0.5) * 720,
          w: Math.random() > 0.5 ? 8 : 6,
          h: Math.random() > 0.5 ? 14 : 6,
          round: Math.random() > 0.6,
          delay: Math.random() * 0.12,
        };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [fire, count],
  );
  if (!fire) return null;
  return (
    <span key={fire} className="pointer-events-none absolute inset-0 grid place-items-center overflow-visible" aria-hidden>
      {pieces.map((p) => (
        <motion.span
          key={p.i}
          className="absolute"
          style={{ width: p.w, height: p.h, background: p.color, borderRadius: p.round ? 999 : 2 }}
          initial={{ x: 0, y: 0, opacity: 1, rotate: 0, scale: 0.6 }}
          animate={{ x: [0, p.x, p.x * 1.1], y: [0, p.y, p.y + p.fall], opacity: [1, 1, 0], rotate: p.rot, scale: 1 }}
          transition={{ duration: 1.8, delay: p.delay, times: [0, 0.35, 1], ease: ['easeOut', 'easeIn'] }}
        />
      ))}
    </span>
  );
}
