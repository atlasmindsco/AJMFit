import type { Metadata } from 'next'
import { Inter, Barlow_Condensed } from 'next/font/google'
import AuthErrorCatcher from '@/components/auth/AuthErrorCatcher'
import ReducedMotion from '@/components/ui/ReducedMotion'
import './globals.css'

/* Body copy. Barlow until 24 Dec 2026 -- a narrow grotesque that reads
   well in a headline and costs legibility at 13-15px in a data-dense card,
   which is most of this app. Inter was drawn for exactly that size on
   exactly these screens. The condensed athletic face stays, for headings. */
const inter = Inter({
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
  variable: '--font-inter',
  display: 'swap',
})

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  style: ['normal', 'italic'],
  variable: '--font-barlow-condensed',
  display: 'swap',
})

export const metadata: Metadata = {
  metadataBase: new URL('https://ajmfit.com'),
  title: {
    default: 'AJM Fit, Personal Training That Counts',
    template: '%s | AJM Fit',
  },
  description:
    "You're already showing up. Let's make it count. Custom training programs, accountability coaching, and real results with AJM Fit.",
  keywords: ['personal training', 'online coaching', 'fitness', 'AJM Fit', 'home workouts', 'ISSA certified'],
  alternates: { canonical: '/' },
  // Installable to the home screen, which in a gym means no browser chrome,
  // no address bar eating the top of the screen, and the app where a client
  // reaches for it rather than three taps into a browser.
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    title: 'AJM Fit',
    statusBarStyle: 'black-translucent',
  },
  /* favicon.png is the 1024x1024 master, 498,474 bytes, and it was being
     served raw as BOTH the tab icon and the home-screen icon -- on every
     page load, to every visitor, to be drawn at 16 to 32 pixels.

     These two are the same artwork at the sizes they are actually used:
     37,700 bytes for the home-screen icon and 2,079 for the tab. The master
     is kept exactly as it was. Nothing about the logo changed; it is no
     longer sent at fifty times the size it is drawn at. */
  icons: {
    icon: '/icon-32.png',
    apple: '/icon-180.png',
  },
  openGraph: {
    title: 'AJM Fit, Personal Training That Counts',
    description: "You're already showing up. Let's make it count.",
    url: 'https://ajmfit.com',
    siteName: 'AJM Fit',
    type: 'website',
    // No images entry on purpose: app/opengraph-image.tsx generates the card.
    // Next's file convention already wins here, but twitter.images below did
    // NOT defer to it, so the two platforms disagreed. Both are now unset.
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AJM Fit, Personal Training That Counts',
    description: "You're already showing up. Let's make it count.",
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${inter.variable} ${barlowCondensed.variable}`}>
      <body className="bg-brand-white text-brand-navy font-body">
        <AuthErrorCatcher />
        <ReducedMotion>{children}</ReducedMotion>
      </body>
    </html>
  )
}
