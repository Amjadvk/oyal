import { useCallback, useEffect, useRef, useState } from 'react';
import { openMic, parkMic } from './media';

const MAX_MS = 5 * 60 * 1000;

function pickMime() {
  const options = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus'];
  return options.find((m) => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported?.(m)) ?? '';
}

const blobToDataUrl = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });

/** Records the mic to a data URL, exposing a live 0–1 level for a waveform. */
export function useRecorder() {
  const [state, setState] = useState<'idle' | 'recording' | 'denied' | 'unsupported'>(() =>
    typeof navigator !== 'undefined' && 'mediaDevices' in navigator && typeof MediaRecorder !== 'undefined' ? 'idle' : 'unsupported',
  );
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const chunks = useRef<Blob[]>([]);
  const raf = useRef<number | undefined>(undefined);
  const ctx = useRef<AudioContext | null>(null);
  const started = useRef(0);
  const resolveStop = useRef<((v: string | null) => void) | null>(null);

  const cleanup = useCallback(() => {
    cancelAnimationFrame(raf.current!);
    // Keep the mic stream (tracks off) so the next recording doesn't re-ask for permission.
    if (stream.current) parkMic();
    stream.current = null;
    void ctx.current?.close().catch(() => {});
    ctx.current = null;
    setLevel(0);
  }, []);

  useEffect(() => () => cleanup(), [cleanup]);

  const start = useCallback(async () => {
    try {
      const s = await openMic();
      stream.current = s;
      const mime = pickMime();
      const r = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 64_000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = async () => {
        const blob = new Blob(chunks.current, { type: r.mimeType || mime || 'audio/mp4' });
        cleanup();
        setState('idle');
        resolveStop.current?.(blob.size > 1500 ? await blobToDataUrl(blob) : null);
        resolveStop.current = null;
      };
      r.start(250);
      rec.current = r;
      started.current = Date.now();
      setElapsed(0);
      setState('recording');

      // Live input level for the waveform.
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ac = new AC();
      ctx.current = ac;
      const an = ac.createAnalyser();
      an.fftSize = 512;
      ac.createMediaStreamSource(s).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const tick = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 4));
        const ms = Date.now() - started.current;
        setElapsed(ms);
        if (ms >= MAX_MS && r.state === 'recording') r.stop();
        raf.current = requestAnimationFrame(tick);
      };
      tick();
      return true;
    } catch (e) {
      cleanup();
      setState((e as Error).name === 'NotAllowedError' ? 'denied' : 'unsupported');
      return false;
    }
  }, [cleanup]);

  /** Stop and get the recording as a data URL (null if nothing useful was captured). */
  const stop = useCallback(
    () =>
      new Promise<string | null>((resolve) => {
        if (!rec.current || rec.current.state !== 'recording') return resolve(null);
        resolveStop.current = resolve;
        rec.current.stop();
      }),
    [],
  );

  const cancel = useCallback(() => {
    resolveStop.current = null;
    if (rec.current?.state === 'recording') {
      rec.current.onstop = () => {
        cleanup();
        setState('idle');
      };
      rec.current.stop();
    }
  }, [cleanup]);

  return { state, level, elapsed, start, stop, cancel };
}
