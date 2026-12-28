/**
 * What the community is actually doing, and when it is doing nothing, WHY.
 *
 * Pure, no imports, so a verifier RUNS these rules instead of reading them.
 *
 * THE PROBLEM THIS EXISTS TO SOLVE. On 28 December every one of the eleven
 * community tables was empty: no profiles, no posts, no comments, no
 * reactions, no challenges, nobody on the leaderboard. A dashboard that
 * reports "0 posts" against that is worse than no dashboard, because it
 * invites the conclusion that members were asked and said no. They were
 * not asked. community_profiles had ZERO ROWS -- not zero visible, zero
 * rows -- which means nobody has a display name, and createPost refuses
 * without one. Every downstream zero had a single upstream cause.
 *
 * So the headline here is the CAUSE, not the count. "0 posts, because 0 of
 * 18 members have a display name and the app will not let them post
 * without one" is a sentence Anthony can act on. "0 posts" is not.
 *
 * TWO RULES THAT LOOK FINE IN A DIFF WHEN THEY ARE WRONG:
 *
 *   1. 0 OUT OF 0 IS NOT 0%. A rate with an empty denominator is not a
 *      measurement of anything and must never be rendered as one. Nobody
 *      "participated 0% of the time" when there was nothing to take part
 *      in. rateOf returns null, and null has to be printed differently.
 *
 *   2. A BLOCKED ZERO IS NOT A CHOSEN ZERO. The brief asks to distinguish
 *      verified evidence from product assumptions; this is that
 *      distinction in code. blockedBy names the precondition that was not
 *      met, so the dashboard can say "could not" rather than "did not".
 *
 * WHAT IS DELIBERATELY NOT MEASURED. "Do not optimize exclusively for time
 * spent in the app or notification engagement. The goal is to help members
 * build healthier lives, not addictive scrolling habits." There is no
 * session length here, no screen time, no scroll depth, no notification
 * open rate. The outcome measures are training consistency and challenge
 * completion -- things that happen in a gym.
 */

export interface Snapshot {
  /** Everybody who could take part. */
  members: number
  /** Rows in community_profiles. Zero means nobody has been through the screen. */
  profiles: number
  named: number
  visible: number
  leaderboardOptIn: number
  sharingAchievements: number
  restricted: number
  posts: number
  postsByCoach: number
  comments: number
  reactions: number
  challenges: number
  challengesPublished: number
  challengeJoins: number
  achievementsAnnounced: number
  openReports: number
  /** Real training, on the same bar as everywhere else. */
  trained7: number
  trained28: number
  trainedEver: number
  sessions7: number
  sessions28: number
}

/**
 * A rate, or null when there is nothing to take a rate OF.
 *
 * Null rather than 0 because the two mean opposite things and a dashboard
 * that prints them the same way is lying about one of them.
 */
export function rateOf(part: number, whole: number): number | null {
  if (!Number.isFinite(part) || !Number.isFinite(whole)) return null
  if (whole <= 0) return null
  if (part < 0) return null
  return Math.min(100, Math.round((part / whole) * 100))
}

export interface Blocker {
  /** Stable id, so a verifier can name one without matching prose. */
  id: string
  /** What is missing, in Anthony's words. */
  title: string
  /** What it stops from happening. */
  blocks: string
  /** The one thing that would clear it. */
  fix: string
}

/**
 * The preconditions that are not met, most upstream first.
 *
 * ORDER IS THE WHOLE VALUE. Clearing the first one is what makes the
 * second one even possible, so a list sorted any other way sends Anthony
 * to fix something that cannot yet matter. Everything below the first
 * blocker is downstream of it.
 */
