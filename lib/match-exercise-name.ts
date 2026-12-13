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
 * Words that CHANGE the exercise rather than describe it more precisely.
 *
 * This is the difference between a match and a mistake. "Wide grip
 * pull-ups" is textually closest to "Wide-Grip Rear Pull-Up" -- it shares
 * three words out of four, more than any other entry -- but a rear pull-up
 * is behind the neck, a different movement with a different shoulder
 * position, and it is not even in one of his programs. The plain "Pullups"
 * he does prescribe shares only one word and loses on every text measure.
 *
 * No scoring rule finds that. It needs to be told.
 *
 * So: if the exercise carries one of these words and the filename does not,
 * confidence is withdrawn and the name is handed back to be decided. The
 * implements are here for the same reason -- a video called "incline bench
 * press" might be dumbbells, and attaching it to the barbell entry is the
 * exact wrong-implement error this is all built to avoid.
 *
 * It is deliberately a short list of words that genuinely change what the
 * person is doing. Being wrong in the cautious direction costs a line on a
 * list for Anthony to confirm. Being wrong the other way teaches somebody
 * the wrong movement.
 */
const CONTRASTIVE = new Set([
  // a different movement
  'rear', 'behind', 'reverse', 'decline', 'incline', 'negative', 'kipping',
  'assisted', 'scapular', 'isometric', 'eccentric', 'paused', 'deficit',
  'single', 'alternating', 'unilateral', 'seated', 'standing', 'lying',
  'prone', 'supine', 'kneeling',
  // a different implement
  'barbell', 'dumbbell', 'cable', 'machine', 'smith', 'band', 'kettlebell',
  'landmine', 'trap', 'hex', 'resistance', 'weighted', 'bodyweight',
])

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

/**
 * "curls" and "Curl" are the same exercise.
 *
 * He writes plurals and the library writes singulars -- "EZ bar curls"
 * against "EZ-Bar Curl", "Zercher squats" against "Zercher Squats". Without
 * this the first pair does not share a single word.
 *
 * Words ending "ss" are left alone so "press" does not become "pres", and
 * very short words are left alone so "abs" does not become "ab".
 */
function singular(t: string): string {
  if (t.length <= 3) return t
  if (t.endsWith('ss')) return t
  return t.endsWith('s') ? t.slice(0, -1) : t
}

/**
 * Gym words that are one word in the library and two on a phone.
 *
 * "Close grip pull down" was offered three bench presses, because the
 * library writes "Pulldown" and the filename writes "pull down", so the
 * two shared nothing but "close" and "grip" -- which the close-grip
 * PRESSES also share. The right exercise was not even a candidate.
 *
 * Applied to both sides, so they meet in the middle.
 */
function joinCompounds(text: string): string {
  return text
    .replace(/\bpull[\s_-]*downs?\b/gi, 'pulldown')
    .replace(/\bpull[\s_-]*ups?\b/gi, 'pullup')
    .replace(/\bchin[\s_-]*ups?\b/gi, 'chinup')
    .replace(/\bpush[\s_-]*ups?\b/gi, 'pushup')
    .replace(/\bsit[\s_-]*ups?\b/gi, 'situp')
    .replace(/\bstep[\s_-]*ups?\b/gi, 'stepup')
    .replace(/\bpush[\s_-]*downs?\b/gi, 'pushdown')
    .replace(/\bdead[\s_-]*lifts?\b/gi, 'deadlift')
    .replace(/\bpull[\s_-]*overs?\b/gi, 'pullover')
    .replace(/\bkick[\s_-]*backs?\b/gi, 'kickback')
    .replace(/\bcross[\s_-]*overs?\b/gi, 'crossover')
    .replace(/\blay[\s_-]*downs?\b/gi, 'laydown')
}

/** Everything that is not a word, plus extensions, dates and take numbers. */
function tokens(filename: string): string[] {
  return joinCompounds(filename)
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
    .map(singular)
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
 * Does this exercise carry a word that makes it a different movement from
 * the one the filename names?
 */
function changesTheExercise(fileTokens: string[], exerciseName: string): boolean {
  const theirs = tokens(exerciseName)
  const mine = new Set(fileTokens)
  return theirs.some((t) => CONTRASTIVE.has(t) && !mine.has(t))
}

/** Match against one given set of names. */
function matchWithin(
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

  /* EVERY WORD OF THE FILENAME IS IN EXACTLY ONE EXERCISE.
     "barbell bench press" is wholly inside "Barbell Bench Press - Medium
     Grip". Similarity scores that down for the two words it does not have,
     so the right answer sat below the bar while decline and guillotine
     variants nobody is prescribed tied above it.

     Full containment is a much stronger signal than a score: the filename
     says nothing the exercise contradicts. It is only trusted when exactly
     ONE candidate contains the lot -- two means the filename genuinely does
     not choose between them -- and when the filename has at least two words
     to go on, so "press.mp4" cannot ride in on it. */
  if (fileTokens.length >= 2) {
    /* A candidate whose extra words change the movement is not a candidate
       at all. Without this, "barbell bench press" had two containers -- the
       flat one he programs 38 times and the INCLINE one -- so it counted as
       ambiguous and was refused, when only one of the two is the exercise
       the filename actually names. */
    const containing = scored.filter((c) => {
      const theirs = new Set(tokens(c.name))
      if (!fileTokens.every((t) => theirs.has(t))) return false
      return !changesTheExercise(fileTokens, c.name)
    })
    if (containing.length === 1 && !changesTheExercise(fileTokens, containing[0].name)) {
      return {
        kind: 'confident',
        exercise: containing[0].name,
        from,
        why: 'every word of the filename is in this exercise and no other',
      }
    }
  }

  const top = ranked[0]
  const runnerUp = ranked[1]

  /* Confident only when the best is strong AND clearly ahead of the next.
     Two exercises that score the same mean the filename genuinely does not
     say which one it is. */
  const clear = !runnerUp || top.both - runnerUp.both >= 0.25
  if (top.both >= 0.8 && clear && !changesTheExercise(fileTokens, top.name)) {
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

/**
 * Match a filename to an exercise, looking where it matters first.
 *
 * The library has 873 exercises and many are near-duplicates: a plain
 * "barbell bench press" has to compete with the decline one, the
 * guillotine one and the Smith machine one. Scored against all 873, the
 * right answer loses on a tie and the whole thing is refused.
 *
 * But only 85 of those 873 appear in anybody's program, and a video
 * attached to an exercise nobody is prescribed has nowhere to be seen. So
 * the exercises in real programs are searched FIRST. Among those the
 * near-duplicates mostly do not exist, the ties disappear, and the answer
 * is both findable and the one a client can actually open.
 *
 * The full library is still searched afterwards, so a video filmed ahead
 * of a program that does not exist yet is not lost. It is simply held to
 * the same standard: confident, or handed back.
 */
export function matchExerciseName(
  filename: string,
  libraryNames: string[],
  preferred: Set<string> = new Set(),
): NameMatch {
  if (preferred.size > 0 && preferred.size < libraryNames.length) {
    const inPrograms = libraryNames.filter((n) => preferred.has(n))
    const hit = matchWithin(filename, inPrograms, preferred)
    if (hit.kind === 'exact' || hit.kind === 'confident') return hit
  }
  return matchWithin(filename, libraryNames, preferred)
}
