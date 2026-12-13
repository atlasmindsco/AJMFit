/**
 * Anthony's own demonstration videos actually reach the client.
 *
 * Three things have to hold and each has failed once already while this was
 * being built:
 *
 *   1. A Drive share link becomes a link that plays. A /view link is a web
 *      page, not a video.
 *   2. A video that is not shared is refused BEFORE it is written. The link
 *      works for the person who owns it and shows everybody else a sign-in
 *      box, and the URL is identical, so this is only knowable by fetching.
 *   3. The studio actually plays it. The table and its API existed for
 *      months while the only components that read them were rendered on no
 *      screen at all, so a video could have been stored and seen by nobody.
 */
import { readFileSync, readdirSync } from 'node:fs'
import {
  driveFileId,
  driveEmbedUrl,
  isDriveEmbedUrl,
  driveShareState,
} from '@/lib/drive-video'

/**
 * Code with the comments taken out.
 *
 * Without this, disabling the sharing check and leaving its name in a
 * trailing comment passed every check below. The regression test that
 * commented the call out was reported as safe, which is the precise
 * failure this file exists to prevent. A pattern that matches a sentence
 * about the code instead of the code is not a check.
 *
 * The ':' guard keeps https:// from being read as the start of a comment.
 */
function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(/\r?\n/)
    .map((line) => line.replace(/(^|[^:])\/\/.*$/, '$1'))
    .join('\n')
}

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) console.log(`  ok   ${label}`)
  else {
    failed++
    console.log(`  FAIL  ${label}${extra ? `  — ${extra}` : ''}`)
  }
}

const ID = '1AbCdEfGhIjKlMnOpQrSt'
const EMBED = `https://drive.google.com/file/d/${ID}/preview`

/* AN EXERCISE OF OURS MUST HAVE SOMETHING TO SHOW.

   Anthony: "the wide grip standing barbell curl should be the wide grip
   EZ bar curl." He is right -- on a curl the bar IS the exercise, and a
   straight bar and an EZ bar put the wrist in different places. So the
   library now carries a Wide-Grip EZ-Bar Curl of our own.

   An exercise we add has no free-exercise-db folder, so it has no
   photographs. That is fine while it has a video. It is NOT fine on its
   own: a custom entry with neither would be a name on a list that shows
   a client an empty grey square.

   Every custom exercise must therefore be named in docs/videos, which is
   where a filmed demonstration is recorded. */
{
  const library = JSON.parse(
    readFileSync(new URL('../public/exercises/exercises.json', import.meta.url), 'utf8'),
  ) as Array<{ name: string; images: string[]; custom?: boolean }>
  const ours = library.filter((e) => e.custom === true)

  const notes = readdirSync(new URL('../docs/videos/', import.meta.url))
    .map((f) => readFileSync(new URL('../docs/videos/' + f, import.meta.url), 'utf8'))
    .join('\n')

  const unfilmed = ours.filter((e) => !notes.includes(e.name))
  ok(
    unfilmed.length === 0,
    'every exercise of our own has a filmed demonstration recorded for it',
    unfilmed.map((e) => e.name).join(', '),
  )
  ok(
    ours.every((e) => e.images.length === 0),
    'and none of them borrows another exercise\'s photographs',
    ours.find((e) => e.images.length)?.name ?? '',
  )
}

/* A re-download must not quietly delete them. */
{
  const dl = readFileSync(new URL('../scripts/download-exercises.mjs', import.meta.url), 'utf8')
  ok(/custom === true/.test(dl), 'the library downloader keeps exercises of our own')
  ok(/readFile/.test(dl.split('\n').find((l) => l.includes('fs/promises')) ?? ''),
     'and imports what it needs to read them back')
}

console.log('\nA SHARE LINK BECOMES A LINK THAT PLAYS\n')

for (const [shape, link] of [
  ['the Share button', `https://drive.google.com/file/d/${ID}/view?usp=sharing`],
  ['a copied address', `https://drive.google.com/file/d/${ID}/view?usp=drive_link`],
  ['an older open link', `https://drive.google.com/open?id=${ID}`],
  ['a download link', `https://drive.google.com/uc?export=download&id=${ID}`],
  ['the bare id', ID],
] as const) {
  ok(driveEmbedUrl(link) === EMBED, `${shape} turns into a playable link`, `got ${driveEmbedUrl(link)}`)
}

