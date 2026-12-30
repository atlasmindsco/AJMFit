/**
 * Which exercises have a video, for the exercise library page.
 *
 * Pure, so tools/verify-exercise-library.ts can run it. Search and muscle
 * filtering are the workout picker's own filterLibrary; the only thing added
 * here is whether a video exists.
 */
import { filterLibrary, type LibraryExercise } from '@/lib/builder-rules'

export type VideoMap = Record<string, { videoUrl?: string; thumbnailUrl?: string }>
export type VideoFilter = 'all' | 'video' | 'none'

/* hasOwnProperty, because the map is a plain object keyed by exercise name. A
   row with no link counts as no video: there would be nothing to play. */
export function videoFor(videos: VideoMap, name: string) {
  const row = Object.prototype.hasOwnProperty.call(videos, name) ? videos[name] : undefined
  return row?.videoUrl ? { videoUrl: row.videoUrl, thumbnailUrl: row.thumbnailUrl } : null
}

/** The rows to show, videos first, then A to Z. */
export function listLibrary<T extends LibraryExercise>(
  all: T[],
  videos: VideoMap,
  f: { search: string; group: string | null; video: VideoFilter },
): T[] {
  const found = filterLibrary(all, { search: f.search, group: f.group, equipment: 'any', type: 'any' }) as T[]
  return found
    .filter((e) => f.video === 'all' || (videoFor(videos, e.name) !== null) === (f.video === 'video'))
    .sort((a, b) => {
      const av = videoFor(videos, a.name) ? 0 : 1
      const bv = videoFor(videos, b.name) ? 0 : 1
      return av - bv || a.name.localeCompare(b.name)
    })
}

/** Counted over the library, so the two always add up to its size. */
export function videoCounts(all: LibraryExercise[], videos: VideoMap) {
  const video = all.filter((e) => videoFor(videos, e.name)).length
  return { all: all.length, video, none: all.length - video }
}
