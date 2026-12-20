/**
 * Blog data layer, pulls published issues from Kit (formerly ConvertKit).
 *
 * Source of truth is Kit broadcasts. An issue shows on the blog when it's
 * marked `public` in Kit (the "publish to web" flag), independent of whether
 * it was emailed, so a never-sent public draft is a web-only post, and an
 * emailed + public broadcast is a newsletter that also lands here.
 *
 * Server-only: uses KIT_API_KEY (no NEXT_PUBLIC_ prefix). Never import into a
 * client component.
 */

const KIT_BASE = 'https://api.kit.com/v4'
const REVALIDATE_SECONDS = 600 // refresh published issues every 10 min

export const SITE_URL = 'https://ajmfit.com'

/* The newsletter cadence lives in lib/newsletter-cadence.ts, NOT here: this
   module is server-only (it holds KIT_API_KEY) and the signup form that
   states the cadence is a client component. See that file for why it is
   null. */
export { NEWSLETTER_CADENCE, cadenceWord, cadenceSuffix, cadenceLead } from '@/lib/newsletter-cadence'

export interface BlogIssue {
  id: number
  slug: string
  title: string
  excerpt: string
  date: string // ISO timestamp, best available
  thumbnailUrl: string | null
}

/** URL-safe slug from a title, e.g. "AJM Fit Is Live" -> "ajm-fit-is-live". */
export function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'post'
}

export interface BlogPost extends BlogIssue {
  bodyHtml: string
}

type KitBroadcast = {
  id: number
  subject: string
  preview_text: string | null
  description: string | null
  content: string | null
  public: boolean
  published_at: string | null
  send_at: string | null
  created_at: string
  thumbnail_url: string | null
}

function kitHeaders(): HeadersInit {
  return { 'X-Kit-Api-Key': process.env.KIT_API_KEY || '', 'Content-Type': 'application/json' }
}

/**
 * Kit could not be reached or refused us. Distinct from "there are no posts",
 * which is a legitimate empty archive and must never be rendered as an error,
 * nor an error rendered as an empty archive.
 */
export class KitUnavailableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'KitUnavailableError'
  }
}

/**
 * True while `next build` is prerendering, false when serving a request.
 *
 * The distinction matters because the same failure needs opposite handling.
 * At runtime, throwing is correct: ISR keeps serving the last good page. At
 * build time, throwing kills the deploy, and the right answer is to render a
 * holding state that ISR replaces within the revalidate window.
 */
export function isBuildPhase(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build'
}

/**
 * Kit fetch with a retry on transient failures.
 *
 * A single Kit 502 during `next build` took the whole production deploy down
 * on 24 Sep 2026: the list call and an individual broadcast call both blipped,
 * the prerender of /blog/ajm-fit-is-live threw, and the build exited 1. The
 * same commit deployed cleanly minutes later, untouched.
 *
 * Only 5xx and network errors are retried. A 4xx is a real answer -- expired
 * key, lapsed plan, deleted broadcast -- and retrying it just delays the
 * error that the caller needs to see.
 */
async function kitFetch(url: string, attempts = 3): Promise<Response> {
  let lastError: unknown
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        headers: kitHeaders(),
        next: { revalidate: REVALIDATE_SECONDS },
      })
      if (res.status < 500) return res
      lastError = new Error(`HTTP ${res.status}`)
      if (i === attempts - 1) return res
    } catch (e) {
      lastError = e
      if (i === attempts - 1) throw e
    }
    // 300ms, then 900ms. Long enough to clear a blip, short enough that a
    // real outage still fails the request quickly.
    await new Promise((r) => setTimeout(r, 300 * 3 ** i))
    console.warn(`[blog] Kit retry ${i + 1}/${attempts - 1} for ${url}:`, lastError)
  }
  // Unreachable: the loop either returns or throws on its last iteration.
  throw lastError
}

/** Best available publish date for ordering/display. */
function issueDate(b: KitBroadcast): string {
  return b.published_at || b.send_at || b.created_at
}

/** Strip a leading bracket tag like "[TEST] " editors sometimes prefix. */
function cleanTitle(subject: string): string {
  return subject.replace(/^\s*\[[^\]]*\]\s*/, '').trim() || subject
}

