/**
 * A video filename, turned into the exercise it demonstrates.
 *
 * Anthony films on a phone and saves to Drive, so the names coming in are
 * whatever he typed at the time: "barbell squat.mp4", "DB bench press
 * final.MOV", "incline-press-v2.mp4", and some that are still "IMG_4821.mov".
 *
 * THE RULE THIS IS BUILT AROUND. Attaching a video to the wrong exercise is
 * worse than attaching nothing. A client who opens "Barbell Squat" and is
 * shown a leg press learns the wrong movement, and nothing on the screen
 * tells them it is wrong. So this refuses anything it is not sure of and
 * hands it back to be decided by a person. A list of twelve names to sort
 * out by hand is a good outcome; one silently wrong video is not.
 *
 * It never invents an exercise. Every answer is a name that already exists
 * in public/exercises/exercises.json.
 */

export type NameMatch =
  | { kind: 'exact'; exercise: string; from: string }
  | { kind: 'confident'; exercise: string; from: string; why: string }
  | { kind: 'unsure'; from: string; candidates: string[] }
  | { kind: 'none'; from: string; why: string }

/**
 * Gym shorthand. Only entries that are unambiguous in a fitness context --
 * "db" is always dumbbell on a video of a man holding dumbbells. Anything
 * that could reasonably mean two things is left out, so it falls through to
 * the unsure pile instead of being guessed.
 */
const SHORTHAND: Record<string, string> = {
  db: 'dumbbell',
  dbs: 'dumbbell',
  bb: 'barbell',
  kb: 'kettlebell',
  ohp: 'overhead press',
  rdl: 'romanian deadlift',
  sldl: 'stiff legged deadlift',
  bor: 'bent over row',
  ohe: 'overhead extension',
  lat: 'lat',
  tri: 'tricep',
  tris: 'tricep',
  bi: 'bicep',
  bis: 'bicep',
  pull: 'pull',
  bw: 'bodyweight',
}

/**
 * Words that say something about the FILE, not the exercise. Stripped before
 * matching so "squat final v2 copy" and "squat" reach the same place.
 */
const NOISE = new Set([
  'demo', 'demonstration', 'demos', 'final', 'copy', 'new', 'old', 'edit',
  'edited', 'clip', 'video', 'vid', 'movie', 'take', 'raw', 'export',
  'img', 'image', 'mov', 'mp4', 'untitled', 'rec', 'recording', 'form',
  'tutorial', 'howto', 'how', 'to', 'the', 'a', 'and', 'of', 'for', 'with',
])

/** Everything that is not a word, plus extensions, dates and take numbers. */
function tokens(filename: string): string[] {
  return filename
    .replace(/\.[a-z0-9]{2,4}$/i, '')          // extension
    .replace(/\b\d{4}[-_]?\d{2}[-_]?\d{2}\b/g, ' ') // a date
    .replace(/\bv\d+\b/gi, ' ')                 // v2
    .replace(/[^a-z0-9]+/gi, ' ')               // separators
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => SHORTHAND[t] ?? t)
    .flatMap((t) => t.split(' '))
    .filter((t) => !NOISE.has(t))
    .filter((t) => !/^\d+$/.test(t))            // a bare take number
}

function normalise(s: string): string {
  return tokens(s).sort().join(' ')
}

/**
 * How alike two sets of words are, 0 to 1, counting BOTH lengths.
 *
 * The first version divided by the shorter side, which meant a one-word
 * filename scored a perfect 1.0 against any exercise containing that word:
 * "fly.mp4" was confidently matched to "Cable Rear Delt Fly". One word out
 * of four is not a match, it is a coincidence, and the measure could not
 * see the difference.
 *
 * Counting both lengths makes a short name against a long exercise score
 * low, which is what it deserves.
 */
function similarity(a: string[], b: string[]): number {
  const bs = new Set(b)
  const hits = a.filter((t) => bs.has(t)).length
  if (a.length + b.length === 0) return 0
  return (2 * hits) / (a.length + b.length)
}

/**
 * Match one filename against the library.
 *
 * `preferred` is the set of exercises that actually appear in somebody's
 * program -- 85 of the 873. A tie between a prescribed exercise and one
 * nobody has ever been given goes to the prescribed one, because that is
 * the one a client can open.
 */
export function matchExerciseName(
  filename: string,
  libraryNames: string[],
  preferred: Set<string> = new Set(),
): NameMatch {
  const from = filename
  const fileTokens = tokens(filename)

  if (fileTokens.length === 0) {
    return { kind: 'none', from, why: 'nothing in the name but noise or numbers' }
  }

  const fileNorm = normalise(filename)

  const scored = libraryNames.map((name) => {
    const nameTokens = tokens(name)
    const exact = normalise(name) === fileNorm
    return {
      name,
      exact,
      score: similarity(fileTokens, nameTokens),
      preferred: preferred.has(name),
      len: nameTokens.length,
    }
  })

  const exact = scored.filter((s) => s.exact)
  if (exact.length === 1) return { kind: 'exact', exercise: exact[0].name, from }
  if (exact.length > 1) {
    const pref = exact.filter((s) => s.preferred)
    if (pref.length === 1) return { kind: 'exact', exercise: pref[0].name, from }
    return { kind: 'unsure', from, candidates: exact.map((s) => s.name).slice(0, 5) }
  }

  /* One number now, counting both lengths -- see similarity(). */
  const ranked = scored
    .map((s) => ({ ...s, both: s.score }))
    .filter((s) => s.both > 0)
    .sort((a, b) =>
      b.both - a.both ||
      Number(b.preferred) - Number(a.preferred) ||
      a.len - b.len)

  if (ranked.length === 0) {
    return { kind: 'none', from, why: 'no library exercise shares a word with it' }
  }

  const top = ranked[0]
  const runnerUp = ranked[1]

  /* Confident only when the best is strong AND clearly ahead of the next.
     Two exercises that score the same mean the filename genuinely does not
     say which one it is. */
  const clear = !runnerUp || top.both - runnerUp.both >= 0.25
  if (top.both >= 0.8 && clear) {
    return {
      kind: 'confident',
      exercise: top.name,
      from,
      why: top.preferred ? 'strong match, and it is in a program' : 'strong match',
    }
  }

  return {
    kind: 'unsure',
    from,
    candidates: ranked.slice(0, 4).map((s) => s.name),
  }
}
