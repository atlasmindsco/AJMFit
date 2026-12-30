'use client'

import { useEffect } from 'react'

import { reportClientError } from '@/lib/report-client-error'

/**
 * The boundary above the boundary.
 *
 * app/error.tsx catches an error thrown inside a page. It does NOT catch an
 * error thrown by the root layout itself -- the layout is what renders the
 * boundary, so if the layout throws there is nothing left to catch it. Next.js
 * then falls back to its own stock page, which is a white screen with a line of
 * grey text and no way back.
 *
 * That is the worst failure in the app and nothing watched for it. It replaces
 * its own <html> and <body> because at this point the root layout's never
 * rendered, and it imports nothing from the design system on purpose: whatever
 * just threw may be exactly that import, and a fallback that throws gives the
 * client an infinite blank.
 *
 * Styles are inline for the same reason. Tailwind is applied in the layout
 * that failed, so a className here would render unstyled.
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    reportClientError({ where: 'root-layout', error, scope: 'render' })
  }, [error])

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: '#0B0D10',
          color: '#F5F7FA',
          fontFamily: 'system-ui, -apple-system, sans-serif',
          padding: '24px',
        }}
      >
        <div style={{ maxWidth: '32rem' }}>
          <h1 style={{ fontSize: '24px', fontWeight: 700, margin: '0 0 16px' }}>
            AJM Fit didn&rsquo;t load
          </h1>
          <p style={{ fontSize: '17px', lineHeight: 1.6, margin: '0 0 16px' }}>
            <strong>Nothing has been charged and your account is fine.</strong>{' '}
            This is a fault on our side. We have been told about it.
          </p>
          <p style={{ fontSize: '17px', lineHeight: 1.6, margin: '0 0 24px' }}>
            Trying again usually fixes it.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              minHeight: '48px',
              padding: '0 24px',
              fontSize: '17px',
              fontWeight: 600,
              color: '#FFFFFF',
              backgroundColor: '#0F5FE0',
              border: 'none',
              borderRadius: '12px',
              cursor: 'pointer',
            }}
          >
            Try again
          </button>
          <p style={{ fontSize: '17px', lineHeight: 1.6, margin: '24px 0 0' }}>
            Still stuck? Email{' '}
            <a href="mailto:anthony@ajmfit.com" style={{ color: '#4D9AFF' }}>
              anthony@ajmfit.com
            </a>
            .
          </p>
        </div>
      </body>
    </html>
  )
}
