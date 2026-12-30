/**
 * Three tabs, and nowhere a client can get lost.
 *
 * Train came off the bar because Home and Train had led with the same thing
 * since the Home rebuild — today's session and a Start button. Two doors into
 * one room. The program is reached from Today now, at the same URL.
 *
 * The risk in that change is not the deletion, it is the highlighting.
 * `pathname === tab.href` worked only while every destination was a tab; with
 * Train gone it would leave /studio/programs lighting nothing, so a client who
 * opened their plan would watch the bar go dark and have no idea which tab
 * they were under. The same bug had always been there for Check-in and
 * Schedule, both reached from Coach, and nobody had reported it.
 *
 * Every route in app/studio is listed below by hand. That is the point: the
 * list is a second opinion, so a route that quietly stops being reachable
 * fails here rather than in front of a client.
 */
import { readFileSync } from 'node:fs'
import { NAV_TABS, PROFILE_LINKS, owns, activeTab } from '@/lib/nav'

let failed = 0
const ok = (cond: boolean, label: string, extra = '') => {
  if (!cond) failed++
  console.log(`${cond ? '  ok  ' : ' FAIL '} ${label}${extra ? '  — ' + extra : ''}`)
}

/** Every page under app/studio, written out rather than globbed. */
const EVERY_STUDIO_ROUTE = [
  '/studio',
  '/studio/community',
  '/studio/community/profile',
  '/studio/programs',
  '/studio/nutrition',
  '/studio/setup-nutrition',
  '/studio/messages',
  '/studio/check-in',
  '/studio/schedule',
  '/studio/progress',
  '/studio/settings',
  '/studio/exercises',
  '/studio/community',
  '/studio/onboarding',
  '/studio/food',
]

/** Reached from the avatar, or from inside a screen. No tab owns these. */
const DELIBERATELY_UNOWNED = [
  /* /studio/progress left this list on 23 Dec 2026 when it became a tab. */
  '/studio/settings', // avatar menu
  '/studio/exercises', // avatar menu
  '/studio/onboarding', // a nudge on Today, coached tiers only
  '/studio/food', // a redirect kept for old links
]

console.log('FIVE TABS\n')
ok(NAV_TABS.length === 5, 'there are five', String(NAV_TABS.length))
ok(
  NAV_TABS.map((t) => t.label).join(' · ') === 'Today · Food · Coach · Progress · Community',
  'Today, Food, Coach, Progress, Community, in that order',
  NAV_TABS.map((t) => t.label).join(' · ')
)
/* The bar's column count is a literal, because Tailwind cannot build a class
   from a variable. Two places, one number: this is the join. A mismatch is
   invisible in a diff and obvious on a phone. */
const layoutSrc = readFileSync('app/studio/layout.tsx', 'utf8')
ok(
  layoutSrc.indexOf(`grid grid-cols-${NAV_TABS.length}`) !== -1,
  `the mobile bar has ${NAV_TABS.length} columns, matching the tabs`,
  (layoutSrc.match(/grid grid-cols-\d/) ?? ['none'])[0]
)
/* FIVE IS WHERE THIS STOPS, and now for a measured reason rather than an
    assumed one.

    This file used to say "five labels do not fit a 375px phone". I measured
    it in a browser on 27 December, at 320, 360, 375 and 390, and that was
    wrong: uppercase text-caption in the display font is much narrower than
    it reads. At the tightest width a phone has to handle,

      320px  column 64.0px  "COMMUNITY" 57.4px  6.6px to spare, one line
      375px  column 75.0px  "COMMUNITY" 57.4px  17.6px to spare, one line

    and every tab is 64 x 59, clear of the 44px target. So five fits. SIX
    does not: six columns at 320px are 53.3px, narrower than the label that
    is already there.

    The 9-character ceiling is the measurement turned into a rule. A longer
    label has not been measured and must not be added on the assumption that
    it is fine -- which is the mistake this comment is replacing. */
ok(NAV_TABS.length <= 5, 'and no more than five — six would need a More button')
const longest = NAV_TABS.reduce((a, t) => (t.label.length > a.label.length ? t : a))
ok(
  longest.label.length <= 9,
  `the longest label fits the column — "${longest.label}" is ${longest.label.length} characters`,
  'measured at 9; anything longer needs measuring again, not assuming',
)
ok(!NAV_TABS.some((t) => t.label === 'Train'), 'Train is not one of them')
ok(!NAV_TABS.some((t) => t.label === 'More'), 'and there is still no More button')

console.log('\nEVERY TAB OWNS ITS OWN HREF\n')
// A tab that does not light up on its own page is the most embarrassing
// version of this bug and the easiest to introduce by editing one list.
for (const tab of NAV_TABS) {
  ok(owns(tab, tab.href), `${tab.label} lights up on ${tab.href}`)
}

