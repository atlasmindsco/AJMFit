import { ImageResponse } from 'next/og'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The card every shared link shows: WhatsApp, Instagram DM, Facebook,
 * iMessage, LinkedIn, Twitter.
 *
 * It used to be /BandGnewsletter.png -- a 2.75 MB banner, 1536x1024, with the
 * word NEWSLETTER across the middle in letters taller than the logo. Sharing
 * the business advertised the mailing list, at a shape every platform crops.
 * 1200x630 is the 1.91:1 they crop to, so nothing is cut off.
 *
 * Generated rather than drawn, so it cannot drift from the brand tokens and
 * there is no second binary to keep in step with the first.
 *
 * FONTS ARE PASSED EXPLICITLY, and that is not a style preference. Left to
 * itself @vercel/og loads its own bundled Noto Sans, and on Windows it builds
 * the path for that file wrongly -- ".\file:\C:\Projects\AJM%20FIT\..." --
 * which throws ERR_INVALID_URL and returns a 500 instead of a card. Naming the
 * fonts means that code path is never taken, on any platform, and the card
 * gets the site's own typefaces rather than a generic one.
 *
 * tools/verify-share-card.ts fails the build if this stops being reachable,
 * stops being 1200x630, loses its fonts, or if a hand-written images: entry
 * starts overriding it again.
 */

export const alt = 'AJM Fit -- personal training that counts'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

const NAVY_DEEP = '#0F1D38'
const NAVY = '#1B2D50'
const ORANGE = '#F76B16'

// Read from disk, never over the network: a share card that depends on a
// fetch is a share card that is blank the day the fetch fails.
const asset = (...p: string[]) => readFileSync(join(process.cwd(), 'public', ...p))

export default async function Image() {
  const logo = `data:image/png;base64,${asset('AJMfit-logo.png').toString('base64')}`
  const condensed = asset('fonts', 'BarlowCondensed-Bold.ttf')
  const body = asset('fonts', 'Barlow-Regular.ttf')

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: NAVY_DEEP,
          backgroundImage: `linear-gradient(135deg, ${NAVY_DEEP} 0%, ${NAVY} 100%)`,
          padding: '56px 80px',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={logo} width={400} height={266} alt="" />

        <div
          style={{
            display: 'flex',
            width: 150,
            height: 6,
            backgroundColor: ORANGE,
            margin: '34px 0 26px 0',
          }}
        />

        <div
          style={{
            display: 'flex',
            fontFamily: 'Barlow Condensed',
            fontSize: 66,
            letterSpacing: '0.03em',
            color: '#FFFFFF',
            textAlign: 'center',
          }}
        >
          PERSONAL TRAINING THAT COUNTS
        </div>

        <div
          style={{
            display: 'flex',
            fontFamily: 'Barlow',
            fontSize: 30,
            color: '#C8D2E4',
            marginTop: 20,
            textAlign: 'center',
          }}
        >
          You&apos;re already showing up. Let&apos;s make it count.
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: 'Barlow Condensed', data: condensed, style: 'normal', weight: 700 },
        { name: 'Barlow', data: body, style: 'normal', weight: 400 },
      ],
    },
  )
}
