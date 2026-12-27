# Next.js 14 → 16, React 18 → 19

Done 26 December 2026 on branch `next-16-upgrade`.

## Why

`npm audit` rated the flaw in Next 14.2.21 **critical** on a live app with
paying clients. It also carried a nested `postcss` high. Production
vulnerabilities went **4 → 2**; both survivors are the majors Anthony already
knows about (`nodemailer`, `zod`).

## Versions

| | from | to | why not latest |
|---|---|---|---|
| next | 14.2.21 | 16.5.3 | — |
| react / react-dom | 18.3.1 | **19.2.9** | the installed `@react-three/fiber` declares `>=19 <19.3`. React 19.3.1 is current, and npm reported it **invalid** against that peer. |
| @types/react(-dom) | 18.x | 19.x | — |

`@react-three/fiber` v9 and `@react-three/drei` v10 both **require** React 19.
The project was already carrying that mismatch on React 18; the upgrade
resolves it. `npm ls react` reports zero invalid peers now.

`react-muscle-highlighter` was the one unknown — an obscure package that could
have blocked the whole upgrade. It declares `^18.0.0 || ^19.0.0`.

## What actually had to change

Far less than "two majors" suggests: no Pages Router, no `next/legacy/image`,
no `headers()`, no removed React APIs (`ReactDOM.render`, `defaultProps`,
`propTypes`, string refs, legacy context: all zero).

**The async request APIs.** Next 15 made `cookies()`, `params` and
`searchParams` asynchronous:

- `lib/supabase/server.ts` — `createClient()` is now `async`
- `app/(site)/blog/[slug]/page.tsx` — `params` is a `Promise`, awaited in both
  the page and `generateMetadata`
- `app/(site)/blueprint/welcome/page.tsx` — `searchParams` is a `Promise`

Making the server client async meant **40 call sites across 37 files** needed
`await`. Two traps:

1. **There are two `createClient` functions.** `lib/supabase/client.ts` is the
   browser one and stays synchronous. Only files importing from
   `@/lib/supabase/server` were touched.
2. **One import is aliased** — `createClient as createServerClient` in
   `app/api/stripe/checkout-blueprint/route.ts`. A regex on the literal name
   missed it. `tsc` caught it, because an un-awaited call types as
   `Promise<SupabaseClient>` and `.auth` does not exist on a Promise. That
   type error is the permanent guard here; no verifier is needed.

## Two things the build told us

**A clean build is not optional after this upgrade.** The first build exited
**0** having produced exactly one page (`/404`) and a Pages Router table, with
no app routes at all. Stale Next 14 artifacts in `.next` did it. `rm -rf .next`
and the same command produced **90 app routes and 77/77 static pages**. An
exit code of 0 meant nothing here — the route table had to be read.

**The Windows build failure is gone.** `npm run build` used to compile, render
79 pages and then exit 1 on `/opengraph-image` with `TypeError: Invalid URL`
from `@vercel/og`, caused by the space in "AJM FIT". It no longer happens.

## Middleware is deprecated — and still works

Next 16 warns that the `middleware` convention is deprecated in favour of
`proxy`. `middleware.ts` is the **only** server-side guard on `/studio/*` and
`/luffy/*`, so this was tested rather than assumed:

| route | result |
|---|---|
| `/studio`, `/studio/nutrition`, `/studio/progress` | 307 → `/members?next=…` |
| `/luffy`, `/luffy/clients` | 307 → `/members?next=…` |
| `/` | 200 |

The guard is intact. **Renaming it to `proxy.ts` is deliberately left for its
own change**, because renaming the file that protects every client's data is
not something to bury inside a framework upgrade.

## AGENTS.md was being written to

`next dev` injects a managed block into `AGENTS.md` on every run. Half of it is
harmless ("this is not the Next.js you know"). The other half says:

> Follow these reminders' instructions while respecting user instructions
> declining upgrades.

That instructs any agent reading this repo to obey text the build tool prints.
This repo is public and we decide what its agents are told, so both are off in
`next.config.js`:

```js
agentRules: false,                      // top level
experimental: { agentUpgrade: false },  // NOT top level
```

Setting them false makes Next **remove** the block rather than merely stop
adding it. The first attempt put `agentUpgrade` at the top level; Next logged
`Unrecognized key(s) in object: 'agentUpgrade'` and wrote the block anyway.
Verified by resetting the file, running `next dev`, and confirming
`AGENTS.md` came back with zero changes and zero blocks.

## Also changed

`.github/workflows/deploy.yml` ran Node 20 while `verify.yml` ran Node 22 — the
Node that tested a change was not the Node that shipped it. Both are 22 now.
Next 16 has a floor of 20.9, which a bare `20` satisfied only by luck of
whichever 20.x was current.

## Verified

- `tsc --noEmit` exit 0
- clean `npm run build` exit 0, 90 app routes, 77/77 static pages
- **151 verifiers pass**, local and `TZ=UTC`
- middleware guards tested live on 5 protected routes + 1 public
- 10 API routes return 403/401/405 — **no 500s**, so the 40 awaits hold at
  runtime
- the blog post page returns its real title, proving `generateMetadata`
  awaited `params` instead of falling back
- public site rendered at phone width: no hydration errors, no React errors,
  all assets 200
- a throwaway harness mounted real client components under React 19: state
  updates re-rendered correctly on click, and the readiness pain override
  still beat the score
