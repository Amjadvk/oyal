// Camera and mic streams that outlive a single screen.
// iOS home-screen apps ask for permission on every getUserMedia call, so instead of stopping the
// stream on close we disable its tracks (the hardware and the indicator turn off) and hand the same
// stream back next time. Re-enabling a granted track never prompts.

export type Lens = 'wide' | 'ultra';

const KEEP_MS = 30 * 60 * 1000;
const LENS_KEY = 'oyal.cam.lens';

interface Held {
  stream: MediaStream;
  key: string;
  timer?: number;
}

let cam: Held | null = null;
let mic: Held | null = null;

const live = (h: Held | null) => !!h && h.stream.getTracks().every((t) => t.readyState === 'live');

function take(h: Held) {
  clearTimeout(h.timer);
  h.stream.getTracks().forEach((t) => (t.enabled = true));
  return h.stream;
}

function park(h: Held | null, drop: () => void) {
  if (!h) return;
  h.stream.getTracks().forEach((t) => (t.enabled = false));
  clearTimeout(h.timer);
  h.timer = window.setTimeout(() => {
    h.stream.getTracks().forEach((t) => t.stop());
    drop();
  }, KEEP_MS);
}

function stop(h: Held | null) {
  if (!h) return;
  clearTimeout(h.timer);
  h.stream.getTracks().forEach((t) => t.stop());
}

/* ── Camera ── */

export const savedLens = (): Lens => {
  try {
    return localStorage.getItem(LENS_KEY) === 'ultra' ? 'ultra' : 'wide';
  } catch {
    return 'wide';
  }
};

export const saveLens = (l: Lens) => {
  try {
    if (l === 'ultra') localStorage.setItem(LENS_KEY, 'ultra');
    else localStorage.removeItem(LENS_KEY);
  } catch {
    /* private mode */
  }
};

/** Back cameras by lens, once permission is granted (labels are empty before that). */
export async function backLenses(): Promise<{ wide?: string; ultra?: string }> {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    const back = devs.filter((d) => /back|rear|environment/i.test(d.label));
    const ultra = back.find((d) => /ultra ?wide/i.test(d.label));
    // iOS calls the 1x lens plain "Back Camera"; prefer it over the virtual dual/triple devices.
    const wide = back.find((d) => /^back camera$/i.test(d.label.trim())) ?? back.find((d) => !/ultra|tele|dual|triple/i.test(d.label));
    return { wide: wide?.deviceId, ultra: ultra?.deviceId };
  } catch {
    return {};
  }
}

// A 4:3 frame like the native camera, so the viewfinder isn't cropped into a tight close-up.
const frame = { width: { ideal: 1920 }, aspectRatio: { ideal: 4 / 3 } };

export async function openCamera(want: Lens): Promise<MediaStream> {
  const lenses = live(cam) || want === 'ultra' ? await backLenses() : {};
  // No separate ultra-wide camera: open the main one (the screen may still zoom it out).
  const lens = want === 'ultra' && !lenses.ultra ? 'wide' : want;
  if (live(cam) && cam!.key === lens) return take(cam!);
  const id = lens === 'ultra' ? lenses.ultra : lenses.wide;
  const video: MediaTrackConstraints = id ? { deviceId: { exact: id }, ...frame } : { facingMode: { ideal: 'environment' }, ...frame };
  // Release the old lens first: some phones can't run two back cameras at once.
  stop(cam);
  cam = null;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
  cam = { stream, key: lens };
  return stream;
}

export const parkCamera = () => park(cam, () => (cam = null));

/* ── Microphone ── */

export async function openMic(): Promise<MediaStream> {
  if (live(mic)) return take(mic!);
  stop(mic);
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  mic = { stream, key: 'mic' };
  return stream;
}

export const parkMic = () => park(mic, () => (mic = null));
