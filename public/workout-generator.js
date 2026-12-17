/*
 * Sportlab workout generator.
 *
 * Builds a timed session (warm-up, main work, optional finisher, cool-down)
 * from a discipline library. Level changes the exercises allowed, sets, reps,
 * effort, rest and round length. Duration sets the time budget each section
 * is filled to. Location and equipment decide which exercises are eligible.
 *
 * Exercise fields:
 *   n   name
 *   t   type: 'str' (sets x reps), 'drl' (technique drill), 'rnd' (timed rounds), 'int' (interval)
 *   p   pattern used to build a balanced session
 *   d   minimum level (1 beginner, 2 intermediate, 3 advanced)
 *   eq  equipment, any one of which is enough ([] = bodyweight, 'Gym' = gym only)
 *   bw  bodyweight strength move (reps scale up instead of load)
 *   s   performed per side
 *   rx  [beginner, intermediate, advanced] prescription that replaces the default reps
 *   sec seconds of work per set (number or per-level array), default 35
 *   repeat  may appear more than once in a session (e.g. Hyrox runs)
 *   c   coaching cue
 */
(function (root) {
  'use strict';

  const LEVELS = { Beginner: 1, Intermediate: 2, Advanced: 3 };
  const DURATIONS = { '20 min': 20, '30 min': 30, '45 min': 45, '60 min': 60 };
  const EQUIPMENT = ['Dumbbells', 'Kettlebell', 'Resistance bands', 'Barbell', 'Pull-up bar', 'Jump rope', 'Heavy bag'];

  const PARAMS = {
    str: {
      sets: [3, 4, 5],
      reps: ['10–12', '8', '5'],
      bwReps: ['8', '12', '15'],
      effort: ['easy-moderate, 4 reps left in the tank', 'challenging, 2–3 reps left', 'hard, 1–2 reps left'],
      rest: [60, 75, 105],
      bwRest: [45, 60, 60]
    },
    drl: { sets: [2, 3, 4], reps: ['5', '8', '10'], work: 45, rest: 30 },
    rnd: { rounds: [2, 3, 4], len: [2, 3, 3], rest: [60, 60, 45] },
    int: { work: [20, 30, 40], rest: [40, 30, 20], perCircuit: [4, 5, 6], roundRest: 60 }
  };

  // Section budgets in minutes: [warm-up, cool-down] by total duration.
  const FRAME = { 20: [4, 3], 30: [5, 4], 45: [7, 5], 60: [8, 7] };

  const WARMUP_COMMON = [
    { n: 'Easy cardio: jog in place, skip or bike', c: 'Build to light sweat, nasal breathing.' },
    { n: 'Joint circles: neck, shoulders, hips, knees, ankles', c: '10 slow circles each direction.' },
    { n: "World's greatest stretch", c: 'Lunge, elbow to instep, rotate and reach. 4 per side.' },
    { n: 'Glute bridges and band pull-aparts', c: 'Wake up hips and upper back.' }
  ];
  const COOLDOWN_COMMON = [
    { n: 'Easy walk with slow breathing', c: 'Breathe in 4 seconds, out 6 seconds.' },
    { n: 'Hip flexor and quad stretch', c: '45 seconds per side.' },
    { n: "Child's pose with side reach", c: 'Let the lower back and lats lengthen.' },
    { n: 'Hamstring and calf stretch', c: '45 seconds per side.' }
  ];

  // Shared conditioning moves used by finishers. reps = [B, I, A].
  const COND = {
    burpee: { n: 'Burpees', eq: [], reps: [5, 8, 12] },
    squat: { n: 'Air squats', eq: [], reps: [10, 15, 20] },
    pushup: { n: 'Push-ups', eq: [], reps: [6, 10, 15] },
    climber: { n: 'Mountain climbers (each leg)', eq: [], reps: [10, 15, 20] },
    jacks: { n: 'Jumping jacks', eq: [], reps: [20, 30, 40] },
    lunge: { n: 'Alternating lunges', eq: [], reps: [10, 14, 20] },
    sprawl: { n: 'Sprawls', eq: [], reps: [5, 8, 12] },
    situp: { n: 'Sit-ups', eq: [], reps: [10, 15, 20] },
    swing: { n: 'Kettlebell swings', eq: ['Kettlebell'], reps: [10, 15, 20] },
    thruster: { n: 'Dumbbell thrusters', eq: ['Dumbbells'], reps: [6, 10, 12] },
    rope: { n: 'Jump rope (single-unders)', eq: ['Jump rope'], reps: [40, 60, 80] },
    row: { n: 'Rower (calories)', eq: ['Gym'], reps: [8, 12, 15] },
    bike: { n: 'Air bike (calories)', eq: ['Gym'], reps: [6, 10, 14] },
    wallball: { n: 'Wall balls', eq: ['Gym'], reps: [10, 15, 20] },
    pullup: { n: 'Pull-ups (banded if needed)', eq: ['Pull-up bar'], reps: [3, 6, 10] },
    bagblitz: { n: 'Heavy bag: straight punches non-stop (seconds)', eq: ['Heavy bag'], reps: [20, 30, 40] },
    kickswitch: { n: 'Alternating switch kicks', eq: [], reps: [10, 16, 20] },
    broadjump: { n: 'Burpee broad jumps', eq: [], reps: [4, 6, 10] }
  };

  const LIBRARY = {
    Weightlifting: {
      sequence: ['power', 'squat', 'push', 'hinge', 'pull', 'core', 'squat', 'push', 'pull'],
      finisherShare: 0.25,
      finisher: ['swing', 'thruster', 'burpee', 'row', 'bike', 'rope', 'pushup', 'squat'],
      warmup: [{ n: 'Ramp-up sets of your first lift', c: 'Empty bar, light weight or an easy bodyweight set: 2–3 sets of 5.' }],
      cooldown: [{ n: 'Doorway chest and lat stretch', c: '45 seconds each.' }],
      pool: [
        { n: 'Hang power clean', t: 'str', p: 'power', d: 2, eq: ['Barbell'], rx: ['', '3', '2'], sec: 20, c: 'Jump and shrug, pull under fast, catch in a quarter squat.' },
        { n: 'Push press', t: 'str', p: 'power', d: 2, eq: ['Barbell', 'Dumbbells'], rx: ['', '5', '3'], c: 'Short dip, drive with the legs, lock out overhead.' },
        { n: 'Power clean', t: 'str', p: 'power', d: 3, eq: ['Barbell'], rx: ['', '', '2'], sec: 20, c: 'Bar stays close; finish tall before you pull under.' },
        { n: 'Kettlebell swing (heavy)', t: 'str', p: 'power', d: 2, eq: ['Kettlebell'], rx: ['', '12', '15'], c: 'Snap the hips; the arms only guide the bell.' },
        { n: 'Back squat', t: 'str', p: 'squat', d: 1, eq: ['Barbell'], c: 'Brace, sit between the hips, drive through the mid-foot.' },
        { n: 'Front squat', t: 'str', p: 'squat', d: 2, eq: ['Barbell'], c: 'Elbows high, chest proud, stay upright.' },
        { n: 'Goblet squat', t: 'str', p: 'squat', d: 1, eq: ['Dumbbells', 'Kettlebell'], c: 'Weight at the chest, elbows inside the knees at the bottom.' },
        { n: 'Bulgarian split squat', t: 'str', p: 'squat', d: 2, eq: ['Dumbbells', 'Kettlebell'], s: true, c: 'Rear foot on a bench or sofa; front knee tracks over the toes.' },
        { n: 'Leg press', t: 'str', p: 'squat', d: 1, eq: ['Gym'], c: 'Full range without the lower back peeling off the pad.' },
        { n: 'Tempo bodyweight squat', t: 'str', p: 'squat', d: 1, eq: [], bw: true, c: '3 seconds down, 1-second pause, stand up fast.' },
        { n: 'Split squat', t: 'str', p: 'squat', d: 1, eq: [], bw: true, s: true, c: 'Back knee kisses the floor softly.' },
        { n: 'Pistol squat to a box', t: 'str', p: 'squat', d: 3, eq: [], bw: true, s: true, rx: ['', '', '6'], c: 'Sit back to a low chair on one leg, stand without bouncing.' },
        { n: 'Romanian deadlift', t: 'str', p: 'hinge', d: 1, eq: ['Barbell', 'Dumbbells', 'Kettlebell'], c: 'Soft knees, push the hips back, flat back.' },
        { n: 'Conventional deadlift', t: 'str', p: 'hinge', d: 2, eq: ['Barbell'], c: 'Pull the slack out of the bar, push the floor away.' },
        { n: 'Single-leg Romanian deadlift', t: 'str', p: 'hinge', d: 2, eq: [], bw: true, s: true, c: 'Hips square to the floor; reach long through the back heel.' },
        { n: 'Hip thrust', t: 'str', p: 'hinge', d: 1, eq: [], bw: true, c: 'Upper back on a sofa, squeeze glutes 1 second at the top.' },
        { n: 'Bench press', t: 'str', p: 'push', d: 1, eq: ['Barbell'], c: 'Shoulder blades pinned, bar to the lower chest.' },
        { n: 'Dumbbell bench or floor press', t: 'str', p: 'push', d: 1, eq: ['Dumbbells'], c: 'Elbows about 45° from the body.' },
        { n: 'Standing overhead press', t: 'str', p: 'push', d: 2, eq: ['Barbell', 'Dumbbells', 'Kettlebell'], c: 'Squeeze glutes, ribs down, press in a straight line.' },
        { n: 'Push-ups', t: 'str', p: 'push', d: 1, eq: [], bw: true, c: 'Body in one line; elevate hands on a bench to make it easier.' },
        { n: 'Pike push-ups', t: 'str', p: 'push', d: 2, eq: [], bw: true, c: 'Hips high, head travels in front of the hands.' },
        { n: 'Archer push-ups', t: 'str', p: 'push', d: 3, eq: [], bw: true, s: true, rx: ['', '', '6'], c: 'Shift onto one arm, the other stays straight.' },
        { n: 'Pull-ups', t: 'str', p: 'pull', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '5–6', '8–10'], c: 'Full hang to chin over the bar.' },
        { n: 'Pull-up negatives', t: 'str', p: 'pull', d: 1, eq: ['Pull-up bar'], rx: ['4', '5', ''], c: 'Jump up, lower for 5 seconds.' },
        { n: 'Bent-over row', t: 'str', p: 'pull', d: 1, eq: ['Barbell', 'Dumbbells', 'Kettlebell'], c: 'Flat back, pull to the lower ribs.' },
        { n: 'Band row', t: 'str', p: 'pull', d: 1, eq: ['Resistance bands'], bw: true, c: 'Squeeze shoulder blades for 1 second each rep.' },
        { n: 'Lat pulldown', t: 'str', p: 'pull', d: 1, eq: ['Gym'], c: 'Pull the elbows to the back pockets.' },
        { n: 'Seated cable row', t: 'str', p: 'pull', d: 1, eq: ['Gym'], c: 'Tall chest, no rocking.' },
        { n: 'Inverted row under a sturdy table', t: 'str', p: 'pull', d: 1, eq: [], bw: true, c: 'Body straight, chest to the edge.' },
        { n: 'Plank', t: 'str', p: 'core', d: 1, eq: [], rx: ['30 s', '45 s', '60 s'], sec: [30, 45, 60], c: 'Squeeze glutes and pull elbows toward toes.' },
        { n: 'Dead bug', t: 'str', p: 'core', d: 1, eq: [], bw: true, s: true, c: 'Lower back stays glued to the floor.' },
        { n: 'Hollow hold', t: 'str', p: 'core', d: 2, eq: [], rx: ['', '30 s', '45 s'], sec: [20, 30, 45], c: 'Ribs down, arms by the ears.' },
        { n: 'Hanging knee raises', t: 'str', p: 'core', d: 2, eq: ['Pull-up bar'], bw: true, c: 'No swinging; curl the pelvis up.' }
      ]
    },

    HIIT: {
      circuit: true,
      sequence: ['lower', 'upper', 'cardio', 'core', 'full', 'lower', 'cardio', 'upper'],
      finisherShare: 0.2,
      finisher: ['situp', 'climber', 'pushup', 'squat'],
      warmup: [{ n: 'Ramp-up: 30 s each of march, jacks, squats, inchworms', c: 'Easy to moderate pace.' }],
      cooldown: [],
      pool: [
        { n: 'Air squats', t: 'int', p: 'lower', d: 1, eq: [] },
        { n: 'Alternating reverse lunges', t: 'int', p: 'lower', d: 1, eq: [] },
        { n: 'Squat jumps', t: 'int', p: 'lower', d: 2, eq: [], c: 'Land softly, knees out.' },
        { n: 'Skater hops', t: 'int', p: 'lower', d: 2, eq: [] },
        { n: 'Jump lunges', t: 'int', p: 'lower', d: 3, eq: [] },
        { n: 'Goblet squats', t: 'int', p: 'lower', d: 1, eq: ['Dumbbells', 'Kettlebell'] },
        { n: 'Push-ups (knees if needed)', t: 'int', p: 'upper', d: 1, eq: [] },
        { n: 'Plank shoulder taps', t: 'int', p: 'upper', d: 1, eq: [] },
        { n: 'Dumbbell push press', t: 'int', p: 'upper', d: 2, eq: ['Dumbbells'] },
        { n: 'Band rows', t: 'int', p: 'upper', d: 1, eq: ['Resistance bands'] },
        { n: 'Explosive push-ups', t: 'int', p: 'upper', d: 3, eq: [] },
        { n: 'High knees', t: 'int', p: 'cardio', d: 1, eq: [] },
        { n: 'Jumping jacks', t: 'int', p: 'cardio', d: 1, eq: [] },
        { n: 'Jump rope', t: 'int', p: 'cardio', d: 1, eq: ['Jump rope'] },
        { n: 'Rower sprint', t: 'int', p: 'cardio', d: 1, eq: ['Gym'] },
        { n: 'Air bike sprint', t: 'int', p: 'cardio', d: 2, eq: ['Gym'] },
        { n: 'Mountain climbers', t: 'int', p: 'core', d: 1, eq: [] },
        { n: 'Bicycle crunches', t: 'int', p: 'core', d: 1, eq: [] },
        { n: 'V-ups', t: 'int', p: 'core', d: 2, eq: [] },
        { n: 'Step-back burpees (no jump)', t: 'int', p: 'full', d: 1, eq: [] },
        { n: 'Burpees', t: 'int', p: 'full', d: 2, eq: [] },
        { n: 'Kettlebell swings', t: 'int', p: 'full', d: 1, eq: ['Kettlebell'] },
        { n: 'Dumbbell devil press', t: 'int', p: 'full', d: 3, eq: ['Dumbbells'] },
        { n: 'Burpee tuck jumps', t: 'int', p: 'full', d: 3, eq: [] }
      ]
    },

    'Muay Thai': {
      sequence: ['shadow', 'technique', 'bag', 'clinch', 'technique', 'bag', 'strength', 'core'],
      finisherShare: 0.3,
      finisher: ['kickswitch', 'rope', 'burpee', 'climber', 'bagblitz', 'squat'],
      warmup: [{ n: 'Skipping or light bounce with guard up', c: 'Stay on the balls of the feet.' }, { n: 'Leg swings: front-back and side-to-side', c: '10 per leg each direction.' }],
      cooldown: [{ n: 'Shin and calf release, deep squat hold', c: 'Hold the squat 45–60 s, heels down if you can.' }],
      pool: [
        { n: 'Shadow round: jab, cross, teep', t: 'rnd', p: 'shadow', d: 1, c: 'Return to guard after every strike.' },
        { n: 'Shadow round: punch-kick combos (1-2-kick)', t: 'rnd', p: 'shadow', d: 2, c: 'The cross loads the hip for the opposite kick.' },
        { n: 'Shadow round: elbows, knees and counters off a check', t: 'rnd', p: 'shadow', d: 3, c: 'Check, then answer with a kick or elbow within one beat.' },
        { n: 'Teep and step-back drill', t: 'drl', p: 'technique', d: 1, s: true, c: 'Push with the ball of the foot, hips forward.' },
        { n: 'Roundhouse kick mechanics (slow)', t: 'drl', p: 'technique', d: 1, s: true, c: 'Pivot the support foot, turn the hip over, shin lands.' },
        { n: 'Switch kick drill', t: 'drl', p: 'technique', d: 2, s: true, c: 'Small hop switch, kick before the feet settle.' },
        { n: 'Check and return kick', t: 'drl', p: 'technique', d: 2, s: true, c: 'Lift knee to elbow, land and fire straight back.' },
        { n: 'Elbow combos: horizontal, uppercut, spinning (slow)', t: 'drl', p: 'technique', d: 3, s: true, c: 'Close range; keep the free hand covering the face.' },
        { n: 'Heavy bag: roundhouse kicks', t: 'rnd', p: 'bag', d: 1, eq: ['Heavy bag'], c: 'Alternate 5 kicks per side, reset your stance each time.' },
        { n: 'Heavy bag: 1-2-kick, knee from the clinch', t: 'rnd', p: 'bag', d: 2, eq: ['Heavy bag'] },
        { n: 'Heavy bag: power round, 10 s all-out / 20 s moving', t: 'rnd', p: 'bag', d: 3, eq: ['Heavy bag'] },
        { n: 'Clinch knee drill (pillow or bag)', t: 'drl', p: 'clinch', d: 1, s: true, c: 'Pull down as the knee drives up.' },
        { n: 'Clinch pummel and turn (solo or on a bag)', t: 'rnd', p: 'clinch', d: 2, c: 'Inside position, elbows tight, turn off the hips.' },
        { n: 'Single-leg calf raises', t: 'str', p: 'strength', d: 1, eq: [], bw: true, s: true, c: 'Strong base for kicking and pivoting.' },
        { n: 'Kettlebell swings', t: 'str', p: 'strength', d: 1, eq: ['Kettlebell'], bw: true },
        { n: 'Band-resisted knee drives', t: 'str', p: 'strength', d: 1, eq: ['Resistance bands'], bw: true, s: true },
        { n: 'Bulgarian split squat', t: 'str', p: 'strength', d: 2, eq: ['Dumbbells', 'Kettlebell'], s: true },
        { n: 'Knee-to-elbow crunches', t: 'str', p: 'core', d: 1, eq: [], bw: true, s: true },
        { n: 'Hanging knee raises', t: 'str', p: 'core', d: 2, eq: ['Pull-up bar'], bw: true },
        { n: 'Russian twists', t: 'str', p: 'core', d: 1, eq: [], bw: true }
      ]
    },

    BJJ: {
      sequence: ['movement', 'escape', 'flow', 'strength', 'movement', 'grip', 'core', 'flow'],
      finisherShare: 0.25,
      finisher: ['sprawl', 'burpee', 'climber', 'situp', 'swing', 'squat'],
      warmup: [{ n: 'Forward and backward breakfalls', c: 'Tuck the chin; slap the mat with the arms.' }, { n: 'Shrimps and bridges at easy pace', c: 'Length of the room and back.' }],
      cooldown: [{ n: 'Neck and grip release, forearm stretch', c: 'Gentle neck tilts, wrist flexor stretch 30 s.' }],
      pool: [
        { n: 'Hip escapes (shrimping)', t: 'drl', p: 'escape', d: 1, s: true, c: 'Push off the heel, hips travel back, frame with the arms.' },
        { n: 'Bridge and roll (upa)', t: 'drl', p: 'escape', d: 1, s: true, c: 'Trap the arm and foot, bridge over the shoulder.' },
        { n: 'Elbow-knee escape to guard', t: 'drl', p: 'escape', d: 2, s: true },
        { n: 'Granby rolls', t: 'drl', p: 'escape', d: 2, s: true, c: 'Roll over the shoulder, never the neck.' },
        { n: 'Technical stand-ups', t: 'drl', p: 'movement', d: 1, s: true, c: 'Post hand behind, lift hips, leg sweeps back.' },
        { n: 'Sit-outs (hip switches)', t: 'drl', p: 'movement', d: 2, s: true },
        { n: 'Bear crawl into sprawl', t: 'drl', p: 'movement', d: 2 },
        { n: 'Inversion drill', t: 'drl', p: 'movement', d: 3, s: true, c: 'Only on a mat; shoulders, not the neck, take the weight.' },
        { n: 'Leg pummeling / guard retention (on your back)', t: 'rnd', p: 'flow', d: 1, c: 'Keep the feet between you and an imaginary partner.' },
        { n: 'Solo flow: shrimp → technical stand-up → sprawl', t: 'rnd', p: 'flow', d: 1 },
        { n: 'Dummy or pillow: pass to side control → mount → back', t: 'rnd', p: 'flow', d: 2 },
        { n: 'Solo flow: granby, sit-out, inversion, back take', t: 'rnd', p: 'flow', d: 3 },
        { n: 'Dead hang', t: 'str', p: 'grip', d: 1, eq: ['Pull-up bar'], rx: ['20 s', '30 s', '45 s'], sec: [20, 30, 45] },
        { n: 'Towel pull-ups', t: 'str', p: 'grip', d: 3, eq: ['Pull-up bar'], bw: true, rx: ['', '', '6'] },
        { n: 'Farmer carry', t: 'str', p: 'grip', d: 1, eq: ['Dumbbells', 'Kettlebell'], rx: ['30 m', '40 m', '50 m'] },
        { n: 'Band pull-aparts', t: 'str', p: 'grip', d: 1, eq: ['Resistance bands'], bw: true },
        { n: 'Turkish get-up', t: 'str', p: 'strength', d: 2, eq: ['Kettlebell', 'Dumbbells'], s: true, rx: ['', '2', '3'], sec: 50 },
        { n: 'Hip thrust', t: 'str', p: 'strength', d: 1, eq: [], bw: true },
        { n: 'Pull-ups', t: 'str', p: 'strength', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '5–6', '8–10'] },
        { n: 'Inverted row under a sturdy table', t: 'str', p: 'strength', d: 1, eq: [], bw: true },
        { n: 'Hollow body rocks', t: 'str', p: 'core', d: 2, eq: [], bw: true },
        { n: 'Side plank', t: 'str', p: 'core', d: 1, eq: [], s: true, rx: ['20 s', '30 s', '45 s'], sec: [20, 30, 45] }
      ]
    },

    MMA: {
      sequence: ['shadow', 'wrestle', 'ground', 'bag', 'transition', 'strength', 'shadow', 'core'],
      finisherShare: 0.3,
      finisher: ['sprawl', 'burpee', 'bagblitz', 'climber', 'swing', 'rope'],
      warmup: [{ n: 'Shadow footwork at 50%, add level changes', c: 'In and out, circle both ways.' }, { n: 'Shrimps and technical stand-ups', c: '5 per side, easy.' }],
      cooldown: [{ n: 'Shoulder, hip and neck mobility', c: 'Slow arm circles, 90/90 hip switches.' }],
      pool: [
        { n: 'Shadow striking: jab, cross, low kick', t: 'rnd', p: 'shadow', d: 1 },
        { n: 'Shadow striking: combos ending in a level change', t: 'rnd', p: 'shadow', d: 2 },
        { n: 'Shadow round: strike → shot → defend → get up', t: 'rnd', p: 'shadow', d: 3 },
        { n: 'Sprawl and recover to stance', t: 'drl', p: 'wrestle', d: 1, c: 'Hips to the floor, feet back, back up fast.' },
        { n: 'Level change and double-leg entry', t: 'drl', p: 'wrestle', d: 1, s: true, c: 'Lower your hips, not your head.' },
        { n: 'Single-leg shot and finish', t: 'drl', p: 'wrestle', d: 2, s: true },
        { n: 'Wall walks: back to the wall, stand up', t: 'drl', p: 'transition', d: 2, c: 'Use the wall to climb, keep the hips tight to it.' },
        { n: 'Technical stand-up from bottom', t: 'drl', p: 'transition', d: 1, s: true },
        { n: 'Strike-to-takedown chain (1-2 → double)', t: 'drl', p: 'transition', d: 3, s: true },
        { n: 'Ground and pound on a bag or pillow', t: 'rnd', p: 'ground', d: 1, c: 'Posture up, short strikes, base wide.' },
        { n: 'Guard-to-stand-up round', t: 'rnd', p: 'ground', d: 2 },
        { n: 'Heavy bag: punches and low kicks', t: 'rnd', p: 'bag', d: 1, eq: ['Heavy bag'] },
        { n: 'Heavy bag: combo → sprawl → combo', t: 'rnd', p: 'bag', d: 2, eq: ['Heavy bag'] },
        { n: 'Kettlebell swings', t: 'str', p: 'strength', d: 1, eq: ['Kettlebell'], bw: true },
        { n: 'Push-ups', t: 'str', p: 'strength', d: 1, eq: [], bw: true },
        { n: 'Goblet squat', t: 'str', p: 'strength', d: 1, eq: ['Dumbbells', 'Kettlebell'] },
        { n: 'Pull-ups', t: 'str', p: 'strength', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '5–6', '8–10'] },
        { n: 'Plank with punch-outs', t: 'str', p: 'core', d: 2, eq: [], bw: true, s: true },
        { n: 'Sit-up to punches', t: 'str', p: 'core', d: 1, eq: [], bw: true }
      ]
    },

    Wrestling: {
      sequence: ['stance', 'shot', 'defense', 'bottom', 'shot', 'strength', 'hands', 'core'],
      finisherShare: 0.3,
      finisher: ['sprawl', 'burpee', 'broadjump', 'climber', 'squat', 'pullup'],
      warmup: [{ n: 'Stance and motion: forward, back, circle', c: 'Head up, hips low, hands active.' }, { n: 'Duck walks and bear crawls', c: '2 lengths each.' }],
      cooldown: [{ n: 'Neck mobility (no load), hip and groin stretch', c: 'Slow tilts and turns only.' }],
      pool: [
        { n: 'Stance and motion round', t: 'rnd', p: 'stance', d: 1, c: 'Never cross the feet; change levels every few steps.' },
        { n: 'Hand-fighting shadow round', t: 'rnd', p: 'hands', d: 1, c: 'Collar ties, wrist control, snap downs.' },
        { n: 'Penetration steps', t: 'drl', p: 'shot', d: 1, s: true, c: 'Knee touches lightly, drive forward, step up.' },
        { n: 'Double-leg shot and finish', t: 'drl', p: 'shot', d: 2, s: true },
        { n: 'Single-leg shot and run the pipe', t: 'drl', p: 'shot', d: 2, s: true },
        { n: 'Duck-under footwork', t: 'drl', p: 'shot', d: 3, s: true },
        { n: 'Sprawl and go-behind', t: 'drl', p: 'defense', d: 1 },
        { n: 'Snap-down to front headlock', t: 'drl', p: 'defense', d: 2, s: true },
        { n: 'Sit-out and turn in from bottom', t: 'drl', p: 'bottom', d: 1, s: true },
        { n: 'Stand-up from referee position', t: 'drl', p: 'bottom', d: 2, s: true },
        { n: 'Zercher squat', t: 'str', p: 'strength', d: 2, eq: ['Barbell'] },
        { n: 'Sandbag bear-hug carry', t: 'str', p: 'strength', d: 1, eq: ['Gym'], rx: ['30 m', '40 m', '50 m'] },
        { n: 'Goblet squat', t: 'str', p: 'strength', d: 1, eq: ['Dumbbells', 'Kettlebell'] },
        { n: 'Towel or rope pull-ups', t: 'str', p: 'strength', d: 3, eq: ['Pull-up bar'], bw: true, rx: ['', '', '6'] },
        { n: 'Pull-ups', t: 'str', p: 'strength', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '5–6', '8–10'] },
        { n: 'Inverted row under a sturdy table', t: 'str', p: 'strength', d: 1, eq: [], bw: true },
        { n: 'Push-ups', t: 'str', p: 'strength', d: 1, eq: [], bw: true },
        { n: 'Hollow hold', t: 'str', p: 'core', d: 1, eq: [], rx: ['20 s', '30 s', '45 s'], sec: [20, 30, 45] },
        { n: 'Wrestler bridge (hands assisted)', t: 'str', p: 'core', d: 3, eq: [], rx: ['', '', '20 s'], sec: 20, c: 'Only with a strong, pain-free neck; use the hands.' }
      ]
    },

    Boxing: {
      sequence: ['shadow', 'technique', 'bag', 'defense', 'bag', 'power', 'shadow', 'core'],
      finisherShare: 0.3,
      finisher: ['rope', 'bagblitz', 'burpee', 'climber', 'pushup', 'jacks'],
      warmup: [{ n: 'Shadow footwork at 50%', c: 'Step-drag, pivots, in and out.' }, { n: 'Arm circles and shoulder rolls', c: '20 each direction.' }],
      cooldown: [{ n: 'Shoulder, chest and forearm stretch', c: '30 s each side.' }],
      pool: [
        { n: 'Shadowboxing: jab, cross, footwork', t: 'rnd', p: 'shadow', d: 1, c: 'Hands back to the face after every punch.' },
        { n: 'Shadowboxing: 1-2-3 with a slip', t: 'rnd', p: 'shadow', d: 2, c: 'Slip outside the jab, come back with the hook.' },
        { n: 'Shadowboxing: 1-2-3-2, roll, 3-2 counter', t: 'rnd', p: 'shadow', d: 3 },
        { n: 'Jab-step drill: in and out', t: 'drl', p: 'technique', d: 1, c: 'Jab lands as the front foot lands.' },
        { n: 'Pivot and angle-off drill', t: 'drl', p: 'technique', d: 2, s: true },
        { n: 'Double jab, cross off the back foot', t: 'drl', p: 'technique', d: 2 },
        { n: 'Feint to power shot', t: 'drl', p: 'technique', d: 3, s: true },
        { n: 'Slip line drill', t: 'drl', p: 'defense', d: 1, c: 'Small slips; eyes stay forward.' },
        { n: 'Bob and weave under a rope or broomstick', t: 'drl', p: 'defense', d: 2 },
        { n: 'Catch and shoot: parry, then counter', t: 'drl', p: 'defense', d: 3 },
        { n: 'Heavy bag: straight punches only', t: 'rnd', p: 'bag', d: 1, eq: ['Heavy bag'] },
        { n: 'Heavy bag: body-head combos', t: 'rnd', p: 'bag', d: 2, eq: ['Heavy bag'] },
        { n: 'Heavy bag: 10 s all-out / 20 s moving', t: 'rnd', p: 'bag', d: 3, eq: ['Heavy bag'] },
        { n: 'Dumbbell punch-outs (light)', t: 'str', p: 'power', d: 1, eq: ['Dumbbells'], rx: ['20 s', '30 s', '40 s'], sec: [20, 30, 40] },
        { n: 'Band-resisted punches', t: 'str', p: 'power', d: 1, eq: ['Resistance bands'], bw: true, s: true },
        { n: 'Landmine press', t: 'str', p: 'power', d: 2, eq: ['Gym'], s: true },
        { n: 'Explosive push-ups', t: 'str', p: 'power', d: 2, eq: [], bw: true, rx: ['', '6', '8'] },
        { n: 'Push-ups', t: 'str', p: 'power', d: 1, eq: [], bw: true },
        { n: 'Plank with punches', t: 'str', p: 'core', d: 2, eq: [], bw: true, s: true },
        { n: 'Russian twists', t: 'str', p: 'core', d: 1, eq: [], bw: true }
      ]
    },

    CrossFit: {
      sequence: ['lift', 'gymnastics', 'lift'],
      finisherShare: 0.55,
      finisherName: 'Metcon',
      finisher: ['thruster', 'swing', 'burpee', 'wallball', 'row', 'pullup', 'rope', 'squat', 'pushup', 'lunge'],
      warmup: [{ n: 'Empty bar or PVC: squat, press, deadlift', c: '2 rounds of 5 each.' }],
      cooldown: [],
      pool: [
        { n: 'Front squat', t: 'str', p: 'lift', d: 2, eq: ['Barbell'] },
        { n: 'Back squat', t: 'str', p: 'lift', d: 1, eq: ['Barbell'] },
        { n: 'Deadlift', t: 'str', p: 'lift', d: 1, eq: ['Barbell'] },
        { n: 'Push press', t: 'str', p: 'lift', d: 2, eq: ['Barbell', 'Dumbbells'] },
        { n: 'Power clean', t: 'str', p: 'lift', d: 3, eq: ['Barbell'], rx: ['', '', '3'], sec: 20 },
        { n: 'Dumbbell thrusters', t: 'str', p: 'lift', d: 1, eq: ['Dumbbells'] },
        { n: 'Kettlebell goblet squat', t: 'str', p: 'lift', d: 1, eq: ['Kettlebell'] },
        { n: 'Tempo air squat', t: 'str', p: 'lift', d: 1, eq: [], bw: true },
        { n: 'Strict pull-ups', t: 'str', p: 'gymnastics', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '5', '8'] },
        { n: 'Ring or table rows', t: 'str', p: 'gymnastics', d: 1, eq: [], bw: true },
        { n: 'Toes-to-bar', t: 'str', p: 'gymnastics', d: 2, eq: ['Pull-up bar'], bw: true, rx: ['', '6', '10'] },
        { n: 'Handstand push-ups (wall)', t: 'str', p: 'gymnastics', d: 3, eq: [], bw: true, rx: ['', '', '5'] },
        { n: 'Pike push-ups', t: 'str', p: 'gymnastics', d: 1, eq: [], bw: true },
        { n: 'Double-under practice', t: 'str', p: 'gymnastics', d: 2, eq: ['Jump rope'], rx: ['', '30 s', '45 s'], sec: [30, 30, 45] }
      ]
    },

    Hyrox: {
      sequence: ['run', 'station', 'run', 'station', 'run', 'station', 'run', 'station'],
      finisherShare: 0.2,
      finisherName: 'Compromised run',
      finisher: ['broadjump', 'lunge', 'wallball', 'row', 'burpee', 'squat'],
      warmup: [{ n: 'Easy run or brisk march building to steady pace', c: 'Finish with 3 short strides.' }],
      cooldown: [{ n: 'Easy jog or walk, then calf and quad stretch', c: 'Let the heart rate come down.' }],
      pool: [
        { n: 'Run', t: 'str', p: 'run', d: 1, eq: [], repeat: true, sets: [1, 1, 1], rest: 30, rx: ['400 m easy-steady', '600 m at race pace', '1 km at race pace'], sec: [150, 200, 270], c: 'At home: jog in place or outside at the same effort.' },
        { n: 'SkiErg', t: 'str', p: 'station', d: 1, eq: ['Gym'], sets: [1, 1, 1], rest: 30, rx: ['250 m', '500 m', '1000 m'], sec: [75, 130, 250] },
        { n: 'Sled push', t: 'str', p: 'station', d: 1, eq: ['Gym'], sets: [2, 3, 4], rest: 45, rx: ['12.5 m light', '12.5 m moderate', '12.5 m race weight'], sec: 30 },
        { n: 'Sled pull', t: 'str', p: 'station', d: 1, eq: ['Gym'], sets: [2, 3, 4], rest: 45, rx: ['12.5 m light', '12.5 m moderate', '12.5 m race weight'], sec: 35 },
        { n: 'Rowing', t: 'str', p: 'station', d: 1, eq: ['Gym'], sets: [1, 1, 1], rest: 30, rx: ['250 m', '500 m', '1000 m'], sec: [70, 120, 240] },
        { n: 'Wall balls', t: 'str', p: 'station', d: 1, eq: ['Gym'], sets: [2, 2, 3], rest: 45, rx: ['15', '20', '25'], sec: 50 },
        { n: 'Sandbag lunges', t: 'str', p: 'station', d: 2, eq: ['Gym'], sets: [2, 2, 3], rest: 45, rx: ['', '20 m', '25 m'], sec: 45 },
        { n: 'Farmers carry', t: 'str', p: 'station', d: 1, eq: ['Dumbbells', 'Kettlebell'], sets: [2, 3, 3], rest: 45, rx: ['30 m', '50 m', '100 m'], sec: [30, 45, 80] },
        { n: 'Burpee broad jumps', t: 'str', p: 'station', d: 1, eq: [], sets: [2, 3, 3], rest: 45, rx: ['6', '10', '15'], sec: [30, 45, 60] },
        { n: 'Walking lunges', t: 'str', p: 'station', d: 1, eq: [], sets: [2, 3, 3], rest: 45, rx: ['20 steps', '30 steps', '40 steps'], sec: [40, 55, 70] },
        { n: 'Dumbbell thrusters (wall-ball substitute)', t: 'str', p: 'station', d: 1, eq: ['Dumbbells'], sets: [2, 3, 3], rest: 45, rx: ['12', '15', '20'], sec: 45 },
        { n: 'Wall sit', t: 'str', p: 'station', d: 1, eq: [], sets: [2, 3, 3], rest: 30, rx: ['30 s', '45 s', '60 s'], sec: [30, 45, 60] }
      ]
    }
  };

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickWeighted(items, weightOf, rand) {
    const weights = items.map(weightOf);
    const total = weights.reduce((sum, w) => sum + w, 0);
    let r = rand() * total;
    for (let i = 0; i < items.length; i += 1) {
      r -= weights[i];
      if (r <= 0) return items[i];
    }
    return items[items.length - 1];
  }

  function shuffle(list, rand) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rand() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function byLevel(value, lvl) {
    return Array.isArray(value) ? value[lvl - 1] : value;
  }

  function hasEquipment(item, available) {
    const needs = item.eq || [];
    return !needs.length || needs.some(e => available.has(e));
  }

  function fmtRest(sec) {
    return sec >= 60 && sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`;
  }

  // Build one main-section entry; returns null if it cannot fit in `budget` seconds.
  function buildItem(item, lvl, gym, budget) {
    const side = item.s ? '/side' : '';
    const rx = item.rx && item.rx[lvl - 1];
    if (item.t === 'str') {
      const P = PARAMS.str;
      const loaded = !item.bw && (item.eq || []).length > 0;
      const rest = item.rest != null ? item.rest : (loaded ? P.rest[lvl - 1] : P.bwRest[lvl - 1]);
      const work = (byLevel(item.sec, lvl) || 35) * (item.s ? 2 : 1);
      let sets = item.sets ? item.sets[lvl - 1] : P.sets[lvl - 1];
      const minSets = Math.min(sets, 2);
      if (sets * (work + rest) > budget && minSets * (work + rest) > budget) return null;
      while (sets >= minSets && sets * (work + rest) > budget) sets -= 1;
      if (sets < 1 || sets * (work + rest) > budget) return null;
      const reps = rx || (item.bw ? P.bwReps[lvl - 1] : P.reps[lvl - 1]);
      const repBased = /^[\d–-]+$/.test(reps);
      const effort = loaded && repBased ? ` · ${P.effort[lvl - 1]}` : '';
      const repText = /\d\s?×/.test(reps) ? reps : sets === 1 ? `${reps}${side}` : `${sets} × ${reps}${side}`;
      return { name: item.n, detail: `${repText} · rest ${fmtRest(rest)}${effort}`, cue: item.c || '', seconds: sets * (work + rest) };
    }
    if (item.t === 'drl') {
      const P = PARAMS.drl;
      const work = P.work * (item.s ? 2 : 1);
      let sets = P.sets[lvl - 1];
      while (sets > 2 && sets * (work + P.rest) > budget) sets -= 1;
      if (sets * (work + P.rest) > budget) return null;
      return { name: item.n, detail: `${sets} × ${rx || P.reps[lvl - 1]} reps${side} · slow and crisp · rest ${P.rest} s`, cue: item.c || '', seconds: sets * (work + P.rest) };
    }
    if (item.t === 'rnd') {
      const P = PARAMS.rnd;
      const len = P.len[lvl - 1];
      const rest = P.rest[lvl - 1];
      let rounds = P.rounds[lvl - 1];
      while (rounds > 1 && rounds * (len * 60 + rest) > budget) rounds -= 1;
      if (rounds * (len * 60 + rest) > budget) return null;
      const roundText = rounds === 1 ? `1 round of ${len} min` : `${rounds} × ${len} min rounds · ${rest} s rest`;
      return { name: item.n, detail: roundText, cue: item.c || '', seconds: rounds * (len * 60 + rest) };
    }
    return null;
  }

  function buildMain(lib, lvl, available, gym, budget, rand) {
    const eligible = lib.pool.filter(item => item.d <= lvl && hasEquipment(item, available) && (!item.rx || item.rx[lvl - 1] !== ''));
    const used = new Set();
    const items = [];
    let remaining = budget;
    const passes = lib.sequence.length * 2;
    for (let i = 0; i < passes && remaining >= 90; i += 1) {
      const pattern = lib.sequence[i % lib.sequence.length];
      const candidates = eligible.filter(item => item.p === pattern && (item.repeat || !used.has(item.n)));
      if (!candidates.length) continue;
      // Prefer moves matched to the level and ones that use the gear the person has.
      const choice = pickWeighted(candidates, item => {
        let w = item.d === lvl ? 4 : item.d === lvl - 1 ? 2 : 1;
        if ((item.eq || []).length) w += gym ? 6 : 3;
        return w;
      }, rand);
      const cap = Math.min(remaining, Math.max(budget * 0.5, 300));
      const built = buildItem(choice, lvl, gym, cap);
      if (!built) continue;
      used.add(choice.n);
      items.push(built);
      remaining -= built.seconds;
    }
    return { items, seconds: budget - remaining };
  }

  function buildCircuit(lib, lvl, available, budget, rand) {
    const P = PARAMS.int;
    const eligible = lib.pool.filter(item => item.d <= lvl && hasEquipment(item, available));
    const count = P.perCircuit[lvl - 1];
    const chosen = [];
    for (let i = 0; chosen.length < count && i < lib.sequence.length * 2; i += 1) {
      const pattern = lib.sequence[i % lib.sequence.length];
      const candidates = eligible.filter(item => item.p === pattern && !chosen.includes(item));
      if (!candidates.length) continue;
      chosen.push(pickWeighted(candidates, item => (item.d === lvl ? 4 : item.d === lvl - 1 ? 2 : 1) + ((item.eq || []).length ? 2 : 0), rand));
    }
    const work = P.work[lvl - 1];
    const rest = P.rest[lvl - 1];
    const roundSeconds = chosen.length * (work + rest) + P.roundRest;
    const rounds = Math.max(1, Math.min(8, Math.round((budget + P.roundRest) / roundSeconds)));
    return {
      title: `Main circuit · ${rounds} round${rounds === 1 ? '' : 's'}`,
      note: `${work} s work / ${rest} s rest per move, ${P.roundRest} s between rounds.`,
      items: chosen.map(item => ({ name: item.n, detail: `${work} s on / ${rest} s off`, cue: item.c || '', seconds: work + rest })),
      seconds: rounds * roundSeconds - P.roundRest
    };
  }

  function buildFinisher(lib, lvl, available, minutes, rand) {
    const moves = shuffle(lib.finisher.map(key => COND[key]).filter(move => move && hasEquipment(move, available)), rand)
      .slice(0, lvl === 1 ? 2 : 3);
    if (!moves.length) return null;
    const label = lib.finisherName || 'Finisher';
    let format;
    let note;
    if (lvl === 1) {
      format = `EMOM ${minutes} min`;
      note = 'Every minute on the minute: do the reps, rest for the remainder. Alternate the moves each minute.';
    } else if (lvl === 2) {
      format = `AMRAP ${minutes} min`;
      note = 'As many rounds as possible at a steady, repeatable pace. Write down your rounds.';
    } else {
      format = `${minutes} min · 40 s on / 20 s off`;
      note = 'Cycle through the moves; aim to match or beat your reps every round.';
    }
    if (lib === LIBRARY.Hyrox) {
      format = `${minutes} min`;
      note = 'Alternate a short run (200 m or 60 s in place) with one round of the moves below, without stopping.';
    }
    return {
      title: `${label} · ${format}`,
      note,
      items: moves.map(move => ({ name: move.n, detail: lvl === 3 && lib !== LIBRARY.Hyrox ? 'max quality reps' : `${move.reps[lvl - 1]} reps`, cue: '', seconds: 0 })),
      seconds: minutes * 60
    };
  }

  function buildTimedList(list, minutes) {
    const per = Math.max(1, Math.round((minutes / list.length) * 2) / 2);
    return list.map(item => ({ name: item.n, detail: `${per} min`, cue: item.c || '', seconds: per * 60 }));
  }

  function generate(options) {
    const sport = LIBRARY[options.sport] ? options.sport : 'Weightlifting';
    const lib = LIBRARY[sport];
    const lvl = LEVELS[options.level] || 1;
    const total = DURATIONS[options.duration] || 30;
    const gym = options.location === 'Gym';
    const available = new Set(gym ? EQUIPMENT.concat(['Gym']) : (options.equipment || []).filter(e => EQUIPMENT.includes(e)));
    const seed = Number.isFinite(options.seed) ? options.seed : Math.floor(Math.random() * 2 ** 31);
    const rand = mulberry32(seed);

    const [warmMin, coolMin] = FRAME[total] || FRAME[30];
    const workMin = total - warmMin - coolMin;
    const finisherMin = total >= 30 && lib.finisherShare ? Math.max(4, Math.round(workMin * lib.finisherShare)) : 0;
    const mainMin = workMin - finisherMin;

    const sections = [];
    const warmList = [WARMUP_COMMON[0]].concat(lib.warmup, shuffle(WARMUP_COMMON.slice(1), rand)).slice(0, warmMin >= 7 ? 4 : 3);
    sections.push({ title: 'Warm-up', note: '', items: buildTimedList(warmList, warmMin), seconds: warmMin * 60 });

    if (lib.circuit) {
      sections.push(buildCircuit(lib, lvl, available, mainMin * 60, rand));
    } else {
      const main = buildMain(lib, lvl, available, gym, mainMin * 60, rand);
      sections.push({ title: 'Main work', note: 'Rest times include setting up for the next set.', items: main.items, seconds: main.seconds });
    }

    const leftoverMin = Math.floor((mainMin * 60 - sections[sections.length - 1].seconds) / 60);
    if (finisherMin) {
      const finisher = buildFinisher(lib, lvl, available, finisherMin + Math.max(0, leftoverMin), rand);
      if (finisher) sections.push(finisher);
    }

    const coolList = lib.cooldown.concat(shuffle(COOLDOWN_COMMON, rand)).slice(0, coolMin >= 5 ? 3 : 2);
    sections.push({ title: 'Cool-down', note: '', items: buildTimedList(coolList, coolMin), seconds: coolMin * 60 });

    const estimatedMinutes = Math.round(sections.reduce((sum, s) => sum + s.seconds, 0) / 60);
    return {
      sport,
      level: Object.keys(LEVELS).find(key => LEVELS[key] === lvl),
      duration: `${total} min`,
      location: gym ? 'Gym' : 'Home',
      seed,
      estimatedMinutes,
      sections: sections.map(section => ({
        title: section.title,
        note: section.note,
        minutes: Math.round(section.seconds / 60),
        items: section.items.map(({ name, detail, cue }) => ({ name, detail, cue }))
      }))
    };
  }

  const api = { generate, EQUIPMENT, LIBRARY, LEVELS, DURATIONS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.SportlabWorkouts = api;
})(typeof window !== 'undefined' ? window : globalThis);
