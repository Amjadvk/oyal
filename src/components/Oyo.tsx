import { motion } from 'motion/react';
import { OyoStill } from '../companion/Still';
import type { Mood } from '../companion/moods';
import { cx } from './ui';

export type Pose =
  | 'wave'
  | 'camera'
  | 'salad'
  | 'lift'
  | 'run'
  | 'sleep'
  | 'water'
  | 'scale'
  | 'celebrate'
  | 'think'
  | 'trophy'
  | 'zen'
  | 'streak'
  | 'oops'
  | 'heart'
  | 'peek'
  | 'peekhead';

const MOOD: Record<Pose, Mood> = {
  wave: 'happy',
  camera: 'idle',
  salad: 'happy',
  lift: 'excited',
  run: 'excited',
  sleep: 'sleepy',
  water: 'happy',
  scale: 'idle',
  celebrate: 'excited',
  think: 'thinking',
  trophy: 'excited',
  zen: 'idle',
  streak: 'happy',
  oops: 'concerned',
  heart: 'happy',
  peek: 'idle',
  peekhead: 'idle',
};

/** Oyo, the jelly companion, as a still (SVG). The live 3D one is `<Companion>` in src/companion. */
export function Oyo({ pose, size = 96, className, float, pop = true, delay = 0 }: { pose: Pose; size?: number; className?: string; float?: boolean; pop?: boolean; delay?: number }) {
  const img = <OyoStill mood={MOOD[pose]} size={size} className={cx('select-none pointer-events-none', float && 'float')} />;
  if (!pop) return <span className={cx('inline-block shrink-0', className)}>{img}</span>;
  return (
    <motion.span
      className={cx('inline-block shrink-0', className)}
      initial={{ scale: 0.6, opacity: 0, y: 10 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 13, delay }}
      aria-hidden
    >
      {img}
    </motion.span>
  );
}

/** Round avatar: Oyo's face filling a soft circle. */
export function OyoAvatar({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <span className={cx('relative block rounded-full overflow-hidden shrink-0 bg-card2', className)} style={{ width: size, height: size }}>
      <OyoStill mood="idle" size={size * 1.25} shadow={false} className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[44%]" />
    </span>
  );
}
