import type { Equipment, Limitation } from './types';

export type Gear = 'barbell' | 'dumbbell' | 'machine' | 'cable' | 'bodyweight' | 'bench' | 'band' | 'bar' | 'cardio';

export interface Exercise {
  id: string;
  name: string;
  pattern: string;
  gear: Gear[];
  muscles: string[];
  cue: string;
  avoid?: Limitation[];
  bodyweight?: boolean;
  lower?: boolean;
}

export const GEAR_FOR: Record<Equipment, Gear[]> = {
  gym: ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'bench', 'band', 'bar', 'cardio'],
  dumbbells: ['dumbbell', 'bodyweight', 'bench', 'band'],
  bodyweight: ['bodyweight', 'band'],
};

const E = (
  id: string,
  name: string,
  pattern: string,
  gear: Gear[],
  muscles: string[],
  cue: string,
  extra: Partial<Exercise> = {},
): Exercise => ({ id, name, pattern, gear, muscles, cue, ...extra });

// Order inside each pattern = preference order when building a plan.
export const EXERCISES: Exercise[] = [
  // Horizontal push
  E('bb-bench', 'Barbell Bench Press', 'hpush', ['barbell', 'bench'], ['Chest', 'Triceps', 'Front delts'], 'Shoulder blades pinned, feet planted, bar to lower chest, press up and slightly back.', { avoid: ['shoulders'] }),
  E('db-bench', 'Dumbbell Bench Press', 'hpush', ['dumbbell', 'bench'], ['Chest', 'Triceps'], 'Slight elbow tuck (~45°), lower until a deep chest stretch, drive up together.'),
  E('machine-chest', 'Machine Chest Press', 'hpush', ['machine'], ['Chest', 'Triceps'], 'Seat so handles line up mid-chest. Control 2–3 s down, no lockout bounce.'),
  E('pushup', 'Push-up', 'hpush', ['bodyweight'], ['Chest', 'Triceps', 'Core'], 'Body in one line, chest to fist height off floor. Elevate hands to make it easier.', { bodyweight: true, avoid: ['wrists'] }),
  E('floor-press', 'Dumbbell Floor Press', 'hpush', ['dumbbell'], ['Chest', 'Triceps'], 'Elbows touch floor softly each rep; shoulder-friendly range.'),

  // Incline push
  E('incline-db', 'Incline Dumbbell Press', 'ipush', ['dumbbell', 'bench'], ['Upper chest', 'Front delts'], 'Bench at 30°. Press slightly inward, keep wrists stacked over elbows.'),
  E('incline-bb', 'Incline Barbell Press', 'ipush', ['barbell', 'bench'], ['Upper chest', 'Front delts'], 'Bar touches just under the collarbone. Keep the upper back tight.', { avoid: ['shoulders'] }),
  E('incline-machine', 'Incline Machine Press', 'ipush', ['machine'], ['Upper chest'], 'Smooth tempo, full stretch, stop just short of lockout.'),
  E('decline-pushup', 'Feet-elevated Push-up', 'ipush', ['bodyweight'], ['Upper chest', 'Shoulders'], 'Feet on a bench or step, hands under shoulders, full range.', { bodyweight: true, avoid: ['wrists'] }),

  // Vertical push
  E('db-ohp', 'Seated Dumbbell Shoulder Press', 'vpush', ['dumbbell', 'bench'], ['Shoulders', 'Triceps'], 'Back supported, press up and slightly in, lower to ear level.', { avoid: ['shoulders'] }),
  E('machine-ohp', 'Machine Shoulder Press', 'vpush', ['machine'], ['Shoulders', 'Triceps'], 'Handles start at chin height. Don’t shrug at the top.'),
  E('bb-ohp', 'Standing Overhead Press', 'vpush', ['barbell'], ['Shoulders', 'Triceps', 'Core'], 'Squeeze glutes, bar path close to face, head through at the top.', { avoid: ['shoulders', 'lowerBack'] }),
  E('landmine-press', 'Half-kneeling Landmine Press', 'vpush', ['barbell'], ['Shoulders', 'Upper chest'], 'Shoulder-friendly arc. Press up and forward, ribs down.'),
  E('pike-pushup', 'Pike Push-up', 'vpush', ['bodyweight'], ['Shoulders', 'Triceps'], 'Hips high, head travels in front of the hands.', { bodyweight: true, avoid: ['wrists', 'shoulders'] }),
  E('band-ohp', 'Band Overhead Press', 'vpush', ['band'], ['Shoulders'], 'Stand on the band, press overhead without arching your back.'),

  // Vertical pull
  E('lat-pulldown', 'Lat Pulldown', 'vpull', ['cable', 'machine'], ['Lats', 'Biceps'], 'Pull elbows down to your ribs, chest up, slow 2 s return.'),
  E('pullup', 'Pull-up / Assisted Pull-up', 'vpull', ['bar'], ['Lats', 'Biceps', 'Core'], 'Dead hang start, drive elbows to hips. Use a band or assist machine if needed.', { bodyweight: true }),
  E('single-arm-pulldown', 'Single-arm Cable Pulldown', 'vpull', ['cable'], ['Lats'], 'Slight lean, pull elbow into the hip pocket, big stretch at top.'),
  E('db-pullover', 'Dumbbell Pullover', 'vpull', ['dumbbell', 'bench'], ['Lats', 'Chest'], 'Soft elbows, lower behind head until lats stretch, pull back over chest.', { avoid: ['shoulders'] }),
  E('band-pulldown', 'Band Lat Pulldown', 'vpull', ['band'], ['Lats'], 'Anchor band high, pull elbows down and back, squeeze 1 s.'),

  // Horizontal pull
  E('cable-row', 'Seated Cable Row', 'hpull', ['cable'], ['Mid back', 'Lats'], 'Tall chest, pull to the belly button, let shoulder blades glide forward on return.'),
  E('chest-supported-row', 'Chest-supported Dumbbell Row', 'hpull', ['dumbbell', 'bench'], ['Mid back', 'Rear delts'], 'Chest on an incline bench, row to hips, no torso swing.'),
  E('one-arm-row', 'One-arm Dumbbell Row', 'hpull', ['dumbbell', 'bench'], ['Lats', 'Mid back'], 'Hand and knee on bench, flat back, row the dumbbell to your hip.'),
  E('bb-row', 'Barbell Row', 'hpull', ['barbell'], ['Mid back', 'Lats'], 'Hinge to ~45°, brace hard, row to lower ribs.', { avoid: ['lowerBack'] }),
  E('machine-row', 'Machine Row', 'hpull', ['machine'], ['Mid back'], 'Chest on pad, drive elbows back, pause and squeeze.'),
  E('inverted-row', 'Inverted Row (table / bar)', 'hpull', ['bodyweight'], ['Mid back', 'Biceps'], 'Body straight like a plank, pull chest to the bar or table edge.', { bodyweight: true }),
  E('band-row', 'Band Row', 'hpull', ['band'], ['Mid back'], 'Anchor at chest height, row and squeeze shoulder blades together.'),

  // Squat
  E('back-squat', 'Barbell Back Squat', 'squat', ['barbell'], ['Quads', 'Glutes', 'Core'], 'Brace, sit between the hips, knees track over toes, drive up through mid-foot.', { avoid: ['knees', 'lowerBack'], lower: true }),
  E('leg-press', 'Leg Press', 'squat', ['machine'], ['Quads', 'Glutes'], 'Feet shoulder-width mid-platform. Lower until hips start to tuck, never lock knees.', { lower: true }),
  E('hack-squat', 'Hack Squat', 'squat', ['machine'], ['Quads'], 'Back flat on pad, controlled depth, push through the whole foot.', { avoid: ['knees'], lower: true }),
  E('goblet-squat', 'Goblet Squat', 'squat', ['dumbbell'], ['Quads', 'Glutes', 'Core'], 'Hold the dumbbell at your chest, elbows inside knees at the bottom.', { lower: true }),
  E('box-squat', 'Box Squat to Bench', 'squat', ['dumbbell', 'bench'], ['Quads', 'Glutes'], 'Sit back to touch the bench lightly, stand tall. Knee-friendly depth.', { lower: true }),
  E('bw-squat', 'Tempo Bodyweight Squat', 'squat', ['bodyweight'], ['Quads', 'Glutes'], '3 s down, 1 s pause, drive up. Make it harder with a backpack.', { bodyweight: true, lower: true, avoid: ['knees'] }),
  E('bw-box-squat', 'Chair Squat', 'squat', ['bodyweight'], ['Quads', 'Glutes'], 'Sit to a chair with control, stand without using hands.', { bodyweight: true, lower: true }),

  // Hinge
  E('rdl', 'Romanian Deadlift', 'hinge', ['barbell'], ['Hamstrings', 'Glutes'], 'Push hips back, bar slides down the thighs, flat back, stop at the hamstring stretch.', { avoid: ['lowerBack'], lower: true }),
  E('db-rdl', 'Dumbbell Romanian Deadlift', 'hinge', ['dumbbell'], ['Hamstrings', 'Glutes'], 'Soft knees, hips back, dumbbells close to legs, squeeze glutes to stand.', { avoid: ['lowerBack'], lower: true }),
  E('hip-thrust', 'Hip Thrust', 'hinge', ['barbell', 'bench'], ['Glutes', 'Hamstrings'], 'Upper back on bench, chin tucked, drive hips up and pause 1 s.', { lower: true }),
  E('db-hip-thrust', 'Dumbbell Hip Thrust', 'hinge', ['dumbbell', 'bench'], ['Glutes'], 'Dumbbell on hips, full lockout squeeze, ribs down.', { lower: true }),
  E('back-ext', '45° Back Extension', 'hinge', ['machine'], ['Glutes', 'Hamstrings', 'Lower back'], 'Round slightly to bias glutes, controlled tempo.', { lower: true }),
  E('glute-bridge', 'Single-leg Glute Bridge', 'hinge', ['bodyweight'], ['Glutes', 'Hamstrings'], 'Drive through the heel, keep hips level, 1 s squeeze.', { bodyweight: true, lower: true }),
  E('sl-rdl', 'Single-leg RDL (bodyweight)', 'hinge', ['bodyweight'], ['Hamstrings', 'Glutes', 'Balance'], 'Reach the back leg long, hips square, touch a wall for balance.', { bodyweight: true, lower: true }),

  // Lunge / single leg
  E('bulgarian', 'Bulgarian Split Squat', 'lunge', ['dumbbell', 'bench'], ['Quads', 'Glutes'], 'Rear foot on bench, most weight on the front leg, torso slightly forward.', { avoid: ['knees'], lower: true }),
  E('walking-lunge', 'Dumbbell Walking Lunge', 'lunge', ['dumbbell'], ['Quads', 'Glutes'], 'Long steps, back knee kisses the floor, push through the front heel.', { avoid: ['knees'], lower: true }),
  E('reverse-lunge', 'Reverse Lunge', 'lunge', ['bodyweight'], ['Quads', 'Glutes'], 'Step back, drop straight down, drive up through the front foot. Knee-friendlier than forward lunges.', { bodyweight: true, lower: true }),
  E('step-up', 'Step-up', 'lunge', ['bodyweight'], ['Quads', 'Glutes'], 'Knee-height box, push through the top foot, don’t bounce off the back foot.', { bodyweight: true, lower: true }),
  E('db-step-up', 'Dumbbell Step-up', 'lunge', ['dumbbell', 'bench'], ['Quads', 'Glutes'], 'Control the way down — that’s half the rep.', { lower: true }),

  // Quad isolation
  E('leg-ext', 'Leg Extension', 'quad', ['machine'], ['Quads'], 'Pause 1 s at the top, 3 s down. Light and strict.', { lower: true }),
  E('spanish-squat', 'Band Spanish Squat', 'quad', ['band'], ['Quads'], 'Band behind knees anchored low, sit back with vertical shins. Great for cranky knees.', { lower: true }),
  E('wall-sit', 'Wall Sit', 'quad', ['bodyweight'], ['Quads'], 'Thighs parallel, back flat on wall. Reps = seconds ÷ 5.', { bodyweight: true, lower: true }),

  // Ham isolation
  E('leg-curl', 'Seated / Lying Leg Curl', 'ham', ['machine'], ['Hamstrings'], 'Hips pinned, curl fully, slow negative.', { lower: true }),
  E('slider-curl', 'Slider Hamstring Curl', 'ham', ['bodyweight'], ['Hamstrings', 'Glutes'], 'Heels on towel/sliders, bridge up, slide heels out slowly and curl back.', { bodyweight: true, lower: true }),
  E('db-leg-curl', 'Dumbbell Leg Curl', 'ham', ['dumbbell', 'bench'], ['Hamstrings'], 'Dumbbell between feet lying face-down, curl with control.', { lower: true }),
  E('band-leg-curl', 'Band Leg Curl', 'ham', ['band'], ['Hamstrings'], 'Anchor low, curl heel to glute, slow return.', { lower: true }),

  // Calves
  E('calf-machine', 'Standing Calf Raise', 'calf', ['machine'], ['Calves'], 'Full stretch at the bottom, 1 s pause at top.', { lower: true }),
  E('db-calf', 'Single-leg Dumbbell Calf Raise', 'calf', ['dumbbell'], ['Calves'], 'On a step edge, hold a dumbbell, deep stretch every rep.', { lower: true }),
  E('bw-calf', 'Step Calf Raise', 'calf', ['bodyweight'], ['Calves'], 'Heels hang off a step, go all the way down and up.', { bodyweight: true, lower: true }),

  // Lateral delts
  E('db-lateral', 'Dumbbell Lateral Raise', 'lateral', ['dumbbell'], ['Side delts'], 'Lead with elbows, raise to shoulder height, slight forward lean.'),
  E('cable-lateral', 'Cable Lateral Raise', 'lateral', ['cable'], ['Side delts'], 'Cable behind the body, sweep out and up, constant tension.'),
  E('machine-lateral', 'Machine Lateral Raise', 'lateral', ['machine'], ['Side delts'], 'Elbows on pads, lift out not up, pause at the top.'),
  E('band-lateral', 'Band Lateral Raise', 'lateral', ['band'], ['Side delts'], 'Stand on band, raise to shoulder height slowly.'),

  // Rear delts
  E('face-pull', 'Cable Face Pull', 'rear', ['cable'], ['Rear delts', 'Upper back'], 'Rope to forehead, elbows high, rotate fists back.'),
  E('reverse-pec', 'Reverse Pec Deck', 'rear', ['machine'], ['Rear delts'], 'Arms long, sweep back, don’t shrug.'),
  E('db-rear-fly', 'Dumbbell Rear Delt Fly', 'rear', ['dumbbell'], ['Rear delts'], 'Chest on incline bench or hinge over, pinkies lead.'),
  E('band-pull-apart', 'Band Pull-apart', 'rear', ['band'], ['Rear delts', 'Upper back'], 'Arms straight, pull band to chest, squeeze 1 s.'),
  E('prone-ytw', 'Prone Y-T-W Raise', 'rear', ['bodyweight'], ['Rear delts', 'Upper back'], 'Face down, thumbs up, trace Y, T, W shapes slowly.', { bodyweight: true }),

  // Chest fly
  E('cable-fly', 'Cable Fly', 'fly', ['cable'], ['Chest'], 'Slight elbow bend, hug a big tree, squeeze the chest.'),
  E('pec-deck', 'Pec Deck', 'fly', ['machine'], ['Chest'], 'Elbows soft, full stretch, pause in the squeeze.'),
  E('db-fly', 'Dumbbell Fly', 'fly', ['dumbbell', 'bench'], ['Chest'], 'Lower wide until a stretch, don’t go deeper than shoulder level.', { avoid: ['shoulders'] }),
  E('band-fly', 'Band Chest Fly', 'fly', ['band'], ['Chest'], 'Band anchored behind, bring hands together in an arc.'),

  // Biceps
  E('db-curl', 'Dumbbell Curl', 'biceps', ['dumbbell'], ['Biceps'], 'Elbows still, supinate at the top, 2 s down.'),
  E('ez-curl', 'EZ-bar Curl', 'biceps', ['barbell'], ['Biceps'], 'No hip swing, squeeze at the top.', { avoid: ['wrists'] }),
  E('cable-curl', 'Cable Curl', 'biceps', ['cable'], ['Biceps'], 'Step back for tension at the bottom, curl to the chin.'),
  E('incline-curl', 'Incline Dumbbell Curl', 'biceps', ['dumbbell', 'bench'], ['Biceps'], 'Arms hang behind you for a deep stretch.'),
  E('hammer-curl', 'Hammer Curl', 'biceps', ['dumbbell'], ['Biceps', 'Forearms'], 'Neutral grip, curl across the body or straight up.'),
  E('band-curl', 'Band Curl', 'biceps', ['band'], ['Biceps'], 'Stand on the band, curl and squeeze.'),
  E('towel-curl', 'Towel Isometric Curl', 'biceps', ['bodyweight'], ['Biceps'], 'Foot in a towel loop, curl hard against your leg. Reps = seconds ÷ 5.', { bodyweight: true }),

  // Triceps
  E('pushdown', 'Cable Triceps Pushdown', 'triceps', ['cable'], ['Triceps'], 'Elbows pinned to sides, full lockout, slow return.'),
  E('oh-db-ext', 'Overhead Dumbbell Extension', 'triceps', ['dumbbell'], ['Triceps'], 'Both hands on one dumbbell, deep stretch behind the head.', { avoid: ['shoulders'] }),
  E('skull-crusher', 'EZ-bar Skull Crusher', 'triceps', ['barbell', 'bench'], ['Triceps'], 'Lower to forehead/behind head, elbows point up.', { avoid: ['wrists'] }),
  E('bench-dip', 'Bench Dip', 'triceps', ['bodyweight'], ['Triceps'], 'Hands on bench edge, elbows back, not too deep.', { bodyweight: true, avoid: ['shoulders', 'wrists'] }),
  E('close-pushup', 'Close-grip Push-up', 'triceps', ['bodyweight'], ['Triceps', 'Chest'], 'Hands under shoulders, elbows brush the ribs.', { bodyweight: true, avoid: ['wrists'] }),
  E('band-pushdown', 'Band Pushdown', 'triceps', ['band'], ['Triceps'], 'Anchor band high, elbows tight, lock out.'),
  E('db-kickback', 'Dumbbell Kickback', 'triceps', ['dumbbell'], ['Triceps'], 'Upper arm parallel to floor, extend fully, squeeze.'),

  // Core
  E('dead-bug', 'Dead Bug', 'core', ['bodyweight'], ['Core'], 'Low back glued to the floor, exhale as the limbs extend.', { bodyweight: true }),
  E('plank', 'Plank', 'core', ['bodyweight'], ['Core'], 'Squeeze glutes, ribs down. Reps = seconds ÷ 5.', { bodyweight: true }),
  E('cable-crunch', 'Cable Crunch', 'core', ['cable'], ['Abs'], 'Kneel, round down through the spine, hips stay still.'),
  E('hanging-knee', 'Hanging Knee Raise', 'core', ['bar'], ['Abs', 'Hip flexors'], 'Curl the pelvis up, no swinging.', { bodyweight: true }),
  E('pallof', 'Pallof Press', 'core', ['cable'], ['Obliques', 'Core'], 'Resist rotation, press out and hold 2 s.'),
  E('band-pallof', 'Band Pallof Press', 'core', ['band'], ['Obliques', 'Core'], 'Band anchored sideways, press out, don’t let it twist you.'),
  E('side-plank', 'Side Plank', 'core', ['bodyweight'], ['Obliques'], 'Hips stacked and high. Reps = seconds ÷ 5 per side.', { bodyweight: true }),
];