export function blockersOf(s: Snapshot): Blocker[] {
  const out: Blocker[] = []

  /* Nothing at all can happen without a display name: createPost throws
     NEEDS_DISPLAY_NAME, and the leaderboard and the feed both read the
     profile row. This is the root of every other zero. */
  if (s.named <= 0) {
    out.push({
      id: 'no-profiles',
      title:
        s.profiles <= 0
          ? `None of your ${s.members} members has opened their community profile`
          : `None of your ${s.members} members has set a display name`,
      blocks: 'Nobody can post, comment, react, or appear anywhere in the community.',
      fix: 'Tell them the community exists and that setting a name takes one tap.',
    })
  }

  /* A member can have a name and still be hidden, in which case they read
     but cannot write. Only worth saying once somebody has a name. */
  if (s.named > 0 && s.visible <= 0) {
    out.push({
      id: 'nobody-visible',
      title: 'Everybody with a name has kept themselves hidden',
      blocks: 'They can read the community but cannot post or comment.',
      fix: 'Hidden is the safe default. Nothing to fix unless you want posts.',
    })
  }

  /* An empty feed is the strongest signal a community is not real. */
  if (s.posts <= 0 && s.visible > 0) {
    out.push({
      id: 'empty-feed',
      title: 'Nothing has been posted yet',
      blocks: 'A member who opens the community sees an empty room and leaves.',
      fix: 'Post first yourself. Nobody posts into silence.',
    })
  }

  if (s.visible > 0 && s.leaderboardOptIn <= 0) {
    out.push({
      id: 'board-empty',
      title: 'Nobody has joined the leaderboard',
      blocks: 'The leaderboard shows nothing, however much anybody trains.',
      fix: 'It is off by default on purpose. Mention that it exists.',
    })
  }

  if (s.challengesPublished <= 0) {
    out.push({
      id: 'no-challenges',
      title: s.challenges <= 0 ? 'No challenge has been created' : 'No challenge has been published',
      blocks: 'There is nothing for anybody to join.',
      fix:
        s.challenges <= 0
          ? 'Create one from this screen. It saves as a draft first.'
          : 'You have a draft. Publish it when you are ready.',
    })
  }

  if (s.challengesPublished > 0 && s.challengeJoins <= 0) {
    out.push({
      id: 'nobody-joined',
      title: 'A challenge is live and nobody has joined it',
      blocks: 'The challenge will finish with no participants.',
      fix: 'Members only see it on the community screen. Tell them it is there.',
    })
  }

  return out
}

/**
 * Is this zero a choice or a wall?
 *
 * Returns the blocker id responsible, or null when the zero is genuinely
 * "they could have and did not" -- which is a real finding, and a
 * different one.
 */
export function blockedBy(metric: 'posts' | 'comments' | 'reactions' | 'joins' | 'board', s: Snapshot): string | null {
  if (s.named <= 0) return 'no-profiles'
  if (metric === 'board') return s.leaderboardOptIn <= 0 ? 'board-empty' : null
  if (metric === 'joins') return s.challengesPublished <= 0 ? 'no-challenges' : null
  if (s.visible <= 0) return 'nobody-visible'
  /* Comments and reactions need something to be attached TO. */
  if ((metric === 'comments' || metric === 'reactions') && s.posts <= 0) return 'empty-feed'
  return null
}

/**
 * The outcome measures: things that happened in a gym.
 *
 * Training is reported whether or not the community is working, because it
 * is the only number here that was never zero and the one the product is
 * actually for.
 */
export function outcomesOf(s: Snapshot) {
  return {
    trainedThisWeek: s.trained7,
    trainedThisMonth: s.trained28,
    everTrained: s.trainedEver,
    /* Of the people who have EVER trained, how many did this week. Taken
       against everTrained rather than against every member, because a
       member who has never opened the app is a different problem with a
       different fix, and folding the two together hides both. */
    stillGoing: rateOf(s.trained7, s.trainedEver),
    neverTrained: Math.max(0, s.members - s.trainedEver),
    sessionsThisWeek: s.sessions7,
    sessionsThisMonth: s.sessions28,
  }
}

/** One line for the top of the screen. Says the cause when there is one. */
export function headlineOf(s: Snapshot): string {
  const first = blockersOf(s)[0]
  if (first) return first.title
  const active = rateOf(s.trained7, s.members)
  return active == null
    ? 'No members yet.'
    : `${s.trained7} of ${s.members} trained this week.`
}
