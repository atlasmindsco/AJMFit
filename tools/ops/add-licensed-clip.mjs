/**
 * Host one licensed demonstration clip and tie it to an exercise.
 *
 * For clips that were bought or explicitly licensed (MoveKit, 30 Dec 2026),
 * as opposed to the ones Anthony films, which come through
 * load-exercise-videos.mjs.
 *
 * TWO RULES, both enforced below rather than remembered:
 *
 *   1. ANTHONY'S OWN VIDEO WINS. If the exercise already has a row this
 *      refuses. It inserts, never upserts, so even a race cannot replace one.
 *   2. THE CLIP NEVER ENTERS THE REPO. The repo is public and the licence
 *      forbids publishing the raw files, so a source path inside it is refused.
 *
 * The bucket serves a file to anybody holding its address, which is what the
 * licence calls an address used for playback. It cannot be listed.
 *
 *   node --experimental-strip-types --import ./tools/_alias-hook.mjs \
 *     tools/ops/add-licensed-clip.mjs --exercise="Dumbbell Flyes" \
 *     --video=<mp4> --poster=<png> --licence="MoveKit free sample, v1.3" [--confirm]
 */
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve, relative, isAbsolute } from 'node:path'
import sharp from 'sharp'
import { supa, parseArgs, requireConfirm, logAction, fail } from './_lib.mjs'

const args = parseArgs()
const BUCKET = 'exercise-videos'

for (const k of ['exercise', 'video', 'poster', 'licence']) {
  if (typeof args[k] !== 'string' || !args[k]) fail(`--${k}= is required`)
}
for (const k of ['video', 'poster']) {
  if (!existsSync(args[k])) fail(`${k} not found: ${args[k]}`)
  const rel = relative(process.cwd(), resolve(args[k]))
  if (!rel.startsWith('..') && !isAbsolute(rel)) fail(`${k} is inside the public repo; keep licensed files outside it`)
}

/* The app looks a video up by exact name, so a typo would be a silent no-op. */
const raw = JSON.parse(readFileSync('public/exercises/exercises.json', 'utf8'))
const library = Array.isArray(raw) ? raw : raw.exercises
if (!library.some((e) => e.name === args.exercise)) fail(`"${args.exercise}" is not an exercise in the library`)

const sb = supa()
const { data: existing, error } = await sb.from('exercise_videos').select('id').eq('exercise_name', args.exercise)
if (error) fail(error.message)
if (existing.length) fail(`"${args.exercise}" already has a video; not replacing it`)

const key = args.exercise.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
requireConfirm(args, `host ${key}.mp4 and show it to clients for "${args.exercise}"`)

const work = mkdtempSync(join(tmpdir(), 'clip-'))
try {
  const web = join(work, 'clip.mp4')
  execFileSync('ffmpeg', [
    '-y', '-loglevel', 'error', '-i', args.video,
    '-vf', "scale='min(1280,iw)':'min(720,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '24', '-profile:v', 'high', '-level', '4.0',
    '-an', '-movflags', '+faststart', '-pix_fmt', 'yuv420p', web,
  ])
  const poster = await sharp(args.poster).resize({ width: 1280 }).jpeg({ quality: 82 }).toBuffer()

  const put = async (name, body, contentType) => {
    const { error: e } = await sb.storage.from(BUCKET).upload(name, body, {
      contentType, upsert: false, cacheControl: '31536000',
    })
    if (e) throw new Error(`${name}: ${e.message}`)
    return sb.storage.from(BUCKET).getPublicUrl(name).data.publicUrl
  }
  const videoUrl = await put(`${key}.mp4`, readFileSync(web), 'video/mp4')
  const thumbnailUrl = await put(`${key}.jpg`, poster, 'image/jpeg')

  /* Last, so a failed upload can never leave a row pointing at nothing. */
  const { error: e } = await sb.from('exercise_videos').insert({
    exercise_name: args.exercise, video_url: videoUrl, thumbnail_url: thumbnailUrl, video_source: 'storage',
  })
  if (e) throw new Error(e.message)

  await logAction({
    action: 'add_licensed_clip',
    target: args.exercise,
    summary: `Added a licensed demonstration clip for ${args.exercise}.`,
    detail: { licence: args.licence, files: [`${key}.mp4`, `${key}.jpg`], undo: 'delete the exercise_videos row, then the two files' },
  })
  console.log(`\nLive: ${key} (${(statSync(web).size / 1048576).toFixed(2)} MB clip, ${(poster.length / 1024).toFixed(0)} KB still)\n${videoUrl}\n`)
} catch (e) {
  fail(e.message)
} finally {
  rmSync(work, { recursive: true, force: true })
}
