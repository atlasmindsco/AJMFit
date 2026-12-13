/**
 * Google Drive links, turned into something a phone can actually play.
 *
 * A link copied out of Drive's Share button looks like:
 *
 *     https://drive.google.com/file/d/1A2b3C4d5E6f/view?usp=sharing
 *
 * That is a page, not a video. Dropping it into a player shows nothing. The
 * form that plays inside the app is:
 *
 *     https://drive.google.com/file/d/1A2b3C4d5E6f/preview
 *
 * Same file, different ending. Everything here exists to get from the first
 * to the second, and to be loud about the two ways it goes wrong.
 *
 * THE TWO WAYS IT GOES WRONG
 *
 * 1. The link is not a Drive file link at all -- a folder, a Doc, a YouTube
 *    URL pasted by mistake. There is no file id to extract.
 *
 * 2. The file is still private. This is the one that will actually happen.
 *    The link works perfectly for Anthony, because Anthony is signed in to
 *    the account that owns it. A client taps the demonstration and gets a
 *    Google sign-in box. Nothing in the app can tell the difference by
 *    looking at the link -- a private file and a shared one have identical
 *    URLs -- so it has to be checked by fetching it. loadExerciseVideos does
 *    that before writing anything.
 */

/** A Drive file id: Google uses 25-44 characters of base64url. */
const FILE_ID = /[A-Za-z0-9_-]{10,}/

/**
 * Pull the file id out of any of the shapes Drive hands people.
 *
 * Drive's own UI produces /file/d/<id>/view, older links and some exports
 * use ?id=<id>, and people sometimes paste the bare id. All three are
 * accepted because all three turn up when somebody is copying forty links
 * by hand.
 */
export function driveFileId(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null

  // https://drive.google.com/file/d/<id>/view
  const path = raw.match(/\/file\/d\/([A-Za-z0-9_-]+)/)
  if (path) return path[1]

  // https://drive.google.com/open?id=<id>  or  /uc?export=download&id=<id>
  const query = raw.match(/[?&]id=([A-Za-z0-9_-]+)/)
  if (query) return query[1]

  // A bare id, pasted on its own. Only when it looks like one and is not a
  // URL -- otherwise "https" and the like would qualify.
  if (!/[:/?.]/.test(raw) && FILE_ID.test(raw) && raw.length >= 20) return raw

  return null
}

/** The form that plays inside the app, or null if the link is not a Drive file. */
export function driveEmbedUrl(input: string): string | null {
  const id = driveFileId(input)
  return id ? `https://drive.google.com/file/d/${id}/preview` : null
}

/** Already an embed link? Used to keep re-running the loader idempotent. */
export function isDriveEmbedUrl(url: string): boolean {
  return /^https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]+\/preview$/.test(url)
}

export type DriveShareState = 'public' | 'private' | 'missing' | 'unknown'

/**
 * Is this file actually shared, or only visible to the person who made it?
 *
 * Decided by fetching it rather than by reading the URL, because a private
 * file and a shared one have the same URL. Google answers a request for a
 * file that is not shared by redirecting to a sign-in page, which is exactly
 * what the client would be shown.
 *
 * `unknown` is returned for anything that is neither a clear yes nor a clear
 * no -- a network wobble, a rate limit, an answer this does not recognise.
 * The caller decides what to do with that; it must never be reported to
 * Anthony as "fine".
 */
export async function driveShareState(
  embedUrl: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DriveShareState> {
  try {
    const res = await fetchImpl(embedUrl, { redirect: 'manual' })

    /* These are measured, not guessed. Asking Drive for the preview of:

       a shared file      -> 200
       a file not shared  -> 401      <- the case that matters
       a file that is gone-> 404
       a folder not shared-> 302 to accounts.google.com

       The first version of this handled 403 and redirects and had no case
       for 401, so the one answer this function exists to recognise fell
       through to "could not tell". It was written from what a private
       resource ought to return rather than from what Drive does return. */

    if (res.status === 200) return 'public'
    if (res.status === 401 || res.status === 403) return 'private'
    if (res.status === 404) return 'missing'

    if (res.status >= 300 && res.status < 400) {
      const to = res.headers.get('location') ?? ''
      if (/accounts\.google\.com|ServiceLogin|signin/i.test(to)) return 'private'
      return 'unknown'
    }

    return 'unknown'
  } catch {
    return 'unknown'
  }
}
