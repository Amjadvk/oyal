import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { onReact } from './bus';
import { BODY, EYE, FACES, MOUTH_SCALE, MOUTH_Y, lobeShape, mouthCurves, type Face, type Mood } from './moods';
import { sfx } from '../lib/sound';

/*
 * Oyo's live body: one WebGL renderer for the whole app. Screens don't get their own context — the canvas
 * moves to whichever host mounted last (Today header → coach sheet → back), because iOS caps WebGL contexts
 * and drops them under memory pressure. The loop only runs while a host is on screen and the app is visible.
 */

const DEPTH = 0.74; // front-to-back flattening
const WIDTH = 1.04;
const frontZ = (x: number, y: number) => DEPTH * Math.sqrt(Math.max(0, 1 - (x / WIDTH) ** 2 - y * y));

const BODY_VERT = /* glsl */ `
  varying vec3 vObj;
  varying vec3 vN;
  varying vec3 vView;
  void main() {
    vObj = position;
    vN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const BODY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uBottom;
  uniform float uGlow;
  varying vec3 vObj;
  varying vec3 vN;
  varying vec3 vView;
  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
  }
  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vView);
    // One long, seamless blend over the whole body: sky blue → lilac → candy pink (quadratic Bezier, no bands).
    float t = clamp((0.92 - vObj.y) / 1.84, 0.0, 1.0);
    t = t * t * (3.0 - 2.0 * t);
    vec3 col = (1.0 - t) * (1.0 - t) * uTop + 2.0 * t * (1.0 - t) * uMid + t * t * uBottom;
    // Very soft wrapped light: a puffy, matte-soft volume, never dark.
    vec3 l = normalize(vec3(-0.45, 0.75, 0.6));
    float diff = dot(n, l) * 0.5 + 0.5;
    col *= 0.86 + 0.2 * diff;
    // Milky light through the edges.
    float rim = pow(1.0 - max(dot(n, v), 0.0), 2.4);
    col = mix(col, col * 1.12 + 0.05, rim * 0.45);
    // One broad, soft sheen (no hard specular spot).
    vec3 h = normalize(l + v);
    col += vec3(1.0) * pow(max(dot(n, h), 0.0), 14.0) * 0.16;
    col += uGlow * 0.08;
    // Fine grain on the surface.
    col += (hash(floor(gl_FragCoord.xy)) - 0.5) * 0.028;
    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function radialTexture(inner: string, outer: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

class Engine {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
  private root = new THREE.Group(); // bob + tilt
  private body = new THREE.Group(); // squash & stretch
  private bodyMesh: THREE.Mesh;
  private bodyMat: THREE.ShaderMaterial;
  private base: Float32Array;
  private vCos: Float32Array; // lobe profile per vertex
  private vS3: Float32Array; // sin 3θ
  private vC3: Float32Array; // cos 3θ
  private vRxy: Float32Array;
  private eyes: { g: THREE.Group; sclera: THREE.Mesh; pupil: THREE.Mesh; shine: THREE.Mesh; x: number }[] = [];
  private mouth: THREE.Mesh;
  private tongue: THREE.Mesh;
  private blush: THREE.Mesh[] = [];
  private shadow: THREE.Mesh;

  private hosts: HTMLElement[] = [];
  private hostMood = new Map<HTMLElement, Mood | undefined>();
  private ro = new ResizeObserver(() => this.resize());
  private io: IntersectionObserver;
  private onScreen = true;
  private raf = 0;
  private last = 0;
  private t = 0;
  private failed = false;
  private failListeners = new Set<() => void>();

  private face: Face = { ...FACES.idle };
  private temp: { mood: Mood; until: number } | null = null;
  private jig = 0;
  private jigV = 0;
  private look = { x: 0, y: 0, tx: 0, ty: 0, until: 0 };
  private nextBlink = 1.5;
  private blink = 0; // 0..1 closing amount
  private nextGlance = 3;
  private hop = 0;
  private reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:manipulation;';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.camera.position.set(0, 0.05, 6.4);
    this.camera.lookAt(0, -0.05, 0);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.5));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(-2, 3, 4);
    this.scene.add(key);

    // Body — a welded sphere we reshape on the CPU each frame (cheap at this size, and keeps normals right).
    let geo: THREE.BufferGeometry = new THREE.SphereGeometry(1, 96, 64);
    geo.deleteAttribute('uv');
    geo = mergeVertices(geo);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    this.base = Float32Array.from(pos.array as Float32Array);
    const n = pos.count;
    this.vCos = new Float32Array(n);
    this.vS3 = new Float32Array(n);
    this.vC3 = new Float32Array(n);
    this.vRxy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = this.base[i * 3];
      const y = this.base[i * 3 + 1];
      const th = Math.atan2(y, x);
      this.vCos[i] = lobeShape(th);
      this.vS3[i] = Math.sin(3 * th);
      this.vC3[i] = Math.cos(3 * th);
      this.vRxy[i] = Math.hypot(x, y);
    }
    this.bodyMat = new THREE.ShaderMaterial({
      vertexShader: BODY_VERT,
      fragmentShader: BODY_FRAG,
      uniforms: {
        uTop: { value: new THREE.Color(BODY.top) },
        uMid: { value: new THREE.Color(BODY.mid) },
        uBottom: { value: new THREE.Color(BODY.bottom) },
        uGlow: { value: 0 },
      },
    });
    // The shader writes display colours directly; keep three from converting them.
    for (const u of ['uTop', 'uMid', 'uBottom']) (this.bodyMat.uniforms[u].value as THREE.Color).convertLinearToSRGB();
    this.bodyMesh = new THREE.Mesh(geo, this.bodyMat);
    this.body.add(this.bodyMesh);

    // Eyes: glossy white, big dark pupils, a catch-light that stays put while the pupil looks around.
    const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.28, metalness: 0 });
    const black = new THREE.MeshStandardMaterial({ color: 0x15172b, roughness: 0.18, metalness: 0 });
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sphere = new THREE.SphereGeometry(1, 32, 24);
    for (const x of [-EYE.x, EYE.x]) {
      const g = new THREE.Group();
      g.position.set(x, EYE.y, frontZ(x, EYE.y) - 0.045);
      // Only slightly angled to the surface; a stronger turn made the pupils diverge.
      g.rotation.set(-0.06, x * 0.3, 0);
      const sclera = new THREE.Mesh(sphere, white);
      sclera.scale.set(EYE.rx, EYE.ry, 0.1);
      const pupil = new THREE.Mesh(sphere, black);
      pupil.scale.set(EYE.prx, EYE.pry, 0.06);
      pupil.position.z = 0.065;
      const shine = new THREE.Mesh(sphere, shineMat);
      shine.scale.setScalar(0.037);
      shine.position.set(0.045, 0.06, 0.12);
      g.add(sclera, pupil, shine);
      this.body.add(g);
      this.eyes.push({ g, sclera, pupil, shine, x });
    }

    // Mouth: a filled shape between two curves, rebuilt as the mood changes, bent onto the body's surface.
    // Drawn over the body without depth testing: the body wobbles in and out, and a depth-tested mouth got half buried.
    const flat = (color: string) => new THREE.MeshBasicMaterial({ color: new THREE.Color(color), depthTest: false, depthWrite: false });
    this.mouth = new THREE.Mesh(new THREE.BufferGeometry(), flat(BODY.ink));
    this.tongue = new THREE.Mesh(new THREE.BufferGeometry(), flat('#ff7aa8'));
    this.mouth.renderOrder = 5;
    this.tongue.renderOrder = 6;
    this.body.add(this.mouth, this.tongue);

    // Cheeks.
    const blushTex = radialTexture('rgba(255,120,170,0.9)', 'rgba(255,120,170,0)');
    for (const x of [-0.5, 0.5]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.17), new THREE.MeshBasicMaterial({ map: blushTex, transparent: true, depthWrite: false, opacity: 0.4 }));
      m.position.set(x, -0.07, frontZ(x, -0.07) + 0.012);
      m.rotation.y = x * 1.1;
      this.body.add(m);
      this.blush.push(m);
    }

    // Soft contact shadow.
    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 0.7),
      new THREE.MeshBasicMaterial({ map: radialTexture('rgba(90,80,160,0.32)', 'rgba(90,80,160,0)'), transparent: true, depthWrite: false }),
    );
    this.shadow.position.set(0, -1.17, 0);
    this.shadow.rotation.x = -Math.PI / 2.4;
    this.scene.add(this.shadow);

    this.root.add(this.body);
    this.scene.add(this.root);

    this.io = new IntersectionObserver((entries) => {
      const top = this.hosts.at(-1);
      for (const e of entries) if (e.target === top) this.onScreen = e.isIntersecting;
      this.kick();
    });

    this.canvas.addEventListener('pointerdown', () => this.poke());
    this.canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      this.fail();
    });
    window.addEventListener('pointermove', (e) => this.pointer(e.clientX, e.clientY), { passive: true });
    window.addEventListener('pointerdown', (e) => this.pointer(e.clientX, e.clientY), { passive: true });
    document.addEventListener('visibilitychange', () => this.kick());
    onReact((mood, ms) => this.react(mood, ms));
    this.updateMouth(true);
  }

  /* ───────── hosting ───────── */

  attach(host: HTMLElement, mood?: Mood) {
    this.hosts = this.hosts.filter((h) => h !== host);
    this.hosts.push(host);
    this.hostMood.set(host, mood);
    this.mount();
  }

  detach(host: HTMLElement) {
    this.hosts = this.hosts.filter((h) => h !== host);
    this.hostMood.delete(host);
    this.ro.unobserve(host);
    this.io.unobserve(host);
    this.mount();
  }

  setHostMood(host: HTMLElement, mood?: Mood) {
    this.hostMood.set(host, mood);
  }

  private mount() {
    const top = this.hosts.at(-1);
    this.ro.disconnect();
    this.io.disconnect();
    if (!top) {
      this.canvas.remove();
      this.kick();
      return;
    }
    if (this.canvas.parentElement !== top) top.appendChild(this.canvas);
    this.ro.observe(top);
    this.io.observe(top);
    this.onScreen = true;
    this.resize();
    this.kick();
  }

  private resize() {
    const top = this.hosts.at(-1);
    if (!top) return;
    const w = Math.max(1, top.clientWidth);
    const h = Math.max(1, top.clientHeight);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // Keep the whole body in frame whatever the host's shape.
    const fit = Math.max(1, 1 / this.camera.aspect);
    this.camera.position.z = 6.4 * fit;
    this.camera.updateProjectionMatrix();
    this.frame(0);
  }

  onFail(fn: () => void) {
    this.failListeners.add(fn);
    if (this.failed) fn();
    return () => this.failListeners.delete(fn);
  }

  private fail() {
    this.failed = true;
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.failListeners.forEach((f) => f());
  }

  get ok() {
    return !this.failed;
  }

  /* ───────── behaviour ───────── */

  react(mood: Mood, ms = 1800) {
    this.temp = { mood, until: performance.now() + ms };
    if (mood === 'excited' || mood === 'happy') this.jigV -= 3.5;
    if (mood === 'surprised') this.jigV += 3;
    this.kick();
  }

  poke() {
    this.jigV -= 6;
    const pick = (['happy', 'excited', 'surprised', 'happy'] as const)[Math.floor(Math.random() * 4)];
    sfx.oyo(pick);
    this.react(pick, 1300);
  }

  private pointer(cx: number, cy: number) {
    const top = this.hosts.at(-1);
    if (!top || !this.onScreen) return;
    const r = top.getBoundingClientRect();
    const span = Math.max(window.innerWidth, window.innerHeight) * 0.5;
    this.look.tx = Math.max(-1, Math.min(1, (cx - (r.left + r.width / 2)) / span));
    this.look.ty = Math.max(-1, Math.min(1, -(cy - (r.top + r.height / 2)) / span));
    this.look.until = performance.now() + 2200;
  }

  private restingMood(): Mood {
    const top = this.hosts.at(-1);
    const m = top ? this.hostMood.get(top) : undefined;
    if (m) return m;
    const h = new Date().getHours();
    return h >= 23 || h < 6 ? 'sleepy' : 'idle';
  }

  /* ───────── loop ───────── */

  private kick() {
    const run = !this.failed && this.hosts.length > 0 && this.onScreen && document.visibilityState === 'visible';
    if (run && !this.raf) {
      this.last = performance.now();
      this.raf = requestAnimationFrame(this.tick);
    } else if (!run && this.raf) {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
    }
  }

  private tick = (now: number) => {
    this.raf = 0;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.frame(dt);
    this.kick();
  };

  private frame(dt: number) {
    const now = performance.now();
    this.t += dt;
    const t = this.t;
    const calm = this.reduced ? 0.3 : 1;

    // Mood → target face, eased.
    if (this.temp && now > this.temp.until) this.temp = null;
    const mood = this.temp?.mood ?? this.restingMood();
    const target = FACES[mood];
    const k = 1 - Math.exp(-dt * 7);
    const f = this.face;
    (Object.keys(f) as (keyof Face)[]).forEach((key) => (f[key] = lerp(f[key], target[key], k)));
    if (dt === 0) Object.assign(f, target);

    // Jelly spring (taps, reactions).
    const acc = -170 * this.jig - 7.5 * this.jigV;
    this.jigV += acc * dt;
    this.jig += this.jigV * dt;

    // Hops when excited.
    this.hop = mood === 'excited' && !this.reduced ? Math.abs(Math.sin(t * 7)) * 0.14 : lerp(this.hop, 0, k);

    const breathe = Math.sin(t * 1.7 * f.bob) * 0.014 * calm;
    const sy = 1 + this.jig * 0.11 + breathe;
    const sx = 1 - this.jig * 0.065 - breathe * 0.5;
    this.body.scale.set(sx, sy, sx);
    this.root.position.y = Math.sin(t * 1.7 * f.bob) * 0.045 * calm + this.hop - 0.05;

    // Where to look: the pointer if it moved recently, otherwise the mood's resting gaze plus the odd glance.
    if (now > this.look.until) {
      this.nextGlance -= dt;
      if (this.nextGlance < 0 && !this.reduced && (mood === 'idle' || mood === 'listening')) {
        this.look.tx = (Math.random() - 0.5) * 1.2;
        this.look.ty = (Math.random() - 0.5) * 0.7;
        this.look.until = now + 900;
        this.nextGlance = 3 + Math.random() * 4;
      } else if (this.nextGlance >= 0) {
        this.look.tx = f.px;
        this.look.ty = f.py;
      }
    }
    const lk = 1 - Math.exp(-dt * 10);
    this.look.x = lerp(this.look.x, this.look.tx, lk);
    this.look.y = lerp(this.look.y, this.look.ty, lk);
    this.root.rotation.set(-this.look.y * 0.12, this.look.x * 0.22, f.tilt + Math.sin(t * 0.9) * 0.025 * calm);

    // Blinks.
    this.nextBlink -= dt;
    if (this.nextBlink < 0) {
      this.blink = 1;
      this.nextBlink = 2.2 + Math.random() * 3.5;
    }
    this.blink = Math.max(0, this.blink - dt * 7);
    const blinkAmt = Math.sin(this.blink * Math.PI); // 0 → 1 → 0
    const open = Math.max(0.06, f.eyeY * (1 - blinkAmt * 0.94));
    for (const e of this.eyes) {
      const op = e.x < 0 ? Math.max(0.06, open * (1 - f.squint)) : open;
      // Tilt the white only, so both pupils keep looking the same way.
      e.sclera.rotation.z = (e.x < 0 ? 1 : -1) * f.eyeTilt;
      const comp = -Math.sin(e.g.rotation.y); // undo the small surface angle so pupils line up from the front
      e.sclera.scale.set(EYE.rx * f.eyeS, EYE.ry * f.eyeS * op, 0.1);
      e.pupil.scale.set(EYE.prx * f.eyeS, Math.min(EYE.pry * f.eyeS, EYE.ry * f.eyeS * op * 0.95), 0.06);
      e.pupil.position.set(this.look.x * 0.07 + comp * 0.065, this.look.y * 0.075 * op, 0.065);
      e.shine.visible = op > 0.35;
      e.shine.position.set(0.045 + this.look.x * 0.06 + comp * 0.12, 0.06 * op + this.look.y * 0.06 * op, 0.12);
    }
    for (const b of this.blush) (b.material as THREE.MeshBasicMaterial).opacity = f.blush * 0.7;

    // Body surface: lobes + a slow jelly wobble.
    const lobe = f.lobe + this.jig * 0.05;
    const pos = this.bodyMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    const ct = Math.cos(t * 2.1);
    const st = Math.sin(t * 2.1);
    const wobAmp = 0.016 * calm + Math.abs(this.jig) * 0.04;
    for (let i = 0, n = pos.count; i < n; i++) {
      const bx = this.base[i * 3];
      const by = this.base[i * 3 + 1];
      const bz = this.base[i * 3 + 2];
      const rxy = this.vRxy[i];
      const wob = 1 + wobAmp * (this.vS3[i] * ct + this.vC3[i] * st) * rxy + 0.01 * calm * Math.sin(by * 5 + t * 1.6);
      const r = (1 + lobe * this.vCos[i] * rxy) * wob;
      arr[i * 3] = bx * r * WIDTH;
      arr[i * 3 + 1] = by * r;
      arr[i * 3 + 2] = bz * DEPTH * wob;
    }
    pos.needsUpdate = true;
    this.bodyMesh.geometry.computeVertexNormals();
    this.bodyMat.uniforms.uGlow.value = Math.max(0, -this.jig);

    this.updateMouth(false, mood === 'talking' ? t : -1);

    const lift = this.root.position.y + 0.05;
    this.shadow.scale.set(1 - lift * 0.9, 1, 1);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = 1 - lift * 2;

    this.renderer.render(this.scene, this.camera);
  }

  private mouthKey = '';

  private updateMouth(force: boolean, talkT = -1) {
    const f = this.face;
    let ml = f.ml;
    if (talkT >= 0) ml -= 0.075 * Math.abs(Math.sin(talkT * 9)) * (0.6 + 0.4 * Math.sin(talkT * 2.3));
    const S = MOUTH_SCALE;
    const mu = f.mu * S;
    ml = Math.min(ml * S, mu - 0.026);
    const w = f.mw * S;
    const key = `${w.toFixed(3)}|${mu.toFixed(3)}|${ml.toFixed(3)}`;
    if (!force && key === this.mouthKey) return;
    this.mouthKey = key;
    const y0 = -MOUTH_Y;

    const s = new THREE.Shape();
    const [up, lo] = mouthCurves(w, mu, ml);
    s.moveTo(-w / 2, 0);
    s.bezierCurveTo(up[0], up[1], up[2], up[3], w / 2, 0);
    s.bezierCurveTo(lo[0], lo[1], lo[2], lo[3], -w / 2, 0);
    const geo = new THREE.ShapeGeometry(s, 24);
    this.bend(geo, y0, 0.006);
    this.mouth.geometry.dispose();
    this.mouth.geometry = geo;

    const gap = mu - ml;
    this.tongue.visible = gap > 0.09;
    if (this.tongue.visible) {
      // Sits inside the bottom of the mouth.
      const ry = Math.min(0.04, gap * 0.2);
      const rx = w * 0.24;
      const ts = new THREE.Shape();
      ts.absellipse(0, ml + ry * 1.35, rx, ry, 0, Math.PI * 2, false, 0);
      const tg = new THREE.ShapeGeometry(ts, 16);
      this.bend(tg, y0, 0.009);
      this.tongue.geometry.dispose();
      this.tongue.geometry = tg;
    }
  }

  /** Lays a flat face feature onto the curved front of the body. */
  private bend(geo: THREE.BufferGeometry, y0: number, lift: number) {
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i) + y0;
      p.setXYZ(i, x, y, frontZ(x, y) + lift);
    }
  }
}

let engine: Engine | null | undefined;

/** The shared companion engine, or null when this device can't do WebGL. */
export function getEngine(): Engine | null {
  if (engine !== undefined) return engine;
  try {
    engine = new Engine();
  } catch {
    engine = null;
  }
  return engine;
}

export type { Engine };
