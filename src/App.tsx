import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Ctx, type AppCtx, type Tab } from './app-context';
import { Coach } from './components/Coach';
import { FoodSheet } from './components/FoodEditor';
import { Nav } from './components/Nav';
import { QuickAdd } from './components/QuickAdd';
import { Settings } from './components/Settings';
import { SuggestSheet } from './components/SuggestSheet';
import { LogFoodSheet } from './components/LogFoodSheet';
import { WorkoutLogSheet } from './components/WorkoutLog';
import type { FoodEntry, Workout } from './lib/types';
import { EnergySheet } from './components/EnergySheet';
import { WeightSheet } from './components/WeightSheet';
import { WorkoutSheet } from './components/Workout';
import { ToastProvider, useToast } from './components/ui';
import { CameraScreen } from './components/Camera';
import { Oyo } from './components/Oyo';
import { api, auth, setUnauthorizedHandler } from './lib/api';
import { processPhoto } from './lib/image';
import { processPending, usePendingScans } from './lib/pendingScans';
import { sfx, unlockAudio } from './lib/sound';
import { loadCache, resetLocal, syncFromServer, useStore } from './lib/store';
import { Body } from './screens/Body';
import { Fuel } from './screens/Fuel';
import { Lock } from './screens/Lock';
import { Onboarding } from './screens/Onboarding';
import { Today } from './screens/Today';
import { Train } from './screens/Train';

type Gate = 'boot' | 'lock' | 'app';

export default function App() {
  return (
    <ToastProvider>
      <Root />
    </ToastProvider>
  );
}

function Root() {
  const [gate, setGate] = useState<Gate>('boot');
  const [initialized, setInitialized] = useState(true);
  const loaded = useStore((s) => s.loaded);
  const profile = useStore((s) => s.profile);
  const toast = useToast();

  const boot = useCallback(async () => {
    if (!auth.token) {
      try {
        const st = await api<{ initialized: boolean }>('/auth/status');
        setInitialized(st.initialized);
      } catch {
        setInitialized(true);
      }
      setGate('lock');
      return;
    }
    const hadCache = loadCache();
    if (hadCache) setGate('app');
    try {
      await syncFromServer();
      setGate('app');
    } catch (e) {
      if (!auth.token) return; // 401 handler already moved us to lock
      if (!hadCache) {
        toast({ text: `Offline: ${(e as Error).message}`, tone: 'err' });
        setGate('lock');
      }
    }
  }, [toast]);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      auth.set(null);
      resetLocal();
      setInitialized(true);
      setGate('lock');
    });
    void boot();
  }, [boot]);

  if (gate === 'boot' || (gate === 'app' && !loaded)) return <Splash />;
  if (gate === 'lock') return <Lock initialized={initialized} onUnlocked={() => void boot()} />;
  if (!profile) return <Onboarding />;
  return <Shell onLocked={() => setGate('lock')} />;
}

function Splash() {
  return (
    <div className="min-h-dvh grid place-items-center">
      <motion.div initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} className="flex flex-col items-center gap-3">
        <Oyo pose="wave" size={120} float />
        <span className="t-headline text-brand2">Oyal</span>
      </motion.div>
    </div>
  );
}

const TABS: Tab[] = ['today', 'train', 'fuel', 'body'];

