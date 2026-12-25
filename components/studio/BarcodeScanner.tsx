'use client'

import { useEffect, useRef, useState } from 'react'
import { confirmScan } from '@/lib/barcode'

interface Props {
  onDetect: (barcode: string) => void
  onClose: () => void
}

interface NativeBarcodeDetector {
  detect(source: HTMLVideoElement | ImageBitmap): Promise<Array<{ rawValue: string; format: string }>>
}

interface NativeBarcodeDetectorCtor {
  new (options: { formats: string[] }): NativeBarcodeDetector
  getSupportedFormats?: () => Promise<string[]>
}

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128']

export default function BarcodeScanner({ onDetect, onClose }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const stoppedRef = useRef(false)
  /* The last code read. A scan is accepted only when a second frame agrees
     with it -- see confirmScan in lib/barcode.ts for why. */
  const lastSeenRef = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<'starting' | 'scanning'>('starting')

  useEffect(() => {
    let zxingControls: { stop: () => void } | null = null

    async function start() {
      if (typeof window === 'undefined') return

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        })
        if (stoppedRef.current) {
          stream.getTracks().forEach((t) => t.stop())
          return
        }
        streamRef.current = stream
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          await videoRef.current.play().catch(() => {})
        }
        setStatus('scanning')

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const NativeDetector = (window as any).BarcodeDetector as NativeBarcodeDetectorCtor | undefined

        if (NativeDetector) {
          const detector = new NativeDetector({ formats: NATIVE_FORMATS })
          const scanLoop = async () => {
            if (stoppedRef.current || !videoRef.current) return
            try {
              const codes = await detector.detect(videoRef.current)
              if (codes.length > 0) {
                const value = codes[0].rawValue
                if (value) {
                  // A misread digit is still a number, so the lookup would
                  // answer for whatever product that number belongs to. Check
                  // the code against its own check digit, then wait for a
                  // second frame that reads the same thing.
                  const { accept, remember } = confirmScan(lastSeenRef.current, value)
                  lastSeenRef.current = remember
                  if (accept) {
                    stoppedRef.current = true
                    onDetect(value)
                    return
                  }
                }
              }
            } catch {
              // Ignore per-frame errors and keep scanning
            }
            requestAnimationFrame(scanLoop)
          }
          scanLoop()
        } else {
          // iOS Safari fallback via @zxing/browser
          const { BrowserMultiFormatReader } = await import('@zxing/browser')
          const reader = new BrowserMultiFormatReader()
          if (stoppedRef.current || !videoRef.current) return
          const controls = await reader.decodeFromStream(stream, videoRef.current, (result) => {
            if (result && !stoppedRef.current) {
              const text = result.getText()
              // Same two-readings rule as the native path above.
              const { accept, remember } = confirmScan(lastSeenRef.current, text)
              lastSeenRef.current = remember
              if (!accept) return
              stoppedRef.current = true
              controls.stop()
              onDetect(text)
            }
          })
          zxingControls = controls
        }
      } catch (err) {
        const message =
          err instanceof Error
            ? err.name === 'NotAllowedError'
              ? 'Camera permission denied. Enable camera access to scan.'
              : err.message
            : 'Could not start camera'
        setError(message)
      }
    }

    start()

    return () => {
      stoppedRef.current = true
      zxingControls?.stop()
      streamRef.current?.getTracks().forEach((t) => t.stop())
      streamRef.current = null
    }
  }, [onDetect])

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4">
      <div className="relative w-full max-w-md bg-[#0F1729] rounded-card overflow-hidden border border-white/10">
        <div className="px-5 py-3 flex items-center justify-between border-b border-white/10">
          <h3 className="font-display font-bold text-heading text-white tracking-tight">Scan Barcode</h3>
          <button
            onClick={onClose}
            className="min-h-tap inline-flex items-center justify-center text-ink-2 hover:text-white transition-colors duration-150"
            aria-label="Close scanner"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>

        <div className="relative aspect-[4/3] bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="absolute inset-0 w-full h-full object-cover"
          />
          {/* Reticle overlay */}
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
            <div className="relative w-3/4 h-1/3 max-w-xs">
              <div className="absolute -top-px -left-px w-6 h-6 border-t-2 border-l-2 border-brand-orange rounded-tl-lg" />
              <div className="absolute -top-px -right-px w-6 h-6 border-t-2 border-r-2 border-brand-orange rounded-tr-lg" />
              <div className="absolute -bottom-px -left-px w-6 h-6 border-b-2 border-l-2 border-brand-orange rounded-bl-lg" />
              <div className="absolute -bottom-px -right-px w-6 h-6 border-b-2 border-r-2 border-brand-orange rounded-br-lg" />
              {/* Scanning line */}
              {status === 'scanning' && (
                <div className="absolute left-0 right-0 top-1/2 h-px bg-brand-orange shadow-[0_0_8px_#FF7825] animate-pulse" />
              )}
            </div>
          </div>
        </div>

        <div className="px-5 py-3 text-center">
          {error ? (
            <p className="text-state-danger text-label font-body">{error}</p>
          ) : status === 'starting' ? (
            <p className="text-ink-2 text-label font-body">Starting camera...</p>
          ) : (
            <p className="text-ink-2 text-label font-body">Point the camera at a product barcode</p>
          )}
        </div>
      </div>
    </div>
  )
}