/** Plain-text excerpt fallback when Kit has no preview text. */
function deriveExcerpt(b: KitBroadcast): string {
  if (b.preview_text) return b.preview_text
  if (b.description) return b.description
  const text = (b.content || '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > 160 ? text.slice(0, 157).trimEnd() + '…' : text
}

function toIssue(b: KitBroadcast): BlogIssue {
  const title = cleanTitle(b.subject)
  return {
    id: b.id,
    slug: slugify(title),
    title,
    excerpt: deriveExcerpt(b),
    date: issueDate(b),
    thumbnailUrl: b.thumbnail_url,
  }
}

/**
 * Makes slugs unique and STABLE across new posts: assignment runs oldest-first,
 * so the oldest post with a given title keeps the bare slug forever and any
 * newer duplicate gets a `-<id>` suffix (id is immutable). Without this, two
 * issues titled the same would shadow each other (.find returns one).
 */
function assignUniqueSlugs(issues: BlogIssue[]): BlogIssue[] {
  const seen = new Set<string>()
  const oldestFirst = [...issues].sort((a, b) => +new Date(a.date) - +new Date(b.date))
  for (const issue of oldestFirst) {
    if (seen.has(issue.slug)) issue.slug = `${issue.slug}-${issue.id}`
    seen.add(issue.slug)
  }
  return issues
}

/**
 * Extracts the renderable body from Kit content. Email issues arrive as full
 * HTML documents; we take the <body> inner HTML. Scripts are stripped.
 */
function extractBody(html: string): string {
  let out = html
  const bodyMatch = out.match(/<body[^>]*>([\s\S]*?)<\/body>/i)
  if (bodyMatch) out = bodyMatch[1]
  return out
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
    .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
    .trim()
}

/**
 * All issues currently published to the web, newest first.
 * THROWS on a Kit API failure (auth/billing/5xx) instead of returning [], * with ISR, a thrown regeneration keeps serving the last good cached page,
 * whereas returning [] would "successfully" replace the live archive with the
 * empty state (this actually happened when the Kit plan lapsed).
 */
export async function fetchIssues(): Promise<BlogIssue[]> {
  const key = process.env.KIT_API_KEY
  if (!key) return []
  const res = await kitFetch(`${KIT_BASE}/broadcasts?per_page=100`)
  if (!res.ok) {
    const detail = await res.text().catch(() => '')
    console.error('[blog] Kit list failed:', res.status, detail)
    throw new KitUnavailableError(`Kit broadcasts list failed (HTTP ${res.status})`)
  }
  const data = (await res.json()) as { broadcasts?: KitBroadcast[] }
  const issues = (data.broadcasts ?? [])
    .filter((b) => b.public === true)
    .sort((a, b) => +new Date(issueDate(b)) - +new Date(issueDate(a)))
    .map(toIssue)
  return assignUniqueSlugs(issues)
}

/**
 * A single public issue with its rendered body. Returns null only for a
 * genuine not-found/not-public; THROWS on Kit API failures (see fetchIssues).
 */
export async function fetchPost(id: number): Promise<BlogPost | null> {
  const key = process.env.KIT_API_KEY
  if (!key || !Number.isFinite(id)) return null
  const res = await kitFetch(`${KIT_BASE}/broadcasts/${id}`)
  if (res.status === 404) return null
  if (!res.ok) throw new KitUnavailableError(`Kit broadcast fetch failed (HTTP ${res.status})`)
  const data = (await res.json()) as { broadcast?: KitBroadcast }
  const b = data.broadcast
  if (!b || b.public !== true) return null // never expose non-public via direct URL
  return { ...toIssue(b), bodyHtml: extractBody(b.content || '') }
}

/**
 * Resolves a /blog/[param] segment to a post. Accepts a slug (preferred) or a
 * raw numeric Kit id (back-compat for any already-shared numeric links).
 * The returned slug always matches the archive's (collision-suffixed) slug so
 * canonical URLs stay consistent.
 */
export async function fetchPostByParam(param: string): Promise<BlogPost | null> {
  const issues = await fetchIssues()
  const issue = /^\d+$/.test(param)
    ? issues.find((i) => i.id === Number(param))
    : issues.find((i) => i.slug === param)
  if (!issue) return null
  const post = await fetchPost(issue.id)
  return post ? { ...post, slug: issue.slug } : null
}

/** Formats an ISO date as "June 21, 2026". */
export function formatIssueDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })
}