console.log('\nNO ROUTE BELONGS TO TWO TABS\n')
const seen = new Map<string, string>()
let doubled = 0
for (const tab of NAV_TABS) {
  for (const route of tab.owns) {
    if (seen.has(route)) {
      doubled++
      console.log(`        ${route} is claimed by ${seen.get(route)} and ${tab.label}`)
    }
    seen.set(route, tab.label)
  }
}
ok(doubled === 0, 'each owned route has exactly one tab', `${doubled} doubled`)

console.log('\nTHE PROGRAM IS UNDER TODAY\n')
// The whole point of the phase. /studio/programs kept its URL; what changed
// is which tab a client is under while they are there.
const plan = activeTab('/studio/programs')
ok(plan != null, '/studio/programs lights a tab at all', plan ? plan.label : 'NOTHING')
ok(plan?.label === 'Today', 'and the tab it lights is Today', plan?.label ?? '—')

console.log('\nCHECK-IN AND SCHEDULE ARE UNDER COACH\n')
// These two were already reached from Coach and already lit nothing. Fixed in
// passing, because it is the same mistake.
ok(activeTab('/studio/check-in')?.label === 'Coach', 'the weekly check-in', String(activeTab('/studio/check-in')?.label))
ok(activeTab('/studio/schedule')?.label === 'Coach', 'sessions', String(activeTab('/studio/schedule')?.label))
ok(
  activeTab('/studio/setup-nutrition')?.label === 'Food',
  'and nutrition setup is under Food',
  String(activeTab('/studio/setup-nutrition')?.label)
)

console.log('\nTODAY DOES NOT SWALLOW EVERYTHING\n')
/* `/studio` is a prefix of every other studio route. Matching on prefixes
   would light Today on the nutrition page, the messages page and everywhere
   else — which is why owns() compares whole paths. */
for (const route of ['/studio/nutrition', '/studio/messages', '/studio/check-in']) {
  ok(activeTab(route)?.label !== 'Today', `${route} is not Today`, String(activeTab(route)?.label))
}

console.log('\nEVERY ROUTE IS EITHER OWNED OR DELIBERATELY NOT\n')
// The check that catches a route added later and wired to nothing.
for (const route of EVERY_STUDIO_ROUTE) {
  const tab = activeTab(route)
  const intended = DELIBERATELY_UNOWNED.indexOf(route) !== -1
  ok(
    intended ? tab === null : tab !== null,
    `${route.padEnd(26)} ${intended ? 'is reached another way' : `is under ${tab?.label}`}`,
    intended && tab !== null ? `but ${tab.label} claims it` : ''
  )
}

console.log('\nNOTHING OWNED POINTS AT A ROUTE THAT DOES NOT EXIST\n')
let ghosts = 0
for (const tab of NAV_TABS) {
  for (const route of tab.owns) {
    if (EVERY_STUDIO_ROUTE.indexOf(route) === -1) {
      ghosts++
      console.log(`        ${tab.label} owns ${route}, which is not a page`)
    }
  }
}
ok(ghosts === 0, 'every owned route is a real page', `${ghosts} ghosts`)

console.log('\nTHE AVATAR MENU HOLDS WHAT IT SHOULD, AND NOT MY PLAN\n')
ok(
  PROFILE_LINKS.map((l) => l.href).join() === '/studio/exercises,/studio/settings',
  'the exercise library and settings, nothing else',
  PROFILE_LINKS.map((l) => l.href).join()
)
ok(
  !PROFILE_LINKS.some((l) => l.href === '/studio/progress'),
  'Progress is NOT also in the avatar menu — one screen, one route',
  PROFILE_LINKS.map((l) => l.label).join(', ')
)
ok(
  !PROFILE_LINKS.some((l) => l.href === '/studio/programs'),
  'the program is NOT behind the avatar',
  PROFILE_LINKS.map((l) => l.label).join(', ')
)
for (const link of PROFILE_LINKS) {
  ok(activeTab(link.href) === null, `${link.label} lights no tab`, String(activeTab(link.href)?.label))
}

console.log('\nAND A PAGE OUTSIDE THE STUDIO LIGHTS NOTHING\n')
for (const route of ['/members', '/luffy', '/', '/studio/nutrition/']) {
  ok(activeTab(route) === null, `${route} is not a studio tab`, String(activeTab(route)?.label))
}

console.log(failed === 0 ? '\nAll nav checks passed.' : `\n${failed} CHECK${failed === 1 ? '' : 'S'} FAILED`)
process.exit(failed === 0 ? 0 : 1)
