'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import CheaChat from '@/components/chat/CheaChat'

/* KID STRIKER GETS THE WHOLE SCREEN.
 *
 * He was a 460px window floating over whatever was behind it. Anthony, 1
 * January 2027: "it pops up like a separate window and it kind of makes it
 * hard to navigate". So on a phone he now fills the screen like a text thread,
 * with Back at the top left and the tab bar still underneath. On a desktop he
 * is a panel down the right-hand side.
 *
 * WHY THIS IS NOT A PAGE AT ITS OWN ADDRESS. Leaving the training screen
 * unmounts it, and with it a set half typed and a rest timer running. Laid on
 * top instead, the screen underneath is exactly as it was when he closes.
 *
 * The phone's own back gesture still has to close him, so opening adds one
 * history entry at the same address and a pop takes it away.
 */

export function useStrikerScreen(pathname: string | null) {
  const [open, setOpen] = useState(false)
  const isOpen = useRef(false)

  const set = useCallback((v: boolean) => {
    isOpen.current = v
    setOpen(v)
  }, [])

  const openChat = useCallback(() => {
    if (isOpen.current) return
    set(true)
    /* Next's own state is carried across, so its router knows this entry and
       does not treat the move as a navigation. */
    window.history.pushState({ ...window.history.state, striker: true }, '')
  }, [set])

  /** Back, Escape, his button a second time: all one way out. */
  const closeChat = useCallback(() => {
    if (!isOpen.current) return
    if (window.history.state?.striker) window.history.back()
    else set(false)
  }, [set])

  /** Going somewhere else, where the new address replaces his entry. */
  const leaveChat = useCallback(() => set(false), [set])

  useEffect(() => {
    /* Capture, and stopped here. The address has not changed, and the training
       screen's own listener would otherwise take this for a step back through
       the program. */
    const onPop = (e: PopStateEvent) => {
      if (!isOpen.current) return
      e.stopImmediatePropagation()
      set(false)
    }
    window.addEventListener('popstate', onPop, true)
    return () => window.removeEventListener('popstate', onPop, true)
  }, [set])

  useEffect(() => {
    set(false)
  }, [pathname, set])

  return { open, openChat, closeChat, leaveChat }
}

export default function StrikerScreen({
  open,
  onClose,
  onNavigate,
}: {
  open: boolean
  onClose: () => void
  onNavigate: () => void
}) {
  const panel = useRef<HTMLDivElement>(null)
  /* Kept once opened, so going to check something and coming back does not
     throw the conversation away. */
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    if (open) setOpened(true)
  }, [open])

  useEffect(() => {
    if (!open || !opened) return
    const el = panel.current
    const before = document.activeElement as HTMLElement | null
    /* His first control is Back. */
    el?.querySelector<HTMLElement>('button')?.focus({ preventScroll: true })

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)

    /* On a phone he covers the page, so the page must not scroll behind him or
       be reachable by a screen reader. */
    const phone = window.matchMedia('(max-width: 763px)').matches
    const main = document.querySelector('main')
    if (phone) {
      document.documentElement.style.overflow = 'hidden'
      main?.setAttribute('inert', '')
    }

    /* The keyboard covers the bottom of a fixed element, which is where the
       typing box is. While it is up, fit what can actually be seen. */
    const vv = window.visualViewport
    const fit = () => {
      if (!el || !vv || !phone) return
      const keyboard = vv.scale === 1 && window.innerHeight - vv.height > 120
      el.style.top = keyboard ? `${vv.offsetTop}px` : ''
      el.style.bottom = keyboard ? 'auto' : ''
      el.style.height = keyboard ? `${vv.height}px` : ''
    }
    vv?.addEventListener('resize', fit)
    vv?.addEventListener('scroll', fit)

    return () => {
      window.removeEventListener('keydown', onKey)
      vv?.removeEventListener('resize', fit)
      vv?.removeEventListener('scroll', fit)
      if (el) el.style.top = el.style.bottom = el.style.height = ''
      document.documentElement.style.overflow = ''
      main?.removeAttribute('inert')
      before?.focus?.({ preventScroll: true })
    }
  }, [open, opened, onClose])

  if (!opened) return null

  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Kid Striker"
      className={`${open ? '' : 'hidden'} fixed inset-x-0 top-0 bottom-[calc(63px+env(safe-area-inset-bottom))] md:left-auto md:bottom-0 md:w-[420px] z-[85] bg-surface-base pt-[env(safe-area-inset-top)] md:border-l md:border-white/[0.10]`}
    >
      <CheaChat portal="client" onClose={onClose} onNavigate={onNavigate} />
    </div>
  )
}
