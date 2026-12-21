import { AppleLogo, CaretDown, Check, CheckCircle, Copy, DownloadSimple, Heart, Lightning, Play, Warning } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState, type ReactNode } from 'react';
import { api, auth } from '../lib/api';
import { sfx } from '../lib/sound';
import { refresh, setState, useStore } from '../lib/store';
import type { HealthInfo } from '../lib/types';
import { Button, Sheet, cx, useToast } from './ui';

export const SHORTCUT_NAME = 'Oyal Sync';
export const runShortcutUrl = () => `shortcuts://run-shortcut?name=${encodeURIComponent(SHORTCUT_NAME)}`;

async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = value;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  sfx.pop();
}

const FIELD_LABEL: Record<string, string> = { steps: 'steps', activeKcal: 'active energy', weight: 'weight', rhr: 'resting HR', sleep: 'sleep', bodyFat: 'body fat' };

export function ago(ts: number) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function HealthSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const health = useStore((s) => s.health);
  const toast = useToast();
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<'shortcut' | 'hae'>('shortcut');
  const file = usePersonalShortcut(open);
  const standalone = typeof window !== 'undefined' && (('standalone' in navigator && (navigator as Navigator & { standalone?: boolean }).standalone) || matchMedia('(display-mode: standalone)').matches);
  const endpoint = `${location.origin}/api/health/ingest`;

  // While open, poll so the moment the Shortcut runs the sheet lights up.
  useEffect(() => {
    if (!open) {
      setKey(null);
      return;
    }
    let prevAt = health.lastSync?.at ?? 0;
    const id = setInterval(async () => {
      try {
        const st = await api<HealthInfo>('/health/status');
        setState({ health: st });
        if (st.lastSync && st.lastSync.at > prevAt) {
          prevAt = st.lastSync.at;
          sfx.success();
          toast({ text: `Received ${st.lastSync.fields.map((f) => FIELD_LABEL[f] ?? f).join(', ')} from Apple Health` });
          void refresh(true);
        }
      } catch {
        /* ignore */
      }
    }, 3500);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const createKey = async () => {
    if (key && !confirm('Create another key? The previous app key stops working (your installed Oyal Sync Shortcut is not affected).')) return;
    setBusy(true);
    try {
      const r = await api<{ key: string }>('/health/key', { body: {} });
      setKey(r.key);
      setState({ health: { ...health, connected: true, createdAt: Date.now() } });
      sfx.success();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'err' });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (!confirm('Disconnect Apple Health? Synced history stays, but the installed Shortcut stops syncing (reconnecting needs a freshly built Shortcut).')) return;
    await api('/health/key', { method: 'DELETE' });
    setState({ health: { connected: false, createdAt: null, lastSync: null } });
    setKey(null);
    sfx.toggle();
  };

  const last = health.lastSync;

  return (
    <Sheet open={open} onClose={onClose} full>
      <div className="pb-10">
        <div className="flex items-center gap-3 mt-1">
          <div className="size-12 rounded-2xl bg-health grid place-items-center text-white">
            <Heart size={26} weight="fill" />
          </div>
          <div>
            <h2 className="t-title">Apple Health</h2>
            <p className="text-[15px] text-ink3 mt-1">Steps, active energy, weight & more — synced by a Shortcut</p>
          </div>
        </div>

        {/* Status */}
        <div className={cx('mt-5 rounded-[22px] p-4', last ? 'bg-mint-soft' : health.connected ? 'bg-amber-soft' : 'bg-card2')}>
          {last ? (
            <div className="flex items-start gap-3">
              <CheckCircle size={20} weight="fill" className="text-good shrink-0 mt-0.5" />
              <div className="text-[15px]">
                <div className="font-medium">Connected · last sync {ago(last.at)}</div>
                <div className="text-ink3 text-[13px] mt-0.5">
                  {last.fields.map((f) => FIELD_LABEL[f] ?? f).join(', ')} · via {last.source === 'shortcut' ? 'Shortcut' : 'Health Auto Export'}
                </div>
              </div>
            </div>
          ) : health.connected ? (
            <div className="flex items-start gap-3">
              <motion.span animate={{ opacity: [0.4, 1, 0.4] }} transition={{ repeat: Infinity, duration: 1.6 }} className="size-2.5 rounded-full bg-amber mt-1.5 shrink-0" />
              <div className="text-[15px]">
                <div className="font-medium">Waiting for the first sync…</div>
                <div className="text-ink3 text-[13px] mt-0.5">Run the Shortcut once — this turns green the moment data arrives.</div>
              </div>
            </div>
          ) : (
            <div className="text-[15px] text-ink2 leading-relaxed">
              Web apps can't read HealthKit directly, so an iOS Shortcut reads your Health data and posts it to your private Oyal server. Set it up once; an automation keeps it running.
            </div>
          )}
        </div>

        <div className="mt-6 mb-1">
          <div className="flex p-1 rounded-full bg-card2">
            {(
              [
                ['shortcut', 'Shortcut (free)'],
                ['hae', 'Health Auto Export'],
              ] as const
            ).map(([v, l]) => (
              <button
                key={v}
                type="button"
                onClick={() => (sfx.toggle(), setTab(v))}
                className={cx('relative flex-1 h-9 rounded-full text-[15px] font-medium', tab === v ? 'text-bg' : 'text-ink2')}
              >
                {tab === v && <motion.span layoutId="health-tab" className="absolute inset-0 rounded-full bg-ink" />}
                <span className="relative">{l}</span>
              </button>
            ))}
          </div>
        </div>

        <AnimatePresence mode="wait">
          {tab === 'shortcut' ? (
            <motion.div key="sc" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <Section n={1} title={`Add the “${SHORTCUT_NAME}” Shortcut`}>
                {file.status === 'ready' ? (
                  <>
                    <p className="text-[15px] text-ink3 mb-4">Your personal Shortcut — your private sync key is already inside. Nothing to type or paste.</p>
                    <motion.a
                      initial={{ scale: 0.96, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      whileTap={{ scale: 0.97 }}
                      href={file.url}
                      download="Oyal Sync.shortcut"
                      onClick={() => sfx.pop()}
                      className="flex h-14 rounded-full bg-health text-white items-center justify-center gap-2 text-[17px] font-semibold"
                    >
                      <DownloadSimple size={19} weight="bold" /> Add to Shortcuts
                    </motion.a>
                    <div className="h-3" />
                    <Steps
                      items={[
                        <>
                          Safari downloads <b className="text-ink">{SHORTCUT_NAME}</b> — open it from <Val>Downloads</Val>.
                        </>,
                        <>
                          Shortcuts opens it — tap <Val>Add Shortcut</Val>. That's it.
                        </>,
                        <>Come back here and run it once (step 2).</>,
                      ]}
                    />
                    {standalone && (
                      <p className="text-[13px] text-ink3 mt-3">
                        Download not showing up? Home-screen apps on iOS are limited with files —{' '}
                        <a className="text-ember2 underline underline-offset-2" href={`x-safari-${location.origin}/`}>
                          open Oyal in Safari
                        </a>{' '}
                        (enter your passcode), then Settings → Apple Health and tap the button there.
                      </p>
                    )}
                  </>
                ) : file.status === 'loading' ? (
                  <div className="h-14 rounded-full shimmer" />
                ) : (
                  <p className="text-[15px] text-ink3">
                    Your personal Shortcut hasn't been built yet. It's generated on a Mac with <code className="text-ember2">npm run shortcut</code> — or build it yourself with the recipe below.
                  </p>
                )}
              </Section>

              <Section n={2} title="Run it once">
                <p className="text-[15px] text-ink3 mb-3">iOS asks for Health access the first time — allow Steps, Active Energy, Weight and Resting Heart Rate. The status at the top turns green when data lands.</p>
                <a href={runShortcutUrl()} onClick={() => sfx.tap()} className="inline-flex h-11 px-5 rounded-full bg-card2 items-center gap-2 text-[15px]">
                  <Play size={14} weight="fill" /> Run “{SHORTCUT_NAME}” now
                </a>
              </Section>

              <Section n={3} title="Make it automatic">
                <Steps
                  items={[
                    <>
                      Shortcuts → <Act>Automation</Act> → <Val>+</Val> → <Val>Time of Day</Val> → e.g. <Val>9:00 PM</Val>, <Val>Daily</Val>.
                    </>,
                    <>
                      Choose <Val>Run Immediately</Val>, then pick <b>{SHORTCUT_NAME}</b>.
                    </>,
                    <>
                      Add a second one at midday (e.g. <Val>1:00 PM</Val>) so Oyal stays fresh.
                    </>,
                  ]}
                />
                <div className="mt-3 rounded-2xl bg-amber/[0.07] border border-amber/20 p-3 flex gap-2.5 text-[13px] text-ink2">
                  <Warning size={16} weight="fill" className="text-amber-ink shrink-0 mt-0.5" />
                  <span>
                    iOS locks Health data while the phone is locked, so a timed run can fail if the phone is asleep. Also add an <b>App</b> automation — “When <i>an app you open daily</i> is opened → Run Immediately” — so it syncs whenever you're using your phone.
                  </span>
                </div>
              </Section>

              <details className="mt-6 group">
                <summary className="list-none cursor-pointer flex items-center gap-2 text-[15px] text-ink3 h-10">
                  <CaretDown size={14} className="transition-transform group-open:rotate-180" /> Prefer to build the Shortcut yourself?
                </summary>
                <div className="pt-2">
                  {key ? (
                    <div className="space-y-2 mb-3">
                      <CopyField label="Authorization header value" value={`Bearer ${key}`} mono />
                      <CopyField label="URL" value={endpoint} mono />
                    </div>
                  ) : (
                    <Button size="sm" className="mb-3" loading={busy} onClick={createKey} icon={<Lightning size={15} weight="fill" />}>
                      Create a key & URL
                    </Button>
                  )}
                  <ManualRecipe />
                </div>
              </details>
            </motion.div>
          ) : (
            <motion.div key="hae" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
              <Section n={1} title="Fully automatic, via an app">
                <p className="text-[15px] text-ink3 mb-3">
                  <b className="text-ink2">Health Auto Export</b> (App Store; REST automations need its paid tier) syncs in the background and can backfill history, including sleep and body fat.
                </p>
                {key ? (
                  <div className="space-y-2 mb-3">
                    <CopyField label="Authorization header value" value={`Bearer ${key}`} mono />
                    <CopyField label="URL" value={endpoint} mono />
                  </div>
                ) : (
                  <Button size="sm" className="mb-3" loading={busy} onClick={createKey} icon={<Lightning size={15} weight="fill" />}>
                    {health.connected ? 'New key' : 'Create key'}
                  </Button>
                )}
                <Steps
                  items={[
                    <>
                      Open it → <Act>Automations</Act> → <Val>New</Val> → <Val>REST API</Val>.
                    </>,
                    <>
                      URL: the <b>URL</b> above. Add header <Val>Authorization</Val> = the header value above.
                    </>,
                    <>
                      Format <Val>JSON</Val>, Aggregation <Val>Day</Val>, data type <Val>Health Metrics</Val>.
                    </>,
                    <>Select: Step Count, Active Energy, Weight & Body Mass, Resting Heart Rate, Sleep Analysis, Body Fat Percentage.</>,
                    <>Enable it and tap “Manual export” once to backfill the last weeks.</>,
                  ]}
                />
              </Section>
            </motion.div>
          )}
        </AnimatePresence>

        <Section n={tab === 'shortcut' ? 4 : 2} title="What Oyal does with it">
          <ul className="text-[15px] text-ink2 space-y-1.5">
            <li>• Steps & active energy fill your daily cards automatically</li>
            <li>• Smart-scale weigh-ins land on your weight graph (anything you type into Oyal wins for that day)</li>
            <li>• Sleep and resting heart rate feed your coach and insights</li>
          </ul>
        </Section>

        {health.connected && (
          <button type="button" onClick={disconnect} className="w-full h-10 mt-6 text-[15px] text-warn">
            Disconnect Apple Health
          </button>
        )}

        <div className="flex items-center justify-center gap-1.5 text-[12px] text-ink4 mt-4">
          <AppleLogo size={12} weight="fill" /> Data goes only to your own Cloudflare database
        </div>
      </div>
    </Sheet>
  );
}

/**
 * Download the personal (pre-keyed) Shortcut with the app's session and hand the button a blob: URL.
 * A same-gesture <a download> of a blob is the most reliable way to save a file on iOS Safari,
 * and it never touches the service worker.
 */
function usePersonalShortcut(active: boolean) {
  const [state, setState] = useState<{ status: 'loading' | 'ready' | 'missing'; url?: string }>({ status: 'loading' });
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    setState({ status: 'loading' });
    fetch('/api/health/shortcut', { cache: 'no-store', headers: auth.token ? { authorization: `Bearer ${auth.token}` } : {} })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buf) => {
        // Signed Shortcuts start with "AEA1" — anything else is not a Shortcut.
        const head = new TextDecoder().decode(new Uint8Array(buf.slice(0, 4)));
        if (cancelled) return;
        if (head !== 'AEA1') return setState({ status: 'missing' });
        objectUrl = URL.createObjectURL(new Blob([buf], { type: 'application/octet-stream' }));
        setState({ status: 'ready', url: objectUrl });
      })
      .catch(() => !cancelled && setState({ status: 'missing' }));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [active]);
  return state;
}

