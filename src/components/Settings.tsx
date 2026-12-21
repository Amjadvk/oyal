import { ArrowsClockwise, CaretRight, CheckCircle, DownloadSimple, Eye, EyeSlash, Heart, Lightning, LockSimple, MagnifyingGlass, SpeakerHigh, Sparkle, Vibrate, WifiSlash } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, auth, onOutbox } from '../lib/api';
import { useDerived } from '../lib/derived';
import { generatePlan, initialTrain } from '../lib/plan';
import { sfx } from '../lib/sound';
import { actions, getState, resetLocal, setState, useStore } from '../lib/store';
import { today } from '../lib/date';
import type { AIInfo } from '../lib/types';
import { HealthSheet, ago } from './HealthSheet';
import { OyoAvatar } from './Oyo';
import { getThemePref, setThemePref, type ThemePref } from '../lib/theme';
import { Button, Press, Segmented, Sheet, Stepper, cx, inputCls, useToast } from './ui';

const PROVIDERS: { id: string; name: string; hint: string; key: boolean; sample: string; link?: string }[] = [
  { id: 'cloudflare', name: 'Built-in (free)', hint: 'Llama 4 Scout vision on Cloudflare — no key needed', key: false, sample: '@cf/meta/llama-4-scout-17b-16e-instruct' },
  { id: 'gemini', name: 'Google Gemini', hint: 'Generous free tier, great at food photos', key: true, sample: 'gemini-3.5-flash-lite', link: 'https://aistudio.google.com/apikey' },
  { id: 'openai', name: 'OpenAI', hint: 'GPT vision models', key: true, sample: 'gpt-4.1-mini', link: 'https://platform.openai.com/api-keys' },
  { id: 'anthropic', name: 'Anthropic Claude', hint: 'Claude models with vision', key: true, sample: 'claude-haiku-5-5', link: 'https://console.anthropic.com/settings/keys' },
  { id: 'openrouter', name: 'OpenRouter', hint: 'Hundreds of models, incl. free open-source', key: true, sample: 'google/gemini-3.5-flash-lite', link: 'https://openrouter.ai/keys' },
  { id: 'groq', name: 'Groq', hint: 'Very fast open-source models', key: true, sample: 'meta-llama/llama-4-scout-17b-16e-instruct', link: 'https://console.groq.com/keys' },
  { id: 'custom', name: 'Custom / self-hosted', hint: 'Any OpenAI-compatible URL (Ollama, LM Studio, Together…)', key: true, sample: 'llava' },
];

