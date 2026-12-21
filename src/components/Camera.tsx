import { CameraSlash, CaretUp, ImageSquare, Lightning, LightningSlash, NotePencil, TextAa, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { mealForNow, sumItems } from '../lib/calc';
import { backLenses, openCamera, parkCamera, saveLens, savedLens, type Lens } from '../lib/media';
import { today } from '../lib/date';
import { sfx } from '../lib/sound';
import { actions, useStore } from '../lib/store';
import type { FoodEntry } from '../lib/types';
import { Oyo } from './Oyo';
import { cx, useToast } from './ui';

type CamState = 'starting' | 'live' | 'denied' | 'unsupported';

/**
 * In-app food camera: live rear camera with a plate guide, torch, gallery, type and recent meals.
 * Falls back to the phone's own camera when the browser won't give us a stream.
 */
export function CameraScreen({
  open,
  date,
  onClose,
  onCapture,
  onGallery,
  onType,
  onNative,
}: {
  open: boolean;
  date?: string;
  onClose: () => void;
  onCapture: (file: File, hint?: string) => void;
  onGallery: (hint?: string) => void;
  onType: () => void;
  onNative: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<CamState>('starting');
  const [torch, setTorch] = useState<boolean | null>(null); // null = not supported
  const [flash, setFlash] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tray, setTray] = useState(false);
  const [hint, setHint] = useState('');
  const [hinting, setHinting] = useState(false);
  const [lens, setLens] = useState<Lens>(savedLens);
  // How 0.5x is reached on this phone: a separate ultra-wide camera, optical zoom below 1, or not at all.
  const [ultraVia, setUltraVia] = useState<'device' | 'zoom' | null>(null);
  const [ratio, setRatio] = useState(3 / 4);
  // Zoom-based 0.5x reuses the same stream, so only a real lens change reopens the camera.
  const deviceLens: Lens = ultraVia === 'zoom' ? 'wide' : lens;
  const foods = useStore((s) => s.foods);
  const toast = useToast();

  const recent = useMemo(() => {
    const seen = new Set<string>();
    const out: FoodEntry[] = [];
    for (let i = foods.length - 1; i >= 0 && out.length < 10; i--) {
      const f = foods[i];
      const k = f.title.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(f);
    }
    return out;
  }, [foods]);

  // Start the camera when shown; park it (tracks off, permission kept) when hidden.
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setState((st) => (st === 'live' ? st : 'starting'));
    setTray(false);
    setBusy(false);
    setTorch(null);
    setHint('');
    setHinting(false);
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) return setState('unsupported');
      try {
        let stream: MediaStream;
        try {
          stream = await openCamera(deviceLens);
        } catch (e) {
          // The saved ultra-wide lens went away (or can't open): fall back to the main camera.
          if (deviceLens !== 'ultra' || (e as Error).name === 'NotAllowedError') throw e;
          saveLens('wide');
          return setLens('wide');
        }
        if (cancelled) return;
        streamRef.current = stream;
        const v = videoRef.current;
        if (v) {
          if (v.srcObject !== stream) v.srcObject = stream;
          await v.play().catch(() => {});
        }
        const track = stream.getVideoTracks()[0];
        const caps = (track.getCapabilities?.() ?? {}) as MediaTrackCapabilities & { torch?: boolean; zoom?: { min: number; max: number } };
        if (caps.torch) setTorch(false);
        const lenses = await backLenses();
        if (cancelled) return;
        setUltraVia(lenses.ultra ? 'device' : caps.zoom && caps.zoom.min < 1 ? 'zoom' : null);
        setState('live');
      } catch (e) {
        if (cancelled) return;
        const name = (e as Error).name;
        setState(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unsupported');
      }
    })();
    document.documentElement.style.overflow = 'hidden';
    return () => {
      cancelled = true;
      document.documentElement.style.overflow = '';
    };
  }, [open, deviceLens]);

  // Phones without a separate ultra-wide camera but with optical zoom below 1x.
  useEffect(() => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!open || state !== 'live' || ultraVia !== 'zoom' || !track) return;
    const min = (track.getCapabilities?.() as { zoom?: { min: number } }).zoom?.min ?? 1;
    void track.applyConstraints({ advanced: [{ zoom: lens === 'ultra' ? min : 1 } as MediaTrackConstraintSet] }).catch(() => {});
  }, [open, state, ultraVia, lens]);

  useEffect(() => {
    if (open) return;
    // The stream is kept for next time, so make sure the torch doesn't stay on with it.
    void streamRef.current?.getVideoTracks()[0]?.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] }).catch(() => {});
    parkCamera();
    streamRef.current = null;
    setState('starting');
  }, [open]);

  const switchLens = () => {
    const next: Lens = lens === 'ultra' ? 'wide' : 'ultra';
    sfx.toggle();
    saveLens(next);
    if (ultraVia === 'device') setState('starting');
    setLens(next);
  };

  // Hardware/gesture back closes the camera.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    if (!open) return;
    const marker = { camera: Math.random() };
    history.pushState(marker, '');
    const onPop = () => history.state?.camera !== marker.camera && closeRef.current();
    window.addEventListener('popstate', onPop);
    return () => {
      window.removeEventListener('popstate', onPop);
      if (history.state?.camera === marker.camera) history.back();
    };
  }, [open]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
      sfx.toggle();
    } catch {
      setTorch(null);
    }
  };

  const shoot = async () => {
    const v = videoRef.current;
    if (!v || state !== 'live' || busy || !v.videoWidth) return;
    setBusy(true);
    sfx.shutter();
    setFlash(Date.now());
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth;
    canvas.height = v.videoHeight;
    canvas.getContext('2d')!.drawImage(v, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) return setBusy(false);
    // Let the flash land before handing over to the scan.
    window.setTimeout(() => onCapture(new File([blob], 'meal.jpg', { type: 'image/jpeg' }), hint.trim() || undefined), 160);
  };

  const relog = (f: FoodEntry) => {
    const day = date ?? today();
    const copy: FoodEntry = { ...f, id: crypto.randomUUID(), date: day, time: Date.now(), meal: day === today() ? mealForNow() : f.meal, source: 'repeat', needsReview: false };
    actions.saveFood(copy);
    sfx.pop();
    toast({ text: `${f.title} logged again`, action: { label: 'Undo', run: () => actions.deleteFood(copy.id) } });
    onClose();
  };

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[55] bg-[#0f0e14] text-white flex flex-col" initial={{ opacity: 0, scale: 1.04 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 1.03, transition: { duration: 0.18 } }} transition={{ type: 'spring', stiffness: 320, damping: 32 }}>
          {/* Top bar */}
          <div className="pt-safe px-4 flex items-center justify-between shrink-0">
            <button type="button" onClick={() => (sfx.tap(), onClose())} className="size-10 my-2 rounded-full bg-white/10 grid place-items-center" aria-label="Close camera">
              <X size={18} weight="bold" />
            </button>
            <button
              type="button"
              onClick={() => (sfx.tap(), setHinting((h) => !h))}
              className={cx('h-9 max-w-[52vw] px-3.5 rounded-full t-foot flex items-center gap-1.5', hint.trim() ? 'bg-white text-[#0f0e14]' : 'bg-white/10')}
              aria-label="Add a note about this meal"
            >
              <NotePencil size={15} weight={hint.trim() ? 'fill' : 'regular'} className="shrink-0" />
              <span className="truncate">{hint.trim() || 'Add note'}</span>
            </button>
            {torch !== null ? (
              <button type="button" onClick={toggleTorch} className={cx('size-10 my-2 rounded-full grid place-items-center', torch ? 'bg-amber text-ink' : 'bg-white/10')} aria-label={torch ? 'Turn torch off' : 'Turn torch on'}>
                {torch ? <Lightning size={18} weight="fill" /> : <LightningSlash size={18} />}
              </button>
            ) : (
              <span className="size-10 my-2" />
            )}
          </div>

          {/* Viewfinder: sized to the camera's own frame so nothing is cropped away */}
          <div className="relative flex-1 min-h-0 grid place-items-center" style={{ containerType: 'size' }}>
          <div className="relative rounded-[28px] overflow-hidden bg-black" style={{ width: `min(100cqw, calc(100cqh * ${ratio}))`, aspectRatio: String(ratio), containerType: 'size' }}>
            <video
              ref={videoRef}
              playsInline
              muted
              autoPlay
              onLoadedMetadata={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
              }}
              onResize={(e) => {
                const v = e.currentTarget;
                if (v.videoWidth && v.videoHeight) setRatio(v.videoWidth / v.videoHeight);
              }}
              className={cx('absolute inset-0 w-full h-full object-cover transition-opacity duration-300', state === 'live' ? 'opacity-100' : 'opacity-0')}
            />

            {state === 'live' && (
              <>
                {/* Plate guide: dim everything outside the circle */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background: 'rgb(15 14 20 / 0.62)',
                    WebkitMaskImage: 'radial-gradient(circle at 50% 46%, transparent min(39cqmin, 190px), black calc(min(39cqmin, 190px) + 1px))',
                    maskImage: 'radial-gradient(circle at 50% 46%, transparent min(39cqmin, 190px), black calc(min(39cqmin, 190px) + 1px))',
                  }}
                />
                <motion.div
                  className="absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/80 pointer-events-none"
                  style={{ width: 'min(78cqmin, 380px)', height: 'min(78cqmin, 380px)' }}
                  initial={{ scale: 1.15, opacity: 0 }}
                  animate={{ scale: [1, 1.015, 1], opacity: 1 }}
                  transition={{ scale: { repeat: Infinity, duration: 2.4, ease: 'easeInOut' }, opacity: { duration: 0.3 } }}
                />
                <div className="absolute inset-x-0 top-[calc(46%+min(39cqmin,190px)+16px)] text-center t-foot text-white/80 pointer-events-none">Fit your plate in the circle</div>
              </>
            )}

            {state === 'starting' && (
              <div className="absolute inset-0 grid place-items-center">
                <div className="flex flex-col items-center gap-3">
                  <Oyo pose="camera" size={120} float />
                  <span className="t-sub text-white/70">Opening camera…</span>
                </div>
              </div>
            )}

            {(state === 'denied' || state === 'unsupported') && (
              <div className="absolute inset-0 grid place-items-center px-8">
                <div className="flex flex-col items-center text-center gap-2">
                  <span className="size-14 rounded-full bg-white/10 grid place-items-center">
                    <CameraSlash size={26} />
                  </span>
                  <div className="t-headline mt-1">{state === 'denied' ? 'Camera access is off' : "Camera isn't available here"}</div>
                  <p className="t-sub text-white/60 max-w-[30ch]">{state === 'denied' ? 'Allow camera access in Settings.' : 'Use your phone camera instead.'}</p>
                  <button type="button" onClick={() => (sfx.tap(), onNative())} className="mt-4 h-11 px-5 rounded-full bg-white text-ink t-callout !font-semibold">
                    Use phone camera
                  </button>
                </div>
              </div>
            )}

            {/* Optional hint for the AI, typed before the shot */}
            <AnimatePresence>
              {hinting && (
                <motion.div className="absolute inset-x-3 top-3 z-10" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
                  <input
                    autoFocus
                    value={hint}
                    onChange={(e) => setHint(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && setHinting(false)}
                    onBlur={() => setHinting(false)}
                    placeholder="e.g. chicken biryani, 3 eggs, no oil"
                    enterKeyHint="done"
                    className="w-full h-12 px-4 rounded-2xl bg-black/60 backdrop-blur text-white placeholder:text-white/50 outline-none text-[16px]"
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {/* Shutter flash */}
            <AnimatePresence>{flash > 0 && <motion.div key={flash} className="absolute inset-0 bg-white pointer-events-none" initial={{ opacity: 0.9 }} animate={{ opacity: 0 }} transition={{ duration: 0.35 }} />}</AnimatePresence>

            {/* Lens switch */}
            {state === 'live' && ultraVia && (
              <div className="absolute inset-x-0 bottom-16 flex justify-center pointer-events-none">
                <div className="pointer-events-auto h-9 p-1 rounded-full bg-black/45 backdrop-blur flex items-center gap-1">
                  {(['ultra', 'wide'] as const).map((l) => (
                    <button
                      key={l}
                      type="button"
                      onClick={() => l !== lens && switchLens()}
                      className={cx('h-7 min-w-7 px-1.5 rounded-full t-cap num grid place-items-center transition-colors', l === lens ? 'bg-white/90 text-[#0f0e14] !font-semibold' : 'text-white/85')}
                      aria-label={l === 'ultra' ? 'Ultra wide lens' : 'Main lens'}
                      aria-pressed={l === lens}
                    >
                      {l === 'ultra' ? (l === lens ? '0.5×' : '.5') : l === lens ? '1×' : '1'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Recent meals */}
            {recent.length > 0 && (
              <div className="absolute inset-x-0 bottom-4 flex justify-center">
                <button type="button" onClick={() => (sfx.tap(), setTray((t) => !t))} className="h-9 pl-1.5 pr-3 rounded-full bg-black/45 backdrop-blur flex items-center gap-2 t-foot">
                  <span className="flex -space-x-2">
                    {recent.slice(0, 3).map((f) => (
                      <span key={f.id} className="size-6 rounded-full overflow-hidden border-2 border-[#0f0e14] bg-white/20">
                        {f.thumb && <img src={f.thumb} alt="" className="w-full h-full object-cover" />}
                      </span>
                    ))}
                  </span>
                  Recent meals
                  <motion.span animate={{ rotate: tray ? 180 : 0 }}>
                    <CaretUp size={12} weight="bold" />
                  </motion.span>
                </button>
              </div>
            )}
            <AnimatePresence>
              {tray && (
                <motion.div className="absolute inset-x-0 bottom-0 pb-16 pt-4 bg-gradient-to-t from-black/85 via-black/60 to-transparent" initial={{ opacity: 0, y: 30 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 30 }}>
                  <div className="px-4 scroll-px-4 flex gap-2.5 overflow-x-auto no-scrollbar">
                    {recent.map((f) => (
                      <button key={f.id} type="button" onClick={() => relog(f)} className="shrink-0 w-[112px] text-left">
                        <span className="block aspect-square rounded-[18px] overflow-hidden bg-white/10">{f.thumb && <img src={f.thumb} alt="" className="w-full h-full object-cover" />}</span>
                        <span className="block t-foot mt-1.5 truncate">{f.title}</span>
                        <span className="block t-cap !font-medium text-white/60 num">{Math.round(sumItems(f.items).kcal)} kcal · tap to log</span>
                      </button>
                    ))}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          </div>

          {/* Controls */}
          <div className="pb-safe shrink-0">
            <div className="h-[124px] flex items-center justify-around px-6">
              <button type="button" onClick={() => (sfx.tap(), onGallery(hint.trim() || undefined))} className="w-16 flex flex-col items-center gap-1.5 text-white/85">
                <ImageSquare size={24} weight="fill" />
                <span className="t-cap !font-medium">Gallery</span>
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.9 }}
                onClick={shoot}
                disabled={state !== 'live' || busy}
                className="relative size-[76px] rounded-full bg-white grid place-items-center disabled:opacity-40"
                aria-label="Take photo"
              >
                <span className="absolute inset-[5px] rounded-full border-[3px] border-[#0f0e14]" />
              </motion.button>
              <button type="button" onClick={() => (sfx.tap(), onType())} className="w-16 flex flex-col items-center gap-1.5 text-white/85">
                <TextAa size={24} weight="bold" />
                <span className="t-cap !font-medium">Type</span>
              </button>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
