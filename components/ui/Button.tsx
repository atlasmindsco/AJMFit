'use client'

import { motion } from 'framer-motion'
import Link from 'next/link'

type ButtonVariant = 'primary' | 'secondary' | 'secondaryOnDark' | 'blue'

interface ButtonProps {
  children: React.ReactNode
  variant?: ButtonVariant
  href?: string
  type?: 'button' | 'submit'
  onClick?: () => void
  className?: string
  fullWidth?: boolean
  disabled?: boolean
}

// Hover/active and glow colours are derived from the brand hex. They previously
// used Tailwind's stock orange-600/blue-700 and glows of rgba(240,139,30) and
// rgba(46,106,176) — neither of which matches the button they sat under, so the
// primary CTA shifted off-palette the moment anyone touched it.
const variantStyles: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-orangefill text-white hover:bg-brand-orangefillhover active:brightness-95 shadow-[0_4px_24px_rgba(194,65,12,0.3)] hover:shadow-[0_6px_32px_rgba(194,65,12,0.45)]',
  secondary:
    'bg-transparent text-brand-navy border-2 border-brand-navy/30 hover:border-brand-navy hover:bg-brand-navy/5 active:bg-brand-navy/10',
  /* The outline button for the NAVY sections. `secondary` is navy text and a
     navy border with no fill, which is right on white and on the off-white
     band — 12.61:1 — and on #1B2D50 it is navy on navy: measured at exactly
     1.00:1 on the homepage's final call to action on 10 Dec 2026, where the
     button was present, tappable and completely invisible.
     Nothing caught it because the PAIR navy-on-white is sound; it was the
     USE that was wrong, and a palette test cannot see a use. */
  secondaryOnDark:
    'bg-transparent text-white border-2 border-white/40 hover:border-white hover:bg-white/10 active:bg-white/15',
  blue: 'bg-brand-bluefill text-white hover:bg-brand-bluefillhover active:brightness-95 shadow-[0_4px_24px_rgba(26,123,255,0.3)] hover:shadow-[0_6px_32px_rgba(26,123,255,0.45)]',
}

export default function Button({
  children,
  variant = 'primary',
  href,
  type = 'button',
  onClick,
  className = '',
  fullWidth = false,
  disabled = false,
}: ButtonProps) {
  const base = `inline-flex items-center justify-center gap-2 px-8 py-4 font-display font-bold text-sm uppercase tracking-[0.15em] rounded-control transition-shadow duration-200 ${
    fullWidth ? 'w-full' : ''
  } ${disabled ? 'opacity-60 cursor-not-allowed' : ''} ${variantStyles[variant]} ${className}`

  if (href) {
    return (
      <motion.div
        whileHover={{ scale: 1.03 }}
        whileTap={{ scale: 0.97 }}
        transition={{ type: 'spring', stiffness: 400, damping: 17 }}
      >
        <Link href={href} className={base}>
          {children}
        </Link>
      </motion.div>
    )
  }

  return (
    <motion.button
      whileHover={{ scale: 1.03 }}
      whileTap={{ scale: 0.97 }}
      transition={{ type: 'spring', stiffness: 400, damping: 17 }}
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={base}
    >
      {children}
    </motion.button>
  )
}
