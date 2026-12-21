// Oyo, the jelly companion. Shared by the live WebGL body (engine.ts) and the static SVG stand-in (Still.tsx)
// so both always have the same silhouette and faces.

export type Mood = 'idle' | 'happy' | 'excited' | 'thinking' | 'concerned' | 'sad' | 'surprised' | 'sleepy' | 'listening' | 'talking';

/** Silhouette: a puffy five-lobed cloud, one lobe on top and a soft dip at the bottom. */
export const LOBES = 5;
export const LOBE_AMP = 0.15;
export const LOBE_PHASE = Math.PI / 2;
/** Scalloped profile: round puffs with soft pinches between them (not a star's pointed tips). Range ≈ -0.62..0.38. */
export const lobeShape = (theta: number) => Math.pow(Math.abs(Math.cos((LOBES * (theta - LOBE_PHASE)) / 2)), 0.8) - 0.62;
export const lobeRadius = (theta: number, amp = LOBE_AMP) => 1 + amp * lobeShape(theta);

export interface Face {
  /** Mouth width and the mid-point heights of its upper and lower edges (negative = down). */
  mw: number;
  mu: number;
  ml: number;
  /** Eye openness (1 = round, 0 = shut) and size. */
  eyeY: number;
  eyeS: number;
  /** Where the pupils rest, -1..1. */
  px: number;
  py: number;
  /** Head tilt (radians), idle bob speed, lobe puffiness. */
  tilt: number;
  bob: number;
  lobe: number;
  /** Cheek blush 0..1. */
  blush: number;
  /** Eye tilt: positive lifts the inner corners (worried/sad), negative the outer (cheeky). */
  eyeTilt: number;
  /** Extra squint on Oyo's left eye (a thinking/skeptical look). */
  squint: number;
}

const base: Face = { mw: 0.24, mu: -0.03, ml: -0.075, eyeY: 1, eyeS: 1, px: 0, py: 0, tilt: 0, bob: 1, lobe: LOBE_AMP, blush: 0.35, eyeTilt: 0, squint: 0 };

export const FACES: Record<Mood, Face> = {
  idle: base,
  listening: { ...base, mw: 0.2, px: 0.1, py: -0.85, tilt: 0.05 },
  talking: { ...base, mw: 0.24, mu: -0.02, ml: -0.12 },
  happy: { ...base, mw: 0.32, mu: -0.035, ml: -0.17, eyeY: 0.55, bob: 1.5, blush: 0.6, eyeTilt: -0.12 },
  excited: { ...base, mw: 0.34, mu: -0.05, ml: -0.21, eyeY: 0.5, eyeS: 1.08, bob: 2.4, lobe: 0.18, blush: 0.75, eyeTilt: -0.15 },
  thinking: { ...base, mw: 0.12, mu: 0.01, ml: -0.03, px: 0.75, py: 0.8, tilt: 0.12, bob: 0.6, squint: 0.4 },
  concerned: { ...base, mw: 0.25, mu: 0.04, ml: 0.0, eyeY: 0.8, py: -0.2, tilt: -0.06, lobe: 0.13, blush: 0.15, eyeTilt: 0.32 },
  sad: { ...base, mw: 0.24, mu: 0.055, ml: 0.015, eyeY: 0.7, py: -0.7, tilt: -0.04, bob: 0.4, lobe: 0.12, blush: 0.1, eyeTilt: 0.4 },
  surprised: { ...base, mw: 0.12, mu: 0.065, ml: -0.12, eyeY: 1.12, eyeS: 1.16, bob: 1.2 },
  sleepy: { ...base, mw: 0.13, mu: -0.012, ml: -0.035, eyeY: 0.1, py: -0.3, bob: 0.35, blush: 0.2 },
};

/** Eye geometry (unit-body space): centre, sclera radii, pupil radii. */
/** Face features are drawn this much larger than their raw numbers. */
export const MOUTH_SCALE = 1.3;
export const MOUTH_Y = 0.22;
export const EYE = { x: 0.33, y: 0.12, rx: 0.205, ry: 0.23, prx: 0.135, pry: 0.15 };

/** Body colours, top → bottom (sky blue into candy pink, like the reference). */
export const BODY = { top: '#7cc4ff', mid: '#a7b3ff', bottom: '#ff9fcd', ink: '#1c1f3f' };

/**
 * Cubic control points for the mouth (y up, corners at ±w/2, 0): upper lip left→right, lower lip right→left.
 * The more open the mouth, the rounder it gets (a soft "D" laugh, an "O" when surprised) instead of a pointy lens.
 */
export function mouthCurves(w: number, mu: number, ml: number): [[number, number, number, number], [number, number, number, number]] {
  const open = Math.max(0, Math.min(1, (mu - ml - 0.03) / 0.12));
  const cu = 0.25 + 0.2 * open * (mu > 0 ? 1 : 0.4);
  const cl = 0.5 + 0.45 * open;
  const ku = mu / 0.75;
  const kl = ml / 0.75;
  return [
    [-w * cu, ku, w * cu, ku],
    [w * 0.5 * cl, kl, -w * 0.5 * cl, kl],
  ];
}
