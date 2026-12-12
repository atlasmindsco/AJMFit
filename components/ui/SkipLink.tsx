/**
 * The first thing a keyboard reaches on every page.
 *
 * Without it, somebody navigating by Tab goes through the whole header --
 * logo, five nav links, the menu button -- before reaching a word of the
 * page, and does it again on every page they visit. Measured on 12 December
 * 2026: no anchor to a fragment existed anywhere on the site.
 *
 * Invisible until focused, so it costs the page nothing visually. It has to
 * be the FIRST focusable element in the document or it cannot do its job,
 * which is why it sits above Navbar in the layout rather than inside it.
 *
 * The target <main> carries tabIndex={-1} so that focus actually lands there
 * when the link is followed. Without it the browser scrolls and leaves focus
 * where it was, and the next Tab goes back to the header -- the link appears
 * to work and does nothing, which is worse than not having one.
 */
export default function SkipLink() {
  return (
    <a
      href="#main"
      className="
        sr-only
        focus:not-sr-only
        focus:fixed focus:top-3 focus:left-3 focus:z-[100]
        focus:px-5 focus:py-3
        focus:rounded-control
        focus:bg-brand-navy focus:text-brand-white
        focus:font-display focus:font-semibold focus:uppercase focus:tracking-[0.15em]
        focus:text-sm
      "
    >
      Skip to content
    </a>
  )
}
