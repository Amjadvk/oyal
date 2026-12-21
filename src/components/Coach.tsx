import { ArrowUp, CaretDown, Trash } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { react } from '../companion/bus';
import { Companion } from '../companion/Companion';
import type { Mood } from '../companion/moods';
import { api } from '../lib/api';
import { aiContext, useDerived } from '../lib/derived';
import { sfx } from '../lib/sound';
import { actions, getState, useStore } from '../lib/store';
import type { ChatTurn } from '../lib/types';
import { cx } from './ui';

const STALE_MS = 15 * 60 * 1000;

const SUGGESTIONS: { label: string; prompt: string }[] = [
  { label: 'Dinner ideas', prompt: 'What should I eat for dinner with what I have left today?' },
  { label: 'Why no weight loss?', prompt: 'Why is my weight not dropping this week?' },
  { label: 'Protein snacks', prompt: 'Give me 3 high-protein snacks under 200 kcal' },
  { label: 'Sore today', prompt: "I'm sore and tired — how should I adjust today?" },
  { label: 'Late cravings', prompt: 'How do I stop late-night cravings?' },
];

// Replies that push back get a worried face instead of a cheerful one.
const PUSHBACK = /\b(won't|wouldn't|stall|exceed|over your|over target|too (much|many|late)|avoid|not ideal|problem|risk|skip(ped)?|cost you|slow(s|ing)? (your|down))\b/i;