export function Settings({ open, onClose, onEditProfile, onLocked }: { open: boolean; onClose: () => void; onEditProfile: () => void; onLocked: () => void }) {
  const profile = useStore((s) => s.profile)!;
  const prefs = useStore((s) => s.prefs);
  const ai = useStore((s) => s.ai);
  const d = useDerived();
  const toast = useToast();
  const [aiOpen, setAiOpen] = useState(false);
  const [targetsOpen, setTargetsOpen] = useState(false);
  const [healthOpen, setHealthOpen] = useState(false);
  const health = useStore((s) => s.health);
  const [pending, setPending] = useState(0);
  useEffect(() => onOutbox(setPending), []);
  const prov = PROVIDERS.find((p) => p.id === ai.provider);

  const exportData = async () => {
    try {
      const data = await api('/export');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `oyal-export-${today()}.json`;
      a.click();
      sfx.pop();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'err' });
    }
  };

  const regen = () => {
    if (!confirm('Rebuild your training plan from your profile? Your history stays; swaps and the current cycle position reset.')) return;
    const s = getState();
    actions.setPlan(generatePlan(profile));
    actions.setTrain({ ...initialTrain(), active: s.train.active, dueSince: today() });
    sfx.success();
    toast({ text: 'Fresh plan generated' });
  };

  const lock = async () => {
    try {
      await api('/auth/logout', { body: {} });
    } catch {
      /* ignore */
    }
    auth.set(null);
    resetLocal();
    onLocked();
  };

  return (
    <Sheet open={open} onClose={onClose} full title="Settings">
      <div className="space-y-5 pb-10">
        <Press silent scale={0.985} onClick={() => (sfx.tap(), onEditProfile())} className="card w-full p-4 flex items-center gap-3.5 text-left">
          <OyoAvatar size={48} />
          <div className="flex-1 min-w-0">
            <div className="t-headline">{profile.name}</div>
            <div className="text-[13px] text-ink3 truncate">
              {profile.age}y · {profile.heightCm} cm · {profile.daysPerWeek}×/week · {profile.pace} cut
            </div>
          </div>
          <CaretRight size={17} className="text-ink3" />
        </Press>

        <Group title="Nutrition">
          <Row icon={<Lightning size={18} weight="duotone" />} label="Daily targets" value={`${d.targets?.kcal} kcal · ${d.targets?.protein}g P`} onClick={() => setTargetsOpen(true)} />
        </Group>

        <Group title="Connections">
          <Row
            icon={<Heart size={18} weight="fill" className="text-health" />}
            label="Apple Health"
            value={health.lastSync ? `Synced ${ago(health.lastSync.at)}` : health.connected ? 'Waiting for first sync' : 'Not connected'}
            onClick={() => setHealthOpen(true)}
          />
        </Group>

        <Group title="AI model">
          <Row icon={<Sparkle size={18} weight="duotone" className="text-amber-ink" />} label={prov?.name ?? ai.provider} value={shortModel(ai.model)} onClick={() => setAiOpen(true)} />
        </Group>

        <Group title="Training">
          <Row icon={<ArrowsClockwise size={18} />} label="Rebuild training plan" value={getState().plan?.name} onClick={regen} />
        </Group>

        <Group title="Appearance">
          <ThemePicker />
        </Group>

        <Group title="Feel">
          <Toggle icon={<SpeakerHigh size={18} />} label="Sounds" on={prefs.sound} onChange={(v) => actions.setPrefs({ sound: v })} />
          <Toggle icon={<Vibrate size={18} />} label="Haptics (Android)" on={prefs.haptics} onChange={(v) => actions.setPrefs({ haptics: v })} />
        </Group>

        <Group title="Data">
          <Row icon={<DownloadSimple size={18} />} label="Export everything (JSON)" onClick={exportData} />
          {pending > 0 && <Row icon={<WifiSlash size={18} />} label="Waiting to sync" value={`${pending} change${pending > 1 ? 's' : ''}`} />}
          <Row icon={<LockSimple size={18} />} label="Lock this device" onClick={lock} danger />
        </Group>

        <p className="text-center text-[12px] text-ink4 pt-4">Oyal · your data lives in your own Cloudflare D1 database</p>
      </div>
      <AISettings open={aiOpen} onClose={() => setAiOpen(false)} />
      <TargetsSheet open={targetsOpen} onClose={() => setTargetsOpen(false)} />
      <HealthSheet open={healthOpen} onClose={() => setHealthOpen(false)} />
    </Sheet>
  );
}

const shortModel = (m: string) => m.replace(/^@cf\/[^/]+\//, '').replace(/^models\//, '');

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <div className="eyebrow px-1 mb-2">{title}</div>
      <div className="card divide-y divide-line overflow-hidden">{children}</div>
    </section>
  );
}

function Row({ icon, label, value, onClick, danger }: { icon: ReactNode; label: string; value?: string; onClick?: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={() => (onClick ? (sfx.tap(), onClick()) : null)} className={cx('w-full flex items-center gap-3 px-4 h-14 text-left', onClick && 'active:bg-card2', danger ? 'text-warn' : 'text-ink')}>
      <span className={danger ? 'text-warn' : 'text-ink2'}>{icon}</span>
      <span className="flex-1 text-[16px]">{label}</span>
      {value && <span className="text-[16px] text-ink3 truncate max-w-[46%]">{value}</span>}
      {onClick && <CaretRight size={15} className="text-ink4" />}
    </button>
  );
}

function ThemePicker() {
  const [pref, setPref] = useState<ThemePref>(getThemePref);
  return (
    <div className="px-4 py-3">
      <Segmented
        value={pref}
        options={[
          { value: 'system', label: 'Auto' },
          { value: 'light', label: 'Light' },
          { value: 'dark', label: 'Dark' },
        ]}
        onChange={(v) => {
          setPref(v);
          setThemePref(v);
        }}
      />
    </div>
  );
}

function Toggle({ icon, label, on, onChange }: { icon: ReactNode; label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => {
        onChange(!on);
        setTimeout(() => sfx.toggle(), 10);
      }}
      className="w-full flex items-center gap-3 px-4 h-14 text-left"
    >
      <span className="text-ink2">{icon}</span>
      <span className="flex-1 text-[16px]">{label}</span>
      <span className={cx('w-[51px] h-[31px] rounded-full p-0.5 transition-colors shrink-0', on ? 'bg-good' : 'bg-card3')}>
        <motion.span className="block size-[27px] rounded-full bg-white shadow-[var(--shadow-press)]" animate={{ x: on ? 20 : 0 }} transition={{ type: 'spring', stiffness: 500, damping: 30 }} />
      </span>
    </button>
  );
}

