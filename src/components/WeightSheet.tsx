import { Check } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { kgToLb, lbToKg, wUnit } from '../lib/calc';
import { addDays, relDay, today } from '../lib/date';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import { Ruler } from './Ruler';
import { Button, Sheet, cx, useToast } from './ui';

export function WeightSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const units = useStore((s) => s.profile?.units ?? 'metric');
  const toast = useToast();
  const [date, setDate] = useState(today());
  const [val, setVal] = useState(80);
  const [range, setRange] = useState<[number, number]>([40, 120]);

  useEffect(() => {
    if (!open) return;
    const s = getState();
    const d = today();
    setDate(d);
    const existing = s.weights.find((w) => w.date === d);
    const last = existing ?? s.weights[s.weights.length - 1];
    const kg = last?.kg ?? s.profile?.startWeightKg ?? 80;
    const v = units === 'imperial' ? Math.round(kgToLb(kg) * 10) / 10 : kg;
    setVal(v);
    setRange([Math.max(25, Math.floor(v - 30)), Math.ceil(v + 30)]);
  }, [open, units]);

  const prev = useStore((s) => {
    const before = s.weights.filter((w) => w.date < date);
    return before[before.length - 1];
  });
  const prevV = prev ? (units === 'imperial' ? kgToLb(prev.kg) : prev.kg) : null;
  const delta = prevV !== null ? val - prevV : null;

  const save = () => {
    const kg = units === 'imperial' ? lbToKg(val) : val;
    actions.logWeight(date, kg);
    sfx.success();
    toast({ text: `Logged ${val.toFixed(1)} ${wUnit(units)} for ${relDay(date).toLowerCase()}` });
    onClose();
  };

  return (
    <Sheet open={open} onClose={onClose} title="Weigh-in">
      <div className="flex gap-1.5 -mt-1">
        {[0, -1, -2].map((n) => {
          const d = addDays(today(), n);
          return (
            <button key={n} type="button" onClick={() => (sfx.tick(), setDate(d))} className={cx('h-9 px-3.5 rounded-full border text-[15px]', date === d ? 'bg-ink text-on-ink border-ink' : 'border-transparent bg-card2 text-ink2')}>
              {relDay(d)}
            </button>
          );
        })}
      </div>
      <div className="flex flex-col items-center mt-4">
        <div className="text-[52px] leading-[56px] font-bold tracking-[-0.03em] num mt-1">
          {val.toFixed(1)}
          <span className="text-[20px] text-ink3 ml-1.5 font-medium">{wUnit(units)}</span>
        </div>
        <div className="h-6 mt-1 text-[15px] font-semibold num">
          {delta !== null && Math.abs(delta) >= 0.05 && (
            <span className={delta < 0 ? 'text-good' : 'text-warn'}>
              {delta < 0 ? '▼' : '▲'} {Math.abs(delta).toFixed(1)} vs last
            </span>
          )}
        </div>
      </div>
      <div className="mt-4 -mx-5">{open && <Ruler key={range.join('-')} value={val} min={range[0]} max={range[1]} onChange={setVal} />}</div>
      <p className="t-foot !font-normal text-ink3 text-center mt-2">Daily swings are normal. We track the trend.</p>
      <Button size="lg" className="w-full mt-6 mb-2" onClick={save} icon={<Check size={19} weight="bold" />}>
        Save weight
      </Button>
    </Sheet>
  );
}
