/**
 * Where a client can go, and which tab lights up when they are there.
 *
 * Four destinations. There is no More button, and no Train tab.
 *
 * PROGRESS WAS MOVED HERE ON 23 DECEMBER 2026, by the owner's decision, out of
 * the avatar menu. The argument against it is kept below because it is still a
 * real argument and whoever reads this next deserves it rather than a tidy
 * story. What settled it was measurement, not taste: /studio/progress had 14
 * views by 6 people and had last been opened eight days earlier. The avatar
 * menu was doing to Progress exactly what the More button had done to five
 * features before it, which is the one failure this file exists to prevent.
 *
 * A fourth slot costs width. At 375px four targets are ~93px each, still more
 * than twice the 44px minimum, so the cost is real but small. If a FIFTH is
 * ever proposed, that is the point to stop: five labels do not fit a phone and
 * the answer would be a More button by another name.
 *
 * There used to be nine: Today, Train, Food, Coach, plus Check-in, Progress,
 * Schedule, Community and Settings behind a More button. Three of those five
 * had never been opened by a single client in the product's history, which is
 * what a hidden menu does — a feature behind More has to be remembered rather
 * than noticed, and a new customer has nothing to remember yet.
 *
 * Then Train went too, which is the change this file is really about. Home and
 * Train had led with the same thing since the Home rebuild — today's session
 * and a Start button — so the bar was asking people to choose between two
 * doors into one room. The program now hangs off Today as "My Plan", at the
 * same URL, with the same six views and the same back behaviour. Nothing
 * moved; one door was closed.
 *
 * `owns` is why a tab can light up for a page that is not its own href.
 * Highlighting used to be `pathname === tab.href`, which worked only while
 * every destination was a tab. It would have left /studio/programs lighting
 * nothing at all, and it had always left Check-in and Schedule — both reached
 * from Coach — lighting nothing either, so you could tap through from Coach
 * and watch the bar go dark. A tab is lit when you are anywhere it owns.
 *
 * This lives in lib/ rather than in the layout so it can be checked: a route
 * that belongs to two tabs, or to none, is the kind of thing nobody notices
 * until a client is lost. See tools/verify-nav.ts.
 */

export interface NavTab {
  label: string
  href: string
  /** SVG path for the mobile bar's icon. */
  d: string
  /**
   * Every route under this tab, its own href included.
   *
   * Exact paths, not prefixes. `/studio` is a prefix of every other studio
   * route, so prefix matching would light Today everywhere.
   */
  owns: string[]
}

export const NAV_TABS: NavTab[] = [
  {
    label: 'Today',
    href: '/studio',
    d: 'm2.25 12 8.954-8.955a1.126 1.126 0 0 1 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75',
    owns: ['/studio', '/studio/programs'],
  },
  {
    label: 'Food',
    href: '/studio/nutrition',
    d: 'M6.75 3v8.25a2.25 2.25 0 0 0 4.5 0V3m-2.25 8.25V21M15.75 3c-1.243 1.5-1.5 3.75-1.5 5.25 0 1.243.757 2.25 1.5 2.25V21',
    owns: ['/studio/nutrition', '/studio/setup-nutrition'],
  },
  {
    label: 'Coach',
    href: '/studio/messages',
    d: 'M20.25 8.511c.884.284 1.5 1.128 1.5 2.097v4.286c0 1.136-.847 2.1-1.98 2.193-.34.027-.68.052-1.02.072v3.091l-3-3c-1.354 0-2.694-.055-4.02-.163a2.115 2.115 0 0 1-.825-.242m9.345-8.334a2.126 2.126 0 0 0-.476-.095 48.64 48.64 0 0 0-8.048 0c-1.131.094-1.976 1.057-1.976 2.192v4.286c0 .837.46 1.58 1.155 1.951m9.345-8.334V6.637c0-1.621-1.152-3.026-2.76-3.235A48.455 48.455 0 0 0 11.25 3c-2.115 0-4.198.137-6.24.402-1.608.209-2.76 1.614-2.76 3.235v6.226c0 1.621 1.152 3.026 2.76 3.235.577.075 1.157.14 1.74.194V21l4.155-4.155',
    owns: ['/studio/messages', '/studio/check-in', '/studio/schedule'],
  },
  {
    label: 'Progress',
    href: '/studio/progress',
    /* The same trending-up arrow as the improvement badge on the finish
       screen, on purpose: "3 lifts up on last time" and this tab are the same
       idea at two moments, and a client should not have to learn two symbols
       for one thing. */
    d: 'M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.28m5.94 2.28-2.28 5.941',
    owns: ['/studio/progress'],
  },
  {
    /* THE FIFTH TAB. Anthony set four as the ceiling on 23 December and
       chose to go to five on 27 December, after the community brief.

       It is LAST on purpose. Today, Food, Coach and Progress are where the
       work happens and clients have learned their positions; a new
       destination does not get to push them along. It is also the only tab
       whose absence costs a client nothing on a training day. */
    label: 'Community',
    href: '/studio/community',
    d: 'M18 18.72a9.094 9.094 0 0 0 3.741-.479 3 3 0 0 0-4.682-2.72m.94 3.198.001.031c0 .225-.012.447-.037.666A11.944 11.944 0 0 1 12 21c-2.17 0-4.207-.576-5.963-1.584A6.062 6.062 0 0 1 6 18.719m12 0a5.971 5.971 0 0 0-.941-3.197m0 0A5.995 5.995 0 0 0 12 12.75a5.995 5.995 0 0 0-5.058 2.772m0 0a3 3 0 0 0-4.681 2.72 8.986 8.986 0 0 0 3.74.477m.94-3.197a5.971 5.971 0 0 0-.94 3.197M15 6.75a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Zm-13.5 0a2.25 2.25 0 1 1-4.5 0 2.25 2.25 0 0 1 4.5 0Z',
    owns: ['/studio/community', '/studio/community/profile'],
  },
]

/**
 * Under your initials, top right. Things you check rather than places you go.
 *
 * Deliberately not owned by any tab: you can be here with the whole bar dark,
 * because you got here from the avatar and that is where you go back to.
 *
 * Progress used to be in this list and is now a tab. It had to leave rather
 * than appear in both: an avatar item that lights a tab breaks the one rule
 * that makes the bar readable — where you are is where the bar says you are.
 * The duplicate would also have offered two routes to one screen, which is the
 * Train-tab mistake this file already made once.
 *
 * My Plan is NOT here — burying the program behind an icon that everywhere
 * else on a phone means "account settings" is the one arrangement that tested
 * worse than changing nothing.
 */
export const PROFILE_LINKS = [
  /* Asked for by Anthony on 30 December 2026: the library could only be reached
     by searching inside a workout. It is a reference, not a daily destination,
     so it goes here rather than becoming a sixth tab. */
  { label: 'Exercise library', href: '/studio/exercises' },
  { label: 'Settings', href: '/studio/settings' },
]

/** Is this tab the one you are under right now? */
export function owns(tab: NavTab, pathname: string): boolean {
  return tab.owns.indexOf(pathname) !== -1
}

/** The tab to light for a path, or null when none should be. */
export function activeTab(pathname: string): NavTab | null {
  for (const tab of NAV_TABS) {
    if (owns(tab, pathname)) return tab
  }
  return null
}