export const EX_BY_ID: Record<string, Exercise> = Object.fromEntries(EXERCISES.map((e) => [e.id, e]));

export const PATTERN_LABEL: Record<string, string> = {
  hpush: 'Chest press',
  ipush: 'Incline press',
  vpush: 'Overhead press',
  vpull: 'Vertical pull',
  hpull: 'Row',
  squat: 'Squat',
  hinge: 'Hinge',
  lunge: 'Single leg',
  quad: 'Quads',
  ham: 'Hamstrings',
  calf: 'Calves',
  lateral: 'Side delts',
  rear: 'Rear delts',
  fly: 'Chest fly',
  biceps: 'Biceps',
  triceps: 'Triceps',
  core: 'Core',
};

export function usable(ex: Exercise, equipment: Equipment, limitations: string[]) {
  const gear = GEAR_FOR[equipment];
  // An exercise is usable if every piece of gear it needs is available ("bar" counts as gym-only).
  const ok = ex.gear.every((g) => gear.includes(g));
  const safe = !(ex.avoid ?? []).some((l) => limitations.includes(l));
  return ok && safe;
}

export function candidates(pattern: string, equipment: Equipment, limitations: string[]) {
  const all = EXERCISES.filter((e) => e.pattern === pattern);
  const fit = all.filter((e) => usable(e, equipment, limitations));
  if (fit.length) return fit;
  // Fall back to equipment-fit even if flagged, then to anything.
  const gearFit = all.filter((e) => e.gear.every((g) => GEAR_FOR[equipment].includes(g)));
  return gearFit.length ? gearFit : all;
}

export function alternatives(exId: string, equipment: Equipment, limitations: string[]) {
  const ex = EX_BY_ID[exId];
  if (!ex) return [];
  const all = EXERCISES.filter((e) => e.pattern === ex.pattern && e.id !== exId);
  return all
    .map((e) => ({
      ex: e,
      fits: e.gear.every((g) => GEAR_FOR[equipment].includes(g)),
      flagged: (e.avoid ?? []).some((l) => limitations.includes(l)),
    }))
    .sort((a, b) => Number(b.fits && !b.flagged) - Number(a.fits && !a.flagged) || Number(b.fits) - Number(a.fits));
}

export function gearLabel(g: Gear[]) {
  const map: Record<Gear, string> = {
    barbell: 'Barbell',
    dumbbell: 'Dumbbells',
    machine: 'Machine',
    cable: 'Cable',
    bodyweight: 'Bodyweight',
    bench: 'Bench',
    band: 'Band',
    bar: 'Pull-up bar',
    cardio: 'Cardio',
  };
  return g.filter((x) => x !== 'bench').map((x) => map[x]).join(' · ') || 'Bodyweight';
}
