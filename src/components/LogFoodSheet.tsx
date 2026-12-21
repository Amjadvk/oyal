import { Camera, ImageSquare, Microphone, NotePencil, Sparkle } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { ReactNode } from 'react';
import { sfx } from '../lib/sound';
import { Sheet } from './ui';

/** The camera button's chooser: camera, gallery, describe, quick add, or ideas. */
export function LogFoodSheet({
  open,
  onClose,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  onPick: (k: 'camera' | 'library' | 'text' | 'quick' | 'suggest') => void;
}) {
  const pick = (k: Parameters<typeof onPick>[0]) => {
    sfx.tap();
    onPick(k);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Log food">
      <div className="grid grid-cols-2 gap-2.5 pb-3">
        <Big hl icon={<Camera size={28} weight="fill" />} label="Take photo" hint="AI reads your plate" onClick={() => pick('camera')} />
        <Big icon={<ImageSquare size={28} weight="fill" className="text-sky" />} label="From gallery" hint="Pick a saved photo" onClick={() => pick('library')} />
        <Small icon={<Microphone size={20} weight="fill" />} label="Say or type it" onClick={() => pick('text')} />
        <Small icon={<NotePencil size={20} />} label="Quick add" onClick={() => pick('quick')} />
        <Small wide icon={<Sparkle size={20} weight="fill" className="text-amber-ink" />} label="What should I eat?" onClick={() => pick('suggest')} />
      </div>
    </Sheet>
  );
}

function Big({ icon, label, hint, onClick, hl }: { icon: ReactNode; label: string; hint: string; onClick: () => void; hl?: boolean }) {
  return (
    <motion.button
      type="button"
      whileTap={{ scale: 0.95 }}
      onClick={onClick}
      className={hl ? 'h-36 rounded-[26px] bg-ink text-on-ink flex flex-col items-start justify-end p-4 text-left' : 'h-36 rounded-[26px] bg-card2 flex flex-col items-start justify-end p-4 text-left'}
    >
      <span className="mb-auto">{icon}</span>
      <span className="text-[16px] font-semibold">{label}</span>
      <span className={hl ? 'text-[13px] opacity-70' : 'text-[13px] text-ink3'}>{hint}</span>
    </motion.button>
  );
}

function Small({ icon, label, onClick, wide }: { icon: ReactNode; label: string; onClick: () => void; wide?: boolean }) {
  return (
    <motion.button type="button" whileTap={{ scale: 0.96 }} onClick={onClick} className={`h-14 rounded-[20px] bg-card2 flex items-center gap-3 px-4 text-[15px] font-semibold ${wide ? 'col-span-2' : ''}`}>
      <span className="text-brand">{icon}</span>
      {label}
    </motion.button>
  );
}
