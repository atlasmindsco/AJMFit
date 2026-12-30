'use client'

/**
 * Every exercise, and whether it has a video yet.
 *
 * Anthony could only reach the library from inside a workout, by searching for
 * a swap, so there was no way to see which movements had a video. The same
 * component serves the client app and the coach area because he uses the app
 * on his client login, which cannot open the coach area.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { MUSCLE_GROUPS, type LibraryExercise } from '@/lib/builder-rules'
import { normaliseLibraryImages } from '@/lib/exercise-images'
import { listLibrary, videoCounts, videoFor, type VideoFilter, type VideoMap } from '@/lib/exercise-library'

type Entry = LibraryExercise & { id: string }

const PAGE = 60

export default function ExerciseLibrary() {
  const [library, setLibrary] = useState<Entry[]>([])
  const [videos, setVideos] = useState<VideoMap>({})
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const [search, setSearch] = useState('')
  const [group, setGroup] = useState<string | null>(null)
  const [video, setVideo] = useState<VideoFilter>('all')
  const [limit, setLimit] = useState(PAGE)
  const [open, setOpen] = useState<string | null>(null)
  const [steps, setSteps] = useState<Record<string, string[]> | null>(null)

  /* Both or neither. With the video list missing, every row would say "No
     video", which is the one thing this page must not get wrong. */
  const load = useCallback(async () => {
    setState('loading')
    try {
      const [lib, vids] = await Promise.all(
        ['/exercises/library-slim.json', '/api/exercises/videos?all=1'].map(async (url) => {
          const res = await fetch(url)
          if (!res.ok) throw new Error(`${url}: ${res.status}`)
          return res.json()
        }),
      )
      if (!vids.videos) throw new Error('no video list')
      setLibrary(normaliseLibraryImages(lib as Entry[]))
      setVideos(vids.videos as VideoMap)
      setState('ready')
    } catch (err) {
      console.error('[ExerciseLibrary]', err)
      setState('failed')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  /* 600 KB of step-by-step text, so only once something is opened. */
  useEffect(() => {
    if (!open || steps) return
    fetch('/exercises/instructions.json')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then(setSteps)
      .catch((err) => console.error('[ExerciseLibrary] steps', err))
  }, [open, steps])

  const counts = useMemo(() => videoCounts(library, videos), [library, videos])
  const results = useMemo(
    () => listLibrary(library, videos, { search, group, video }),
    [library, videos, search, group, video],
  )

  const change = (fn: () => void) => {
    fn()
    setLimit(PAGE)
    setOpen(null)
  }

  if (state === 'failed') {
    return (
      <div className="p-5 rounded-card bg-surface-raised border border-white/[0.10]">
        <p className="text-ink text-body font-body">The exercise library didn&rsquo;t load. Check your connection.</p>
        <button
          onClick={() => void load()}
          className="min-h-tap mt-3 px-4 rounded-control bg-brand-bluefill text-white text-label font-display font-bold"
        >
          Try again
        </button>
      </div>
    )
  }

  const tabs: Array<{ key: VideoFilter; label: string; n: number }> = [
    { key: 'all', label: 'All', n: counts.all },
    { key: 'video', label: 'Has video', n: counts.video },
    { key: 'none', label: 'No video', n: counts.none },
  ]

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="font-display font-extrabold text-title text-white tracking-tight">Exercise library</h1>

      <div className="grid grid-cols-3 gap-2 mt-4">
        {tabs.map((t) => (
          <button
            key={t.key}
            aria-pressed={video === t.key}
            onClick={() => change(() => setVideo(t.key))}
            className={`min-h-tap py-2 rounded-control font-display font-bold transition-colors ${
              video === t.key ? 'bg-brand-bluefill text-white' : 'bg-surface-raised text-ink-2 hover:text-ink'
            }`}
          >
            <span className="block text-heading tabular-nums">{state === 'ready' ? t.n : '–'}</span>
            <span className="block text-caption">{t.label}</span>
          </button>
        ))}
      </div>

      <input
        type="search"
        aria-label="Search exercises"
        value={search}
        onChange={(e) => change(() => setSearch(e.target.value))}
        placeholder="Search exercises"
        className="min-h-tap w-full mt-3 px-3 rounded-control bg-surface-overlay border border-white/[0.10] text-ink text-body font-body placeholder:text-ink-3 focus:outline-none focus:border-brand-blueink"
      />

      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mt-3">
        {MUSCLE_GROUPS.map((g) => (
          <button
            key={g.key}
            aria-pressed={group === g.key}
            onClick={() => change(() => setGroup(group === g.key ? null : g.key))}
            className={`min-h-tap rounded-control text-label font-display font-bold transition-colors ${
              group === g.key ? 'bg-brand-bluefill text-white' : 'bg-surface-raised text-ink-2 hover:text-ink'
            }`}
          >
            {g.label}
          </button>
        ))}
      </div>

      {state === 'loading' ? (
        <p className="text-ink-3 text-body font-body mt-6">Loading exercises…</p>
      ) : results.length === 0 ? (
        <p className="text-ink-2 text-body font-body mt-6">No exercises match. Try another search or filter.</p>
      ) : (
        <ul className="mt-4 space-y-2">
          {results.slice(0, limit).map((e) => {
            const clip = videoFor(videos, e.name)
            const still = clip?.thumbnailUrl ?? e.images[0]
            const isOpen = open === e.id
            return (
              <li key={e.id} className="rounded-card bg-surface-raised border border-white/[0.06] overflow-hidden">
                <button
                  onClick={() => setOpen(isOpen ? null : e.id)}
                  aria-expanded={isOpen}
                  className="w-full min-h-tap flex items-center gap-3 p-3 text-left"
                >
                  <span className="w-14 h-14 shrink-0 rounded-control overflow-hidden bg-surface-overlay">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    {still && <img src={still} alt="" loading="lazy" className="w-full h-full object-cover" />}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="block text-ink text-body font-body leading-snug">{e.name}</span>
                    <span className="block text-ink-3 text-caption font-body capitalize">{e.primaryMuscles.join(', ')}</span>
                  </span>
                  <span
                    className={`shrink-0 px-2 py-1 rounded-control text-badge font-display font-bold ${
                      clip ? 'bg-state-success/15 text-state-success' : 'bg-white/[0.06] text-ink-3'
                    }`}
                  >
                    {clip ? 'Video' : 'No video'}
                  </span>
                </button>

                {isOpen && (
                  <div className="px-3 pb-4">
                    {clip ? (
                      <Clip src={clip.videoUrl} poster={clip.thumbnailUrl} name={e.name} />
                    ) : (
                      <div className="grid grid-cols-2 gap-2">
                        {e.images.slice(0, 2).map((src, i) => (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img key={src} src={src} alt={`${e.name}, ${i ? 'end' : 'start'}`} className="w-full rounded-control" />
                        ))}
                      </div>
                    )}
                    <p className="text-ink-3 text-label font-body capitalize mt-3">Equipment: {e.equipment}</p>
                    {(steps?.[e.id] ?? []).length > 0 && (
                      <ol className="list-decimal pl-6 mt-2 space-y-2 text-ink-2 text-body font-body leading-relaxed">
                        {(steps?.[e.id] ?? []).map((s, i) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ol>
                    )}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}

      {state === 'ready' && results.length > limit && (
        <button
          onClick={() => setLimit((n) => n + PAGE)}
          className="min-h-tap w-full mt-3 rounded-control bg-surface-raised text-ink-2 text-label font-display font-bold hover:text-ink"
        >
          Show more ({results.length - limit} left)
        </button>
      )}
    </div>
  )
}

/** A file plays in place. Anything else, such as YouTube, needs its own frame. */
function Clip({ src, poster, name }: { src: string; poster?: string; name: string }) {
  const className = 'w-full aspect-video rounded-control border-0 bg-black object-contain'
  return /\.(mp4|webm)(\?|$)/i.test(src) ? (
    <video src={src} poster={poster} aria-label={`${name} demonstration`} className={className} controls controlsList="nodownload" autoPlay muted loop playsInline />
  ) : (
    <iframe src={src} title={`${name} demonstration`} className={className} allow="autoplay; encrypted-media" allowFullScreen />
  )
}