/* ───────── AI settings ───────── */

function AISettings({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ai = useStore((s) => s.ai);
  const toast = useToast();
  const [provider, setProvider] = useState(ai.provider);
  const [key, setKey] = useState('');
  const [show, setShow] = useState(false);
  const [model, setModel] = useState(ai.model);
  const [baseUrl, setBaseUrl] = useState(ai.baseUrl);
  const [models, setModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [filter, setFilter] = useState('');
  const [saving, setSaving] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (open) {
      setProvider(ai.provider);
      setModel(ai.model);
      setBaseUrl(ai.baseUrl);
      setKey('');
      setModels([]);
      setTest(null);
    }
  }, [open, ai]);

  const p = PROVIDERS.find((x) => x.id === provider)!;
  const changed = provider !== ai.provider;
  const hasKey = !!key || (!changed && !!ai.keyHint);

  const loadModels = async () => {
    setLoadingModels(true);
    try {
      const r = await api<{ models: string[] }>('/ai/models', { body: { provider, apiKey: key || undefined, baseUrl: baseUrl || undefined } });
      setModels(r.models);
      sfx.scanned();
      if (!r.models.length) toast({ text: 'No models returned', tone: 'info' });
    } catch (e) {
      sfx.error();
      toast({ text: (e as Error).message, tone: 'err' });
    } finally {
      setLoadingModels(false);
    }
  };

  const save = async () => {
    setSaving(true);
    setTest(null);
    try {
      const body: Record<string, unknown> = { provider, model: model.trim() || p.sample, baseUrl: baseUrl.trim() };
      if (key) body.apiKey = key.trim();
      if (!p.key) body.apiKey = null;
      const r = await api<AIInfo>('/ai/config', { method: 'PUT', body });
      setState({ ai: r });
      setKey('');
      const t = await api<{ reply: string; ms: number }>('/ai/test', { body: {} });
      setTest({ ok: true, msg: `Connected · replied in ${(t.ms / 1000).toFixed(1)}s` });
      sfx.success();
    } catch (e) {
      sfx.error();
      setTest({ ok: false, msg: (e as Error).message });
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => models.filter((m) => m.toLowerCase().includes(filter.toLowerCase())).slice(0, 80), [models, filter]);

  return (
    <Sheet open={open} onClose={onClose} full title="AI model">
      <p className="text-[15px] text-ink3 -mt-1">Scans need a model with image support.</p>
      <div className="space-y-2 mt-5">
        {PROVIDERS.map((x) => (
          <Press
            key={x.id}
            silent
            scale={0.985}
            onClick={() => {
              sfx.toggle();
              setProvider(x.id);
              setModel(x.id === ai.provider ? ai.model : x.sample);
              setModels([]);
              setTest(null);
            }}
            className={cx('w-full rounded-[20px] border px-4 py-3 text-left flex items-center gap-3 transition-colors', provider === x.id ? 'border-ember/60 bg-ember/[0.08]' : 'border-transparent bg-card shadow-[var(--shadow-card)]')}
          >
            <div className="flex-1 min-w-0">
              <div className="text-[15px] font-semibold flex items-center gap-2">
                {x.name}
                {x.id === ai.provider && <span className="text-[12px] eyebrow !text-good">active</span>}
              </div>
              <div className="text-[13px] text-ink3">{x.hint}</div>
            </div>
            <span className={cx('size-5 rounded-full border-2 shrink-0', provider === x.id ? 'border-ember bg-ember' : 'border-ink4')} />
          </Press>
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div key={provider} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4 mt-6">
          {provider === 'custom' && (
            <label className="block">
              <span className="eyebrow block mb-2">Base URL</span>
              <input className={inputCls} placeholder="https://your-host/v1" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
              <span className="block text-[13px] text-ink3 mt-1.5">Must be reachable from the internet (Cloudflare calls it). For local Ollama, expose it with a tunnel.</span>
            </label>
          )}
          {p.key && (
            <label className="block">
              <span className="eyebrow block mb-2">API key {!changed && ai.keyHint ? `· saved ${ai.keyHint}` : ''}</span>
              <div className="relative">
                <input
                  className={cx(inputCls, 'pr-12 font-mono text-[15px]')}
                  type={show ? 'text' : 'password'}
                  placeholder={!changed && ai.keyHint ? 'Leave blank to keep the saved key' : 'Paste your key'}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  autoComplete="off"
                  autoCapitalize="off"
                  spellCheck={false}
                />
                <button type="button" onClick={() => setShow(!show)} className="absolute right-2 top-1/2 -translate-y-1/2 size-9 grid place-items-center text-ink3" aria-label={show ? 'Hide key' : 'Show key'}>
                  {show ? <EyeSlash size={18} /> : <Eye size={18} />}
                </button>
              </div>
              {p.link && (
                <a href={p.link} target="_blank" rel="noreferrer" className="inline-block text-[13px] text-ember2 mt-1.5">
                  Get a key →
                </a>
              )}
              <span className="block text-[13px] text-ink3 mt-1">Stored in your private D1 database, only used server-side. Never sent back to the browser.</span>
            </label>
          )}
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="eyebrow">Model</span>
              <button type="button" onClick={loadModels} disabled={loadingModels || (p.key && provider !== 'custom' && !hasKey)} className="text-[13px] text-ember2 h-8 disabled:opacity-40">
                {loadingModels ? 'Loading…' : 'Browse models'}
              </button>
            </div>
            <input className={cx(inputCls, 'font-mono text-[15px]')} value={model} onChange={(e) => setModel(e.target.value)} placeholder={p.sample} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            {models.length > 0 && (
              <div className="card mt-2 p-2">
                <div className="flex items-center gap-2 px-2 h-10">
                  <MagnifyingGlass size={16} className="text-ink3" />
                  <input className="flex-1 bg-transparent outline-none text-[15px]" placeholder={`Filter ${models.length} models`} value={filter} onChange={(e) => setFilter(e.target.value)} />
                </div>
                <div className="max-h-56 overflow-y-auto">
                  {filtered.map((m) => (
                    <button key={m} type="button" onClick={() => (sfx.tick(), setModel(m))} className={cx('w-full text-left px-3 py-2 rounded-xl text-[15px] font-mono truncate', m === model ? 'bg-ember/15 text-ink' : 'text-ink2 active:bg-card2')}>
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          {test && (
            <div className={cx('rounded-2xl px-4 py-3 text-[15px] flex items-start gap-2', test.ok ? 'bg-good/10 text-good' : 'bg-warn/10 text-warn')}>
              {test.ok && <CheckCircle size={17} weight="fill" className="shrink-0 mt-0.5" />}
              <span className="break-words min-w-0">{test.msg}</span>
            </div>
          )}
          <Button size="lg" className="w-full" loading={saving} disabled={p.key && provider !== 'custom' && !hasKey} onClick={save}>
            Save & test connection
          </Button>
          <div className="h-6" />
        </motion.div>
      </AnimatePresence>
    </Sheet>
  );
}

/* ───────── Targets ───────── */

function TargetsSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const profile = useStore((s) => s.profile)!;
  const d = useDerived();
  const [kcal, setKcal] = useState(0);
  const [protein, setProtein] = useState(0);
  useEffect(() => {
    if (open && d.targets) {
      setKcal(d.targets.kcal);
      setProtein(d.targets.protein);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const custom = !!profile.targetsOverride && Object.keys(profile.targetsOverride).length > 0;
  const save = () => {
    const fat = d.targets!.fat;
    const carbs = Math.max(50, Math.round((kcal - protein * 4 - fat * 9) / 4 / 5) * 5);
    actions.saveProfile({ ...profile, targetsOverride: { kcal, protein, carbs } });
    sfx.success();
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title="Daily targets">
      <p className="text-[15px] text-ink3 -mt-1">
        Calculated from your body, activity and pace (maintenance ≈ {d.targets?.tdee} kcal). Override only if a coach or dietitian gave you numbers.
      </p>
      <div className="card p-5 mt-5">
        <div className="eyebrow mb-3">Calories</div>
        <Stepper value={kcal} onChange={setKcal} step={25} min={1000} max={5000} suffix="kcal" big />
      </div>
      <div className="card p-5 mt-2.5">
        <div className="eyebrow mb-3">Protein</div>
        <Stepper value={protein} onChange={setProtein} step={5} min={40} max={350} suffix="g" big />
      </div>
      <p className="text-[13px] text-ink3 mt-3">Fat stays at {d.targets?.fat} g; carbs fill the rest.</p>
      <div className="flex gap-2 mt-6 mb-2">
        {custom && (
          <Button
            variant="secondary"
            onClick={() => {
              const { targetsOverride: _t, ...rest } = profile;
              actions.saveProfile(rest);
              sfx.toggle();
              onClose();
            }}
          >
            Reset
          </Button>
        )}
        <Button className="flex-1" onClick={save}>
          Save targets
        </Button>
      </div>
    </Sheet>
  );
}
