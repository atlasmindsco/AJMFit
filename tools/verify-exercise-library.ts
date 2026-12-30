/**
 * The exercise library page tells the truth about which exercises have a video.
 */
import { readFileSync } from 'node:fs'
import { listLibrary, videoCounts, videoFor } from '../lib/exercise-library.ts'
import type { LibraryExercise } from '../lib/builder-rules.ts'

let failed = 0
let passed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (cond) passed++
  else failed++
  console.log(`  ${cond ? '✓' : '✖'} ${label}${cond || !extra ? '' : ` -- ${extra}`}`)
}
/* Comments blanked, so a sentence about the code cannot pass as the code. */
const read = (p: string) =>
  readFileSync(p, 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^[ \t]*\/\/.*$/gm, '')

const all = JSON.parse(readFileSync('public/exercises/library-slim.json', 'utf8')) as LibraryExercise[]
const videos = {
  'Dumbbell Flyes': { videoUrl: 'https://x/a.mp4', thumbnailUrl: 'https://x/a.jpg' },
  Pullups: { videoUrl: 'https://x/b.mp4' },
  Plank: { thumbnailUrl: 'https://x/c.jpg' },
}
const any = { search: '', group: null }

ok(videoFor(videos, 'Pullups') !== null, 'a linked exercise has a video')
ok(videoFor(videos, 'Plank') === null, 'a row with no link does not count: nothing would play')
ok(videoFor(videos, 'constructor') === null, 'a name that is an object built-in has no video')

const c = videoCounts(all, videos)
ok(c.all === all.length && c.video === 2 && c.none === all.length - 2, 'the counts add up', JSON.stringify(c))

const names = (video: 'all' | 'video' | 'none', f = any) => listLibrary(all, videos, { ...f, video }).map((e) => e.name)
ok(names('video').join() === 'Dumbbell Flyes,Pullups', '"Has video" lists exactly those', names('video').join())
ok(names('none').length === c.none && !names('none').includes('Pullups'), '"No video" lists everything else')
ok(names('none').includes('Plank'), 'including the row with no link')
ok(names('all').length === all.length, '"All" drops nothing')
ok(names('all').slice(0, 2).join() === 'Dumbbell Flyes,Pullups', 'videos come first')
ok(names('all')[2] === [...names('none')].sort((a, b) => a.localeCompare(b))[0], 'then A to Z')
ok(names('video', { search: 'FLY', group: null }).join() === 'Dumbbell Flyes', 'search ignores capitals and combines with the filter')
ok(names('video', { search: '', group: 'back' }).join() === 'Pullups', 'so does the muscle button', names('video', { search: '', group: 'back' }).join())

const page = read('components/exercises/ExerciseLibrary.tsx')
ok(/if \(!res\.ok\) throw/.test(page) && /setState\('failed'\)/.test(page), 'a failed load is shown as a failure, not as "No video"')
ok(/onClick=\{\(\) => void load\(\)\}/.test(page), 'and can be retried')
for (const p of ['components/exercises/ExerciseLibrary.tsx', 'app/studio/programs/page.tsx']) {
  const players = read(p).match(/<video\b[\s\S]*?\/>/g) ?? []
  ok(
    players.length > 0 && players.every((v) => /controlsList="nodownload"/.test(v)),
    `${p} offers no download button: the licensed clips do not allow one`,
    `${players.length} players`,
  )
}
const helper = read('lib/exercise-videos.ts')
const start = helper.indexOf('export async function getAllStoredExerciseVideos')
const fn = helper.slice(start, helper.indexOf('export async function getStoredExerciseVideo('))
ok(start > 0 && /if \(error\) throw/.test(fn), 'and the server does not turn a failed read into an empty list')

for (const p of ['app/studio/exercises/page.tsx', 'app/luffy/exercises/page.tsx']) {
  ok(/<ExerciseLibrary \/>/.test(read(p)), `${p} shows the library`)
}
ok(/'\/studio\/exercises'/.test(read('lib/nav.ts')), 'the app menu links to it')
ok(/'\/luffy\/exercises'/.test(read('app/luffy/layout.tsx')), 'and so does the coach menu')

console.log(failed === 0 ? `\nAll ${passed} checks passed.\n` : `\n${failed} CHECKS FAILED\n`)
process.exit(failed === 0 ? 0 : 1)