function Shell({ onLocked }: { onLocked: () => void }) {
  const initialTab = (location.hash.slice(1) as Tab) || 'today';
  const [tab, setTabState] = useState<Tab>(TABS.includes(initialTab) ? initialTab : 'today');
  const [prevTab, setPrevTab] = useState<Tab>(tab);
  const [scan, setScan] = useState<{ mode: 'photo' | 'text'; photo: { full: string; thumb: string } | null; date?: string; hint?: string } | null>(null);
  const scanHint = useRef<string | undefined>(undefined); // optional note typed in the camera
  const scanDate = useRef<string | undefined>(undefined); // day the next photo should be logged to
  const [coach, setCoach] = useState<{ prompt?: string } | null>(null);
  const [settings, setSettings] = useState(false);
  const [editProfile, setEditProfile] = useState(false);
  const [weight, setWeight] = useState(false);
  const [workout, setWorkout] = useState(false);
  const [quick, setQuick] = useState(false);
  const [suggest, setSuggest] = useState(false);
  const [logFood, setLogFood] = useState(false);
  const [foodEdit, setFoodEdit] = useState<FoodEntry | null>(null);
  const [workoutLog, setWorkoutLog] = useState<{ editing: Workout | null } | null>(null);
  const [energy, setEnergy] = useState(false);
  const [camera, setCamera] = useState<{ date?: string } | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const libRef = useRef<HTMLInputElement>(null);
  const profile = useStore((s) => s.profile);
  const toast = useToast();

  const setTab = useCallback(
    (t: Tab) => {
      setPrevTab(tab);
      setTabState(t);
      history.replaceState(history.state, '', `#${t}`);
      window.scrollTo({ top: 0 });
    },
    [tab],
  );

  const onFile = async (file: File | undefined, silent = false) => {
    if (!file) return;
    try {
      if (!silent) sfx.shutter();
      const photo = await processPhoto(file);
      setScan({ mode: 'photo', photo, date: scanDate.current, hint: scanHint.current });
      scanDate.current = undefined;
      scanHint.current = undefined;
    } catch {
      toast({ text: "Couldn't read that photo", tone: 'err' });
    }
  };

  const ctx: AppCtx = useMemo(
    () => ({
      tab,
      setTab,
      openScan: (mode = 'camera', date) => {
        unlockAudio();
        scanDate.current = date;
        if (mode === 'text') setScan({ mode: 'text', photo: null, date });
        else if (mode === 'camera') {
          scanHint.current = undefined;
          setCamera({ date });
        }
        else {
          scanHint.current = undefined;
          libRef.current?.click();
        }
      },
      openLogFood: () => {
        unlockAudio();
        setLogFood(true);
      },
      openWorkoutLog: (editing) => setWorkoutLog({ editing: editing ?? null }),
      openFoodEdit: (entry) => setFoodEdit(entry),
      openCoach: (prompt) => setCoach({ prompt }),
      openSettings: () => setSettings(true),
      openWeight: () => setWeight(true),
      openWorkout: () => setWorkout(true),
      openQuickAdd: () => setQuick(true),
      openSuggest: () => setSuggest(true),
      openEnergy: () => setEnergy(true),
    }),
    [tab, setTab],
  );

  // Follow #today / #train / … links (e.g. from a home-screen shortcut).
  useEffect(() => {
    const onHash = () => {
      const h = location.hash.slice(1) as Tab;
      if (TABS.includes(h) && h !== tab) setTab(h);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [tab, setTab]);

  // Photos captured offline get analysed + logged as soon as there's a connection.
  const pending = usePendingScans();
  useEffect(() => {
    const run = () =>
      processPending((entry) => {
        sfx.scanned();
        toast({ text: `Offline photo analysed · ${entry.title} logged`, tone: 'ok', action: { label: 'Review', run: () => setFoodEdit(entry) } });
      });
    void run();
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', run);
    const id = pending.length ? setInterval(run, 30_000) : undefined;
    return () => {
      window.removeEventListener('online', run);
      document.removeEventListener('visibilitychange', run);
      clearInterval(id);
    };
  }, [pending.length, toast]);

  const dir = TABS.indexOf(tab) >= TABS.indexOf(prevTab) ? 1 : -1;

  if (editProfile && profile) {
    return <Onboarding initial={profile} onDone={() => setEditProfile(false)} />;
  }

  return (
    <Ctx.Provider value={ctx}>
      <div className="max-w-[520px] mx-auto min-h-dvh relative" onPointerDown={unlockAudio}>
        <AnimatePresence mode="popLayout" initial={false} custom={dir}>
          <motion.main
            key={tab}
            custom={dir}
            initial={{ opacity: 0, x: dir * 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: dir * -24, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 380, damping: 36 }}
          >
            {tab === 'today' && <Today />}
            {tab === 'train' && <Train />}
            {tab === 'fuel' && <Fuel />}
            {tab === 'body' && <Body />}
          </motion.main>
        </AnimatePresence>
        <Nav />
      </div>

      <input ref={camRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />
      <input ref={libRef} type="file" accept="image/*" className="hidden" onChange={(e) => (onFile(e.target.files?.[0]), (e.target.value = ''))} />

      <FoodSheet open={!!scan} onClose={() => setScan(null)} mode={scan?.mode ?? 'text'} photo={scan?.photo} date={scan?.date} hint={scan?.hint} />
      <FoodSheet open={!!foodEdit} onClose={() => setFoodEdit(null)} mode="edit" existing={foodEdit} />
      <LogFoodSheet
        open={logFood}
        onClose={() => setLogFood(false)}
        onPick={(k) => {
          // The file pickers must open inside the same tap, before the sheet closes.
          if (k === 'library') {
            scanHint.current = undefined;
            libRef.current?.click();
          }
          if (k === 'camera') {
            scanHint.current = undefined;
            setCamera({});
          }
          setLogFood(false);
          if (k === 'text') setScan({ mode: 'text', photo: null });
          if (k === 'quick') setQuick(true);
          if (k === 'suggest') setSuggest(true);
        }}
      />
      <WorkoutLogSheet open={!!workoutLog} onClose={() => setWorkoutLog(null)} editing={workoutLog?.editing} />
      <Coach open={!!coach} onClose={() => setCoach(null)} initial={coach?.prompt} />
      <Settings
        open={settings}
        onClose={() => setSettings(false)}
        onEditProfile={() => {
          setSettings(false);
          setEditProfile(true);
        }}
        onLocked={onLocked}
      />
      <WeightSheet open={weight} onClose={() => setWeight(false)} />
      <WorkoutSheet open={workout} onClose={() => setWorkout(false)} />
      <QuickAdd open={quick} onClose={() => setQuick(false)} />
      <SuggestSheet open={suggest} onClose={() => setSuggest(false)} />
      <EnergySheet open={energy} onClose={() => setEnergy(false)} />
      <CameraScreen
        open={!!camera}
        date={camera?.date}
        onClose={() => setCamera(null)}
        onCapture={(file, hint) => {
          // Let the camera's history entry unwind before the scan sheet pushes its own.
          scanHint.current = hint;
          setCamera(null);
          window.setTimeout(() => void onFile(file, true), 120);
        }}
        onGallery={(hint) => {
          // The picker must open inside the tap; the camera closes behind it.
          scanHint.current = hint;
          libRef.current?.click();
          setCamera(null);
        }}
        onType={() => {
          const date = camera?.date;
          setCamera(null);
          window.setTimeout(() => setScan({ mode: 'text', photo: null, date }), 120);
        }}
        onNative={() => {
          camRef.current?.click();
          setCamera(null);
        }}
      />
    </Ctx.Provider>
  );
}
