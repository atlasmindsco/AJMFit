/**
 * Move the demonstrations off Google Drive and into our own storage.
 *
 * WHY. Drive will not play inside the app. It is a file viewer, not a video
 * host: its embed renders its own player with a pop-out button, and on a
 * phone it sends the client out to Drive instead of playing in place.
 * Anthony opened a demonstration, got bounced to Drive, and said -- fairly
 * -- that is not what he wants. Asking Drive for the file directly, the way
 * a <video> tag would, returns nothing playable; it only serves through its
 * own viewer. There is no setting that fixes this. The file has to live
 * somewhere that serves video.
 *
 * THE OTHER HALF. The originals are 4K at 25 Mbit/s -- 59 MB for nineteen
 * seconds. Nobody needs 4K to see where an elbow goes, and a client on gym
 * wifi would wait through all of it. Re-encoded to 720 on the long side
 * they come out around 1 MB, which starts instantly.
 *
 * WHAT THIS CHANGES. For each row still pointing at Drive: downloads the
 * original, re-encodes it, uploads it to the exercise-videos bucket, and
 * repoints the row. Drive is left untouched -- the originals stay exactly
 * where they are, so this is reversible by putting the old URL back.
 *
 * Dry run unless --confirm.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/rehost-videos-to-storage.mjs
 *   ... --confirm
 *   ... --only="Pullups"      just one, by exercise name
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'
import { driveFileId } from '../../lib/drive-video.ts'

const args = parseArgs()
const sb = supa()
const BUCKET = 'exercise-videos'
const WORK = '.video-work'

const { data: rows, error } = await sb
  .from('exercise_videos')
  .select('exercise_name, video_url, video_source')
  .order('exercise_name')
if (error) fail(error.message)

const todo = (rows ?? [])
  .filter((r) => driveFileId(r.video_url) !== null)
  .filter((r) => (typeof args.only === 'string' ? r.exercise_name === args.only : true))

if (!todo.length) {
  console.log('\nNothing still on Drive.\n')
  process.exit(0)
}

console.log(`\n${todo.length} video(s) still served from Drive:\n`)
for (const r of todo) console.log(`  ${r.exercise_name}`)

requireConfirm(args, `re-encode and re-host ${todo.length} video(s)`)

if (!existsSync(WORK)) mkdirSync(WORK)

/** A file name that is safe in a URL and recognisably the exercise. */
function slug(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
}

let done = 0
let savedBytes = 0
const results = []

for (const r of todo) {
  const id = driveFileId(r.video_url)
  const key = slug(r.exercise_name)
  const raw = `${WORK}/${key}-raw.mp4`
  const web = `${WORK}/${key}.mp4`
  process.stdout.write(`\n  ${r.exercise_name}\n`)

  try {
    process.stdout.write('    downloading... ')
    execFileSync('curl', [
      '-sL', '--fail', '-o', raw,
      `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    const rawSize = statSync(raw).size
    process.stdout.write(`${(rawSize / 1048576).toFixed(1)} MB\n`)

    process.stdout.write('    re-encoding... ')
    execFileSync('ffmpeg', [
      '-y', '-loglevel', 'error', '-i', raw,
      '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '26',
      '-profile:v', 'high', '-level', '4.0',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '1',
      '-movflags', '+faststart', '-pix_fmt', 'yuv420p',
      web,
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    const webSize = statSync(web).size
    process.stdout.write(`${(webSize / 1048576).toFixed(2)} MB  (${(rawSize / webSize).toFixed(0)}x smaller)\n`)

    process.stdout.write('    uploading... ')
    const { error: upErr } = await sb.storage.from(BUCKET).upload(`${key}.mp4`, readFileSync(web), {
      contentType: 'video/mp4', upsert: true, cacheControl: '31536000',
    })
    if (upErr) throw new Error(upErr.message)
    const { data: pub } = sb.storage.from(BUCKET).getPublicUrl(`${key}.mp4`)

    /* Only now is the row repointed. If anything above threw, the row still
       points at Drive and the exercise still shows something. */
    const { error: dbErr } = await sb
      .from('exercise_videos')
      .update({ video_url: pub.publicUrl, video_source: 'storage', updated_at: new Date().toISOString() })
      .eq('exercise_name', r.exercise_name)
    if (dbErr) throw new Error(dbErr.message)

    process.stdout.write('done\n')
    done++
    savedBytes += rawSize - webSize
    results.push({ exercise: r.exercise_name, rawMB: +(rawSize / 1048576).toFixed(1), webMB: +(webSize / 1048576).toFixed(2) })
  } catch (e) {
    process.stdout.write(`\n    FAILED: ${e.message}\n    row left pointing at Drive\n`)
  } finally {
    for (const f of [raw, web]) if (existsSync(f)) rmSync(f)
  }
}

try { rmSync(WORK, { recursive: true }) } catch {}

await logAction({
  action: 'rehost_exercise_videos',
  target: BUCKET,
  summary: `Re-encoded and re-hosted ${done} demonstration video(s) off Google Drive.`,
  detail: { done, savedMB: +(savedBytes / 1048576).toFixed(1), results },
})

console.log(`\n${done} of ${todo.length} re-hosted. ${(savedBytes / 1048576).toFixed(0)} MB of download saved per full viewing.\n`)