function ManualRecipe() {
  return (
    <Steps
      items={[
        <>
          New Shortcut named <b>{SHORTCUT_NAME}</b>. <Act>Find Health Samples</Act> — Type <Val>Steps</Val>, <Val>Start Date is today</Val>, <Val>Group By: Day</Val>.
        </>,
        <>
          <Act>Find Health Samples</Act> — <Val>Active Energy</Val>, today, <Val>Group By: Day</Val>.
        </>,
        <>
          <Act>Find Health Samples</Act> — <Val>Weight</Val>, today, <Val>Latest First</Val>, Limit <Val>1</Val>. (Optional: same for <Val>Resting Heart Rate</Val>.)
        </>,
        <>
          <Act>Get Contents of URL</Act> — the URL, Method <Val>POST</Val>, header <Val>Authorization</Val> = header value, Request Body <Val>JSON</Val> with Text fields <code className="text-ember2">steps</code>, <code className="text-ember2">activeKcal</code>, <code className="text-ember2">weight</code>, <code className="text-ember2">restingHR</code> ← the matching Health Samples.
        </>,
      ]}
    />
  );
}

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      <div className="flex items-center gap-2.5 mb-3">
        <span className="size-6 rounded-full bg-ember-soft text-ember2 grid place-items-center num text-[13px]">{n}</span>
        <h3 className="text-[15px] font-semibold">{title}</h3>
      </div>
      {children}
    </section>
  );
}

