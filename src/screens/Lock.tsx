import { Backspace } from '@phosphor-icons/react';
import { motion, useAnimationControls } from 'motion/react';
import { useEffect, useState } from 'react';
import { api, auth } from '../lib/api';
import { sfx, unlockAudio } from '../lib/sound';
import { Oyo } from '../components/Oyo';
import { cx } from '../components/ui';

const LEN = 6;

export function Lock({ initialized, onUnlocked }: { initialized: boolean; onUnlocked: () => void }) {
  const [code, setCode] = useState('');
  const [first, setFirst] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const shake = useAnimationControls();

  const mode = initialized ? 'login' : first ? 'confirm' : 'create';
  const title = mode === 'login' ? 'Welcome back' : mode === 'create' ? 'Set a passcode' : 'Confirm passcode';
  const sub = mode === 'login' ? 'Enter your passcode' : mode === 'create' ? 'Six digits. Keeps your data private on the web.' : 'One more time';

  const fail = async (msg: string) => {
    sfx.error();
    setErr(msg);
    await shake.start({ x: [0, -14, 12, -8, 6, 0], transition: { duration: 0.42 } });
    setCode('');
  };

  useEffect(() => {
    if (code.length !== LEN || busy) return;
    (async () => {
      if (mode === 'create') {
        setFirst(code);
        setCode('');
        sfx.toggle();
        return;
      }
      if (mode === 'confirm' && code !== first) {
        setFirst(null);
        return fail("Didn't match — start again");
      }
      setBusy(true);
      try {
        const r = await api<{ token: string }>(mode === 'login' ? '/auth/login' : '/auth/setup', { body: { passcode: code } });
        auth.set(r.token);
        sfx.success();
        onUnlocked();
      } catch (e) {
        await fail((e as Error).message);
      } finally {
        setBusy(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const press = (k: string) => {
    unlockAudio();
    setErr('');
    if (k === 'del') {
      sfx.tick();
      setCode((c) => c.slice(0, -1));
    } else if (code.length < LEN) {
      sfx.tap();
      setCode((c) => c + k);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) press(e.key);
      if (e.key === 'Backspace') press('del');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const pose = err ? 'oops' : busy ? 'think' : mode === 'login' ? 'wave' : 'peek';

  return (
    <div className="min-h-dvh relative overflow-hidden flex flex-col">
      <div className="relative flex-1 flex flex-col px-6 pt-safe pb-safe max-w-[440px] w-full mx-auto">
        <div className="flex-1 grid place-items-center min-h-[180px] my-4">
          <motion.div key={pose} initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
            <Oyo pose={pose} size={150} float pop={false} />
          </motion.div>
        </div>
        <div className="text-center">
          <motion.h1 key={title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="t-large">
            {title}
          </motion.h1>
          <p className="t-sub text-ink3 mt-1">{sub}</p>
          <motion.div animate={shake} className="flex justify-center gap-3.5 mt-6">
            {Array.from({ length: LEN }).map((_, i) => (
              <motion.span
                key={i}
                className={cx('size-3.5 rounded-full transition-colors', i < code.length ? 'bg-brand' : 'bg-card3')}
                animate={i < code.length ? { scale: [1, 1.4, 1] } : { scale: 1 }}
                transition={{ duration: 0.22 }}
              />
            ))}
          </motion.div>
          <div className="h-6 mt-2 text-warn t-sub">{err}</div>
        </div>
        <div className="grid grid-cols-3 gap-y-3 mt-2 mb-4 px-4">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k, i) =>
            k === '' ? (
              <span key={i} />
            ) : (
              <motion.button
                key={k}
                type="button"
                whileTap={{ scale: 0.9, backgroundColor: 'var(--color-brand-soft)' }}
                onClick={() => press(k)}
                disabled={busy}
                className={cx('size-[76px] mx-auto rounded-full grid place-items-center text-[28px] font-medium', k === 'del' ? 'text-ink2' : 'bg-card')}
                aria-label={k === 'del' ? 'Delete' : k}
              >
                {k === 'del' ? <Backspace size={26} /> : k}
              </motion.button>
            ),
          )}
        </div>
      </div>
    </div>
  );
}
