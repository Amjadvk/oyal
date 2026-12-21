import { Check } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { mealForNow } from '../lib/calc';
import { today } from '../lib/date';
import { sfx } from '../lib/sound';
import { actions } from '../lib/store';
import { Button, Sheet, cx, inputCls, useToast } from './ui';

export function QuickAdd({ open, onClose, date }: { open: boolean; onClose: () => void; date?: string }) {
  const [name, setName] = useState('');
  const [v, setV] = useState({ kcal: '', protein: '', carbs: '', fat: '' });
  const toast = useToast();
  useEffect(() => {
    if (open) {
      setName('');
      setV({ kcal: '', protein: '', carbs: '', fat: '' });
    }
  }, [open]);
  const n = (s: string) => Math.max(0, parseFloat(s) || 0);
  const autoKcal = Math.round(n(v.protein) * 4 + n(v.carbs) * 4 + n(v.fat) * 9);
  const kcal = n(v.kcal) || autoKcal;
  const save = () => {
    actions.saveFood({
      id: crypto.randomUUID(),
      date: date ?? today(),
      time: Date.now(),
      meal: mealForNow(),
      title: name.trim() || 'Quick add',
      source: 'manual',
      items: [{ name: name.trim() || 'Quick add', portion: '1 serving', grams: 0, kcal, protein: n(v.protein), carbs: n(v.carbs), fat: n(v.fat), fiber: 0, sugar: 0 }],
    });
    sfx.pop();
    toast({ text: `${kcal} kcal added` });
    onClose();
  };
  const fields: { k: keyof typeof v; l: string; c: string }[] = [
    { k: 'protein', l: 'Protein g', c: 'text-protein' },
    { k: 'carbs', l: 'Carbs g', c: 'text-carbs' },
    { k: 'fat', l: 'Fat g', c: 'text-fat' },
  ];
  return (
    <Sheet open={open} onClose={onClose} title="Quick add">
      <p className="text-ink3 text-[15px] -mt-1 mb-4">Know the numbers from a label? Skip the AI.</p>
      <input className={inputCls} placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="mt-3">
        <input
          className={cx(inputCls, 'text-[28px] h-16 num')}
          inputMode="decimal"
          placeholder={autoKcal ? `${autoKcal} kcal` : 'kcal'}
          value={v.kcal}
          onChange={(e) => setV({ ...v, kcal: e.target.value })}
          aria-label="Calories"
        />
      </div>
      <div className="grid grid-cols-3 gap-2 mt-3">
        {fields.map((f) => (
          <label key={f.k} className="block">
            <span className={cx('text-[12px] block mb-1.5', f.c)}>{f.l}</span>
            <input className={cx(inputCls, 'num')} inputMode="decimal" placeholder="0" value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} />
          </label>
        ))}
      </div>
      <Button size="lg" className="w-full mt-6 mb-2" disabled={!kcal} onClick={save} icon={<Check size={18} weight="bold" />}>
        Add {kcal ? `${kcal} kcal` : ''}
      </Button>
    </Sheet>
  );
}
