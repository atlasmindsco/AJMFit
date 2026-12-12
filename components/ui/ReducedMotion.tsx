'use client'

import { MotionConfig } from 'framer-motion'

/* THE SITE SAID IT RESPECTED REDUCED MOTION. IT DID NOT.
 *
 * app/globals.css carries a `@media (prefers-reduced-motion: reduce)` block
 * that zeroes animation-duration and transition-duration on everything, and
 * a comment that read: "Framer Motion's own transforms are already handled:
 * it reads this same media query and the components here opt into that."
 *
 * Both halves of that sentence were wrong. Framer Motion does not read the
 * query on its own — node_modules/framer-motion (11.18.2) sets
 * `reducedMotion: "never"` as the context default — and nothing in this
 * repository opted in: no MotionConfig, no useReducedMotion, anywhere.
 *
 * Framer Motion animates by writing inline transforms from JavaScript, so a
 * CSS rule about transition-duration never touches it. Across the site that
 * left 15 files, 20 whileInView entrances and 48 animate props sliding and
 * fading for the exact person who had told their operating system to stop
 * it. The CSS block made it look handled, which is why it survived.
 *
 * "user" means: follow the operating system. Transform and layout
 * animations are dropped for anyone who asked; opacity still crossfades,
 * which is the recommended behaviour — a fade carries no motion vector and
 * does not provoke the vestibular response the setting exists to avoid.
 * For everybody else nothing changes at all.
 *
 * Mounted at the ROOT layout, not the marketing layout, so the studio and
 * the trainer portal are covered by the same decision.
 */
export default function ReducedMotion({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>
}