ok(isDriveEmbedUrl(EMBED), 'a playable link is recognised as one')
ok(!isDriveEmbedUrl(`https://drive.google.com/file/d/${ID}/view`), 'a /view link is NOT treated as playable')

console.log('\nWHAT IS NOT A VIDEO IS REFUSED\n')

ok(
  driveFileId('https://drive.google.com/drive/folders/1u5aZIYUJ0es9hC3RloMKr') === null,
  'a folder link is refused — a folder is not one video',
)
ok(driveFileId('https://www.youtube.com/watch?v=abc123') === null, 'a YouTube link is not taken for a Drive file')
ok(driveFileId('') === null, 'an empty line is refused')
ok(driveFileId('not a link at all') === null, 'prose is refused')

console.log('\nAN UNSHARED VIDEO IS CAUGHT BEFORE IT IS WRITTEN\n')

/* The status codes below are what Drive actually answered when asked, not
   what a private resource ought to answer. The first version of
   driveShareState had no case for 401 -- the single most important one --
   and reported a private video as "could not tell". */
const reply = (status: number, location?: string) =>
  (async () =>
    ({ status, headers: { get: () => location ?? null } }) as unknown as Response) as typeof fetch

ok((await driveShareState(EMBED, reply(200))) === 'public', 'a shared video is allowed through')
ok((await driveShareState(EMBED, reply(401))) === 'private', 'a video that is NOT shared is caught (401)')
ok((await driveShareState(EMBED, reply(403))) === 'private', 'a forbidden video is caught (403)')
ok((await driveShareState(EMBED, reply(404))) === 'missing', 'a deleted video is caught (404)')
ok(
  (await driveShareState(EMBED, reply(302, 'https://accounts.google.com/ServiceLogin?x=1'))) === 'private',
  'a redirect to a Google sign-in is caught',
)
ok((await driveShareState(EMBED, reply(500))) === 'unknown', 'an unclear answer is never reported as fine')

const threw = (async () => {
  throw new Error('network down')
}) as unknown as typeof fetch
ok((await driveShareState(EMBED, threw)) === 'unknown', 'a network failure is never reported as fine')

console.log('\nTHE LOADER REFUSES RATHER THAN GUESSES\n')

const loader = stripComments(readFileSync('tools/ops/load-exercise-videos.mjs', 'utf8'))
/* A CALL, not a mention. The import line alone satisfied /driveShareState/,
   so commenting out the only call still passed. */
