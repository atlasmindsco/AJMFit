/**
 * Point exercises at Anthony's own demonstration videos in Google Drive.
 *
 * WHAT THIS CHANGES. For each line of a list file, writes one row in
 * public.exercise_videos tying an exercise name to a Drive video. The studio
 * then plays that video where it currently cycles the library's still
 * photographs -- in the quick demonstration sheet and in the exercise detail
 * panel. Nothing else is touched. An exercise with no row keeps its photos.
 *
 * WHY IT MATTERS. All 873 library exercises have stills and none have video.
 * Across every program Anthony has written there are 85 distinct exercises,
 * so 85 videos is the whole job, and the top dozen cover most of what a
 * client actually opens.
 *
 * THE ONE THING THAT WILL GO WRONG. A Drive link works perfectly for the
 * person who owns the file and shows everybody else a Google sign-in box.
 * The URL is identical either way, so this cannot be checked by reading it.
 * Every link is therefore FETCHED before anything is written, and a video
 * that is not shared is refused with its name printed. Without that check
 * this script's happy path would end with Anthony being told 40 videos are
 * live while every client sees a login screen.
 *
 * SCOPE. Only exercises whose names exist in public/exercises/exercises.json.
 * A name that does not match is refused rather than guessed at, with the
 * closest library name offered, because writing a video onto the wrong
 * exercise teaches somebody the wrong movement.
 *
 * THE LIST FILE. One exercise per line, name and link separated by a pipe or
 * a tab. Blank lines and lines starting with # are ignored.
 *
 *   Barbell Squat | https://drive.google.com/file/d/1AbC.../view?usp=sharing
 *   Dumbbell Bench Press | https://drive.google.com/file/d/1DeF.../view
 *
 * Dry run unless --confirm. The dry run fetches every link and prints exactly
 * what would be written and what would be refused.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/load-exercise-videos.mjs --file=videos.txt
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/load-exercise-videos.mjs --file=videos.txt --confirm
 */
/*
 * RUN WITH TYPE STRIPPING so the link handling comes from the one place it
 * lives, lib/drive-video.ts, rather than a second copy that drifts.
 */
import { readFileSync, existsSync } from 'node:fs'
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'
import { driveEmbedUrl, driveShareState } from '../../lib/drive-video.ts'

const args = parseArgs()
const sb = supa()

const listPath = typeof args.file === 'string' ? args.file : null
if (!listPath) fail('Pass --file=<list file>. See the comment at the top of this script.')
if (!existsSync(listPath)) fail(`No such file: ${listPath}`)

/* The library is the authority on what an exercise is called. */
const library = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const libNames = (Array.isArray(library) ? library : library.exercises).map((e) => e.name)
const libSet = new Set(libNames)

/**
 * Closest library name, so a typo gets a useful suggestion.
 *
 * Word overlap was not good enough. "Dumbell Bench Press" -- one b short --
 * shares "Bench" and "Press" with both the dumbbell and the barbell entry,
 * scored a tie, and the barbell one won on list order. Suggesting the wrong
 * implement is worse than suggesting nothing: it is an invitation to attach
 * a dumbbell video to a barbell exercise.
 *
 * Edit distance on the whole string gets it right, because a single missing
 * letter is distance 1 while a different first word is distance 6.
 */
function editDistance(a, b) {
  const m = a.length
  const n = b.length
  let prev = Array.from({ length: n + 1 }, (_, j) => j)
  for (let i = 1; i <= m; i++) {
    const cur = [i]
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    prev = cur
  }
  return prev[n]
}

function closest(name) {
  const n = name.toLowerCase()
  let best = null
  let bestDist = Infinity
  for (const candidate of libNames) {
    const d = editDistance(n, candidate.toLowerCase())
    if (d < bestDist) {
      bestDist = d
      best = candidate
    }
  }
  /* Only offer it when it is genuinely close -- within a quarter of the
     name's length. Otherwise say nothing rather than send him down a
     wrong path. */
  return bestDist <= Math.max(2, Math.ceil(n.length / 4)) ? best : null
}

const lines = readFileSync(listPath, 'utf8').split(/\r?\n/)
const rows = []
const refused = []

for (const [i, raw] of lines.entries()) {
  const line = raw.trim()
  if (!line || line.startsWith('#')) continue

  const parts = line.split(/\s*[|\t]\s*/)
  if (parts.length < 2) {
    refused.push({ line: i + 1, name: line, why: 'no link on this line (use  Name | link )' })
    continue
  }

  const name = parts[0].trim()
  const link = parts.slice(1).join(' ').trim()

  if (!libSet.has(name)) {
    const guess = closest(name)
    refused.push({
      line: i + 1,
      name,
      why: guess ? `not a library exercise — did you mean "${guess}"?` : 'not a library exercise',
    })
    continue
  }

  const embed = driveEmbedUrl(link)
  if (!embed) {
    refused.push({
      line: i + 1,
      name,
      why: link.includes('/drive/folders/')
        ? 'that is a folder link, not a video link — open the video and copy its own link'
        : 'not a Google Drive file link',
    })
    continue
  }

  rows.push({ name, embed })
}

/* Ask Google whether each one is actually shared. This is the check that
   stops a silent failure reaching clients, so it runs in the dry run too. */
console.log(`\nChecking sharing on ${rows.length} link${rows.length === 1 ? '' : 's'}...`)
const ready = []
for (const r of rows) {
  const state = await driveShareState(r.embed)
  if (state === 'public') {
    ready.push(r)
    console.log(`  ok        ${r.name}`)
  } else {
    const why = {
      private: 'NOT SHARED — clients would see a Google sign-in box',
      missing: 'no such file — the link is broken or the video was deleted',
      unknown: 'could not tell — Google did not give a clear answer',
    }[state]
    refused.push({ line: '-', name: r.name, why })
    console.log(`  REFUSED   ${r.name}  (${why})`)
  }
}

if (refused.length) {
  console.log(`\n${refused.length} refused:`)
  for (const r of refused) console.log(`  line ${r.line}: ${r.name} — ${r.why}`)
}

console.log(`\n${ready.length} ready to write, ${refused.length} refused.`)
if (!ready.length) {
  console.log('Nothing to do.\n')
  process.exit(refused.length ? 1 : 0)
}

requireConfirm(args, `attach ${ready.length} Drive video(s) to exercises`)

let written = 0
for (const r of ready) {
  const { error } = await sb.from('exercise_videos').upsert(
    {
      exercise_name: r.name,
      video_url: r.embed,
      video_source: 'drive',
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'exercise_name' },
  )
  if (error) {
    console.error(`  FAILED  ${r.name}: ${error.message}`)
    continue
  }
  written++
  console.log(`  wrote   ${r.name}`)
}

await logAction({
  action: 'load_exercise_videos',
  target: listPath,
  summary: `Attached ${written} Google Drive demonstration video(s) to exercises.`,
  detail: { written, refused: refused.length, names: ready.map((r) => r.name) },
})

console.log(`\nDone. ${written} written, ${refused.length} refused.\n`)