/** Full-screen chat with Oyo: the live companion fills the top 30%, the conversation sits below. */
export function Coach({ open, onClose, initial }: { open: boolean; onClose: () => void; initial?: string }) {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // Hardware/gesture back closes it, like a sheet.
  useEffect(() => {
    if (!open) return;
    const marker = { sheet: Math.random() };
    history.pushState(marker, '');
    const onPop = () => {
      if (history.state?.sheet !== marker.sheet) closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    document.documentElement.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('popstate', onPop);
      document.documentElement.style.overflow = '';
      if (history.state?.sheet === marker.sheet) history.back();
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Chat with Oyo"
          className="fixed inset-0 z-50 bg-bg flex flex-col"
          initial={{ opacity: 0, y: 40 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 40, transition: { duration: 0.2 } }}
          transition={{ type: 'spring', stiffness: 320, damping: 32 }}
        >
          <CoachBody onClose={onClose} initial={initial} />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function CoachBody({ onClose, initial }: { onClose: () => void; initial?: string }) {
  const chat = useStore((s) => s.chat);
  const d = useDerived();
  const [text, setText] = useState('');
  const [focused, setFocused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [talkUntil, setTalkUntil] = useState(0);
  const [err, setErr] = useState('');
  const endRef = useRef<HTMLDivElement>(null);
  const sentInitial = useRef<string | undefined>(undefined);

  // A conversation goes stale after 15 quiet minutes — start fresh.
  useEffect(() => {
    const last = getState().chat.at(-1);
    if (last && Date.now() - last.at > STALE_MS) actions.setChat([]);
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.length, busy]);

  useEffect(() => {
    if (initial && sentInitial.current !== initial) {
      sentInitial.current = initial;
      void send(initial);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  // Clear the talking state once the "speech" is over.
  useEffect(() => {
    if (!talkUntil) return;
    const id = setTimeout(() => setTalkUntil(0), Math.max(0, talkUntil - Date.now()));
    return () => clearTimeout(id);
  }, [talkUntil]);

  const mood: Mood = busy ? 'thinking' : talkUntil ? 'talking' : focused && text.trim() ? 'listening' : 'idle';

  async function send(msg: string) {
    const m = msg.trim();
    if (!m || busy) return;
    setErr('');
    setText('');
    sfx.tap();
    const history: ChatTurn[] = [...getState().chat, { role: 'user', text: m, at: Date.now() }];
    actions.setChat(history);
    setBusy(true);
    try {
      const r = await api<{ text: string }>('/ai/chat', { body: { messages: history.map(({ role, text }) => ({ role, text })), context: aiContext(getState(), d) } });
      actions.setChat([...history, { role: 'assistant', text: r.text, at: Date.now() }]);
      sfx.scanned();
      const speak = Math.min(4500, Math.max(1200, r.text.length * 28));
      setTalkUntil(Date.now() + speak);
      setTimeout(() => react(PUSHBACK.test(r.text) ? 'concerned' : 'happy', 2200), speak);
    } catch (e) {
      sfx.error();
      setErr((e as Error).message);
      react('sad', 2500);
    } finally {
      setBusy(false);
    }
  }

  const status = busy ? 'Thinking…' : chat.length ? '' : 'Ask me anything';

  return (
    <>
      <header className="pt-safe px-3 flex items-center justify-between relative z-10">
        <button type="button" onClick={onClose} aria-label="Close" className="size-11 rounded-full grid place-items-center text-ink2 active:bg-card2">
          <CaretDown size={22} weight="bold" />
        </button>
        <span className="t-headline">Oyo</span>
        {chat.length > 0 ? (
          <button type="button" aria-label="Clear chat" onClick={() => confirm('Clear the conversation?') && actions.setChat([])} className="size-11 rounded-full grid place-items-center text-ink3 active:bg-card2">
            <Trash size={19} />
          </button>
        ) : (
          <span className="size-11" />
        )}
      </header>

      {/* Companion stage — about 30% of the screen. */}
      <div className="relative shrink-0 h-[28dvh] -mt-2">
        <div className="absolute inset-0 coach-glow" />
        <Companion mood={mood} className="absolute inset-x-0 top-0 bottom-3" />
        <AnimatePresence mode="wait">
          {status && (
            <motion.p key={status} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute inset-x-0 bottom-0 text-center t-sub text-ink3">
              {status}
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 pt-4">
        <div className="space-y-2.5 pb-4">
          <AnimatePresence initial={false}>
            {chat.map((m, i) => (
              <motion.div
                key={m.at + i}
                initial={{ opacity: 0, y: 14, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 30 }}
                style={{ transformOrigin: m.role === 'user' ? '100% 100%' : '0% 0%' }}
                className={cx('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                <div className={cx('max-w-[86%] rounded-[22px] px-4 py-2.5 t-callout', m.role === 'user' ? 'bg-ink text-on-ink rounded-br-md' : 'bg-card rounded-tl-md')}>
                  {m.role === 'assistant' ? <Rich text={m.text} /> : m.text}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
          {busy && (
            <div className="flex">
              <div className="rounded-[22px] rounded-tl-md bg-card px-4 py-3.5 flex gap-1.5">
                {[0, 1, 2].map((i) => (
                  <motion.span key={i} className="size-2 rounded-full bg-brand" animate={{ y: [0, -5, 0], opacity: [0.4, 1, 0.4] }} transition={{ repeat: Infinity, duration: 0.9, delay: i * 0.15 }} />
                ))}
              </div>
            </div>
          )}
          {err && <div className="text-warn t-sub px-1">{err}</div>}
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 px-4 pt-2 pb-safe bg-bg">
        {chat.length === 0 && !busy && (
          <div className="-mx-4 px-4 pb-2.5 flex gap-2 overflow-x-auto no-scrollbar">
            {SUGGESTIONS.map((s, i) => (
              <motion.button
                key={s.label}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.04 }}
                onClick={() => send(s.prompt)}
                className="shrink-0 h-9 px-3.5 rounded-full bg-card t-sub !font-medium text-ink2 active:bg-card2"
              >
                {s.label}
              </motion.button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
          className="flex items-end gap-2 rounded-[26px] bg-card p-1.5 pl-4 shadow-[var(--shadow-card)]"
        >
          <textarea
            rows={1}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send(text);
              }
            }}
            placeholder="Message Oyo"
            className="flex-1 bg-transparent outline-none resize-none py-2.5 text-[16px] max-h-32"
          />
          <motion.button whileTap={{ scale: 0.9 }} type="submit" disabled={!text.trim() || busy} className="size-10 rounded-full bg-ink text-on-ink grid place-items-center disabled:opacity-25" aria-label="Send">
            <ArrowUp size={18} weight="bold" />
          </motion.button>
        </form>
      </div>
    </>
  );
}

/** Minimal markdown: **bold** and "- " bullets. */
function Rich({ text }: { text: string }) {
  const lines = text.split('\n');
  const out: ReactNode[] = [];
  let list: string[] = [];
  const flushList = () => {
    if (list.length) {
      out.push(
        <ul key={out.length} className="space-y-1 my-1.5">
          {list.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-[9px] size-1 rounded-full bg-brand shrink-0" />
              <span>{bold(l)}</span>
            </li>
          ))}
        </ul>,
      );
      list = [];
    }
  };
  lines.forEach((l) => {
    const m = l.match(/^\s*(?:[-*•]|\d+\.)\s+(.*)/);
    if (m) list.push(m[1]);
    else {
      flushList();
      if (l.trim()) out.push(<p key={out.length} className="my-1 first:mt-0 last:mb-0">{bold(l.replace(/^#+\s*/, ''))}</p>);
    }
  });
  flushList();
  return <>{out}</>;
}

function bold(s: string) {
  const parts = s.split(/\*\*(.+?)\*\*/g);
  return parts.map((p, i) => (i % 2 ? <strong key={i} className="font-semibold text-ink">{p}</strong> : <Fragment key={i}>{p}</Fragment>));
}