ok(/await driveShareState\(/.test(loader), 'the loader actually calls the sharing check')
ok(
  loader.indexOf('await driveShareState(') !== -1 &&
    loader.indexOf('await driveShareState(') < loader.indexOf("from('exercise_videos').upsert"),
  'the sharing check runs BEFORE the write, not after',
)
ok(/requireConfirm/.test(loader), 'the loader is a dry run unless --confirm')
ok(/libSet\.has\(name\)/.test(loader), 'an exercise name is checked against the library')
/* The loader no longer carries its own matcher. It calls the shared one,
   which is tested properly in verify-video-matching.ts -- a second copy
   here would be a second thing to drift. */
ok(/matchExerciseName\(/.test(loader), 'a filename is resolved by the shared matcher')
ok(
  /match\.kind === 'unsure'/.test(loader),
  'a name the matcher cannot place is refused, not attached to a guess',
)
ok(/logAction/.test(loader), 'what it wrote is recorded in the action log')

console.log('\nTHE STUDIO ACTUALLY PLAYS IT\n')

const page = stripComments(readFileSync('app/studio/programs/page.tsx', 'utf8'))
ok(/function useExerciseVideo\(/.test(page), 'there is one lookup shared by both demonstration views')
ok((page.match(/useExerciseVideo\(/g) ?? []).length >= 3, 'both the quick sheet and the detail panel use it')
ok(/useExerciseVideo\(name\)/.test(page), 'the quick sheet looks the video up by the name on screen')
ok(
  /useExerciseVideo\(selectedSwapped\)/.test(page),
  'the detail panel uses the SWAPPED name — a swapped exercise must not show the old video',
)
/* IT PLAYS WHERE THE CLIENT IS STANDING.

   Drive is a file viewer, not a video host. Its embed carries a pop-out
   button and on a phone it sends the client out to Drive instead of
   playing in place -- which is exactly what happened when Anthony tapped
   one. Our own storage serves plain MP4s, so the player is a plain video
   element and stays on the screen. */
ok(/function ExerciseVideo\(/.test(page), 'there is one player, shared by both views')
ok((page.match(/<ExerciseVideo[\s]/g) ?? []).length >= 2, 'both views use it')
/* The presence of "<video" in the file proves nothing -- it stayed there,
   unreachable, when isFile was pinned to false and the check still passed.
   What matters is that the choice is MADE FROM THE URL. */
ok(/<video/.test(page), 'an MP4 plays in a real video element, not an embedded viewer')
ok(
  /const isFile = \/\\\.\(mp4/.test(page),
  'and the player is chosen by looking at the link, not pinned to one kind',
)
ok(
  /playsInline/.test(page),
  'playsInline is set — without it iOS takes the video full screen, which is the same bounce by another route',
)
ok(/muted/.test(page) && /loop/.test(page), 'it loops silently, the way a demonstration should')
ok(
  /if \(isFile\)/.test(page) && /<iframe/.test(page),
  'a non-MP4 link still falls back to an embed rather than breaking',
)
ok(
  /videoUrl \? \(/.test(page) && /ExerciseImageCycler/.test(page),
  'the library photographs remain the fallback when there is no video',
)
const route = stripComments(readFileSync('app/api/exercises/videos/route.ts', 'utf8'))
ok(/getStoredExerciseVideo/.test(route), 'the GET reads the stored video')
ok(
  !/await getExerciseVideo\(/.test(route),
  'the GET does NOT call the fetch-and-cache path — a read must not write a row or call a paid API',
)

const lib = stripComments(readFileSync('lib/exercise-videos.ts', 'utf8'))
ok(/'drive'/.test(lib), 'a Drive video is a recognised kind of video')
ok(/export async function getStoredExerciseVideo/.test(lib), 'the read-only lookup exists')

/* THE STEP BETWEEN THE DATA AND THE SCREEN.

   exercise_videos is protected by "auth.uid() is not null". The module
   client in lib/exercise-videos.ts is the BROWSER one; imported into a
   route handler it carries no session, so the select matched nothing and
   the route answered {video:null} for every exercise, forever.

   Nothing errored. The rows were right. The player worked. Both ends were
   checked and the join between them was not, so nine videos were stored
   and reported as working while the app could not see one of them. It took
   Anthony opening the app to find it. */
ok(
  /createClient\(\)/.test(route),
  'the route makes a server client, which carries the signed-in user',
)
ok(
  /getStoredExerciseVideo\(exerciseName, supabase\)/.test(route),
  'and PASSES it to the lookup — without it, RLS returns nothing',
)
ok(
  /client\?: \{ from:/.test(lib),
  'the lookup accepts the caller\'s client rather than forcing its own',
)


/* A PICTURE OF HIM, BEFORE ANYBODY TAPS.

   The videos played, and the thumbnail a client saw first was still the
   library's stock drawing. Anthony: "it still shows the default art instead
   of showing a picture of me." The demonstration was right and the only
   thing visible was not -- which is the same shape of mistake as the route
   that could not read a row: the part nobody checked was the part between
   the data and the eye. */
ok(
  /function useAllExerciseVideos\(/.test(page),
  'the screen asks once for every stored video, rather than once per exercise',
)
ok(
  /all=1/.test(page) && /all'\) === '1'/.test(route),
  'and the route answers that question',
)
ok(
  /getAllStoredExerciseVideos\(supabase\)/.test(route),
  'passing its own client, for the reason the single lookup had to',
)
ok(
  /const shot = exerciseVideos\[ex\.name\]\?\.thumbnailUrl/.test(page),
  "a day's thumbnail prefers a still from his video over a drawing",
)
ok(
  /const ownShot =/.test(page) && /src=\{ownShot \?\? dbMatch\?\.images\[0\]\}/.test(page),
  'and so does an exercise row',
)
ok(
  /posterUrl: j\?\.video\?\.thumbnailUrl/.test(page),
  'the hook keeps the still instead of dropping it',
)
ok(
  /poster=\{poster\}/.test(page) && (page.match(/poster=\{(posterUrl|detailVideoPoster)/g) ?? []).length === 2,
  'and both players show it, so a demonstration is a photograph before it is a black box',
)
ok(
  /'storage'/.test(lib),
  'storage is a recognised home for a video',
)

console.log(
  failed === 0
    ? `\nAll exercise video checks passed.\n(link handling and refusals tested offline with stubbed replies; the stored videos themselves are behind a login and were not played)\n`
    : `\n${failed} CHECKS FAILED\n`,
)
process.exit(failed === 0 ? 0 : 1)