function Steps({ items }: { items: ReactNode[] }) {
  return (
    <div className="card overflow-hidden">
      <ol className="divide-y divide-line">
        {items.map((it, i) => (
          <motion.li key={i} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.03 }} className="flex gap-3 px-4 py-3 text-[15px] leading-relaxed text-ink2">
            <span className="num text-[12px] text-ink4 mt-[3px] w-3 shrink-0">{i + 1}</span>
            <div className="min-w-0">{it}</div>
          </motion.li>
        ))}
      </ol>
    </div>
  );
}

const Act = ({ children }: { children: ReactNode }) => <b className="text-ink font-semibold">{children}</b>;
const Val = ({ children }: { children: ReactNode }) => <span className="inline-block px-1.5 rounded-md bg-card3 text-ink text-[13px] leading-[1.6]">{children}</span>;

function CopyField({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await copyText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div>
      <div className="eyebrow mb-1.5">{label}</div>
      <button type="button" onClick={copy} className="w-full flex items-center gap-2 rounded-2xl bg-card2 pl-3.5 pr-2 py-2.5 text-left active:bg-card2">
        <span className={cx('flex-1 min-w-0 break-all text-[13px]', mono && 'font-mono')}>{value}</span>
        <span className={cx('size-9 rounded-xl grid place-items-center shrink-0 transition-colors', copied ? 'bg-good text-white' : 'bg-card3 text-ink2')}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.span key={String(copied)} initial={{ scale: 0.5, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.5, opacity: 0 }}>
              {copied ? <Check size={16} weight="bold" /> : <Copy size={16} />}
            </motion.span>
          </AnimatePresence>
        </span>
      </button>
    </div>
  );
}

