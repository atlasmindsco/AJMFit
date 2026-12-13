/**
 * A still of Anthony, for every exercise he has filmed.
 *
 * WHY. Before a client taps a demonstration they see a thumbnail, and that
 * thumbnail was the library's stock illustration even for the exercises he
 * has filmed himself. His words: "it still shows the default art instead of
 * showing a picture of me." The video was right and the first thing anybody
 * saw was not.
 *
 * It also fixes a smaller thing: a <video> with no poster is a black
 * rectangle until the first frame decodes. With one it is a photograph
 * immediately.
 *
 * WHICH FRAME. Not the first. A video usually opens on somebody walking
 * into shot or standing still, which looks like nothing. A frame a third of
 * the way in is mid-movement, where the exercise is recognisable and the
 * person is clearly him rather than a drawing.
 *
 * WHAT THIS CHANGES. Writes one JPEG per video into the same bucket and
 * sets thumbnail_url on the row. Touches no video and no match.
 *
 * Dry run unless --confirm.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/make-video-posters.mjs
 *   ... --confirm
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'

const args = parseArgs()
const sb = supa()
const BUCKET = 'exercise-videos'
const WORK = '.video-work'

const { data: rows, error } = await sb
  .from('exercise_videos')
  .select('exercise_name, video_url, thumbnail_url')
  .order('exercise_name')
if (error) fail(error.message)

const todo = (rows ?? []).filter((r) => /\.(mp4|webm)(\?|$)/i.test(r.video_url ?? ''))
if (!todo.length) { console.log('\nNo playable videos to take a still from.\n'); process.exit(0) }

console.log(`\n${todo.length} video(s):\n`)
for (const r of todo) console.log(`  ${r.thumbnail_url ? 'has a still  ' : 'needs a still'}  ${r.exercise_name}`)

requireConfirm(args, `take a still from ${todo.length} video(s) and set them as thumbnails`)

if (!existsSync(WORK)) mkdirSync(WORK)
const slug = (n) => n.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

let done = 0
for (const r of todo) {
  const key = slug(r.exercise_name)
  const mp4 = `${WORK}/${key}.mp4`
  const jpg = `${WORK}/${key}.jpg`
  process.stdout.write(`\n  ${r.exercise_name}\n`)
  try {
    process.stdout.write('    fetching... ')
    execFileSync('curl', ['-sL', '--fail', '-o', mp4, r.video_url], { stdio: ['ignore', 'ignore', 'pipe'] })
    process.stdout.write('ok\n')

    const duration = Number(
      execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', mp4])
        .toString().trim(),
    )
    const at = Number.isFinite(duration) && duration > 1 ? (duration / 3).toFixed(2) : '0.5'

    process.stdout.write(`    still at ${at}s... `)
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-ss', String(at), '-i', mp4,
      '-frames:v', '1', '-q:v', '4',
      '-vf', "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      jpg,
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    process.stdout.write(`${(statSync(jpg).size / 1024).toFixed(0)} KB\n`)

    process.stdout.write('    uploading... ')
    const { error: upErr } = await sb.storage.from(BUCKET).upload(`${key}.jpg`, readFileSync(jpg), {
      contentType: 'image/jpeg', upsert: true, cacheControl: '31536000',
    })
    if (upErr) throw new Error(upErr.message)
    const { data: pub } = sb.storage.from(BUCKET).getPublicUrl(`${key}.jpg`)

    const { error: dbErr } = await sb
      .from('exercise_videos')
      .update({ thumbnail_url: pub.publicUrl, updated_at: new Date().toISOString() })
      .eq('exercise_name', r.exercise_name)
    if (dbErr) throw new Error(dbErr.message)

    process.stdout.write('done\n')
    done++
  } catch (e) {
    process.stdout.write(`\n    FAILED: ${e.message}\n`)
  } finally {
    for (const f of [mp4, jpg]) if (existsSync(f)) rmSync(f)
  }
}
try { rmSync(WORK, { recursive: true }) } catch {}

await logAction({
  action: 'make_video_posters',
  target: BUCKET,
  summary: `Took a still from ${done} demonstration video(s) for use as thumbnails.`,
  detail: { done },
})
console.log(`\n${done} of ${todo.length} done.\n`)
