'use client'

import { useState, useRef, useEffect } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { CLIENT_ROUTES } from '@/lib/app-map'

type Message = {
  role: 'user' | 'assistant'
  content: string
  timestamp: Date
}

type CheaChatProps = {
  portal: 'client' | 'admin'
  /** Leave him and go back to the screen underneath. */
  onClose?: () => void
  /** Called as one of his buttons takes them somewhere else. */
  onNavigate?: () => void
}

/* Three things people ask a coach, and all three he can answer from the
   client's own records. An empty thread with a box under it asks the client to
   think of a question first. */
const STARTERS = ['What weight should I use next?', 'How is my food going today?', 'How hard should I push my sets?']

function formatTime(date: Date) {
  return date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/**
 * Pulls [[go:/route|Label]] navigation tags out of an assistant message,
 * returning the display text (tags + any still-streaming partial tag removed)
 * and the validated, de-duplicated list of navigation links.
 */
function parseAssistant(content: string): { text: string; links: Array<{ route: string; label: string }> } {
  const tagRe = /\[\[go:([^|\]]+)\|([^\]]+)\]\]/g
  const links: Array<{ route: string; label: string }> = []
  const seen = new Set<string>()
  let m: RegExpExecArray | null
  while ((m = tagRe.exec(content)) !== null) {
    const route = m[1].trim()
    const label = m[2].trim()
    if (CLIENT_ROUTES.has(route) && !seen.has(route)) {
      seen.add(route)
      links.push({ route, label })
    }
  }
  const text = content
    .replace(tagRe, '')
    .replace(/\[\[go:[^\]]*$/, '') // drop a trailing partial tag mid-stream
    .trim()
  return { text, links }
}

export default function CheaChat({ portal, onClose, onNavigate }: CheaChatProps) {
  const router = useRouter()
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: portal === 'admin'
        ? "What's up Coach! Need help with ISSA references, program design, or a client question?"
        : "Hey! I'm Kid Striker, your AI fitness assistant. Ask me anything about training, nutrition, or exercises!",
      timestamp: new Date(),
    },
  ])
  const [input, setInput] = useState('')
  const [isStreaming, setIsStreaming] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [messages])

  const sendMessage = async (text: string = input) => {
    if (!text.trim() || isStreaming) return

    const userMessage: Message = {
      role: 'user',
      content: text.trim(),
      timestamp: new Date(),
    }

    setMessages(prev => [...prev, userMessage])
    setInput('')
    setIsStreaming(true)

    setMessages(prev => [...prev, { role: 'assistant', content: '', timestamp: new Date() }])

    try {
      const apiMessages = [...messages, userMessage].map(m => ({
        role: m.role,
        content: m.content,
      }))

      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          portal: portal === 'admin' ? 'admin' : 'client',
        }),
      })

      if (!response.ok) throw new Error('Failed to get response')

      const reader = response.body?.getReader()
      const decoder = new TextDecoder()
      let fullContent = ''

      if (reader) {
        while (true) {
          const { done, value } = await reader.read()
          if (done) break

          const text = decoder.decode(value)
          for (const line of text.split('\n')) {
            if (line.startsWith('data: ')) {
              const data = line.slice(6)
              if (data === '[DONE]') continue
              try {
                const parsed = JSON.parse(data)
                if (parsed.content) {
                  fullContent += parsed.content
                  setMessages(prev => {
                    const updated = [...prev]
                    updated[updated.length - 1] = { ...updated[updated.length - 1], content: fullContent }
                    return updated
                  })
                }
              } catch { /* skip */ }
            }
          }
        }
      }
    } catch {
      setMessages(prev => {
        const updated = [...prev]
        updated[updated.length - 1] = { ...updated[updated.length - 1], content: "Sorry, I'm having trouble right now. Try again or message Coach Anthony directly." }
        return updated
      })
    }

    setIsStreaming(false)
    /* Not on a phone: it brings the keyboard back up over the answer that has
       just arrived. */
    if (window.matchMedia('(pointer: fine)').matches) inputRef.current?.focus()
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  return (
    <div className={`flex flex-col h-full overflow-hidden bg-surface-raised ${onClose ? '' : 'rounded-card border border-white/[0.10]'}`}>
      {/* Header */}
      <div className="px-4 py-3 border-b flex items-center gap-3 shrink-0 border-white/[0.06]">
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="min-h-tap -ml-2 pl-1 pr-2 shrink-0 flex items-center gap-1 rounded-control text-brand-blueink text-body font-body font-semibold hover:bg-white/[0.06] transition-colors duration-200"
          >
            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.2} aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
            </svg>
            Back
          </button>
        )}
        <div className="relative w-11 shrink-0 flex items-end justify-center">
          <Image
            src="/kid-striker.webp"
            alt=""
            width={224}
            height={262}
            className="w-11 h-auto select-none"
          />
        </div>
        <div className="flex-1">
          <h2 className="font-display font-bold text-heading text-white">
            Kid Striker
          </h2>
          <div className="flex items-center gap-1.5">
            <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span className="text-caption font-body text-ink-4">Online now</span>
          </div>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 py-3 space-y-3 bg-surface-base">
        <AnimatePresence initial={false}>
          {messages.map((msg, i) => {
            const isUser = msg.role === 'user'
            const showAvatar = !isUser && (i === 0 || messages[i - 1]?.role === 'user')
            const parsed = isUser ? null : parseAssistant(msg.content)
            const displayText = isUser ? msg.content : parsed!.text
            const links = isUser ? [] : parsed!.links

            return (
              <motion.div
                key={i}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.15 }}
                className={`flex items-end gap-2 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {/* Avatar */}
                {!isUser && (
                  <div className={`relative w-7 shrink-0 flex items-end ${showAvatar ? 'visible' : 'invisible'}`}>
                    <Image
                      src="/kid-striker-head.webp"
                      alt=""
                      width={190}
                      height={184}
                      className="w-7 h-auto select-none"
                    />
                  </div>
                )}

                {/* Bubble */}
                <div className="max-w-[75%]">
                  <div className={`px-3.5 py-2.5 text-body font-body leading-relaxed whitespace-pre-wrap ${
                    isUser
                      ? 'bg-brand-bluefill text-white rounded-card rounded-br-md'
                      : 'bg-white/[0.08] text-ink rounded-card rounded-bl-md'
                  }`}>
                    {displayText || (
                      <span className="flex items-center gap-1 py-0.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-40 animate-bounce" style={{ animationDelay: '0ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-40 animate-bounce" style={{ animationDelay: '150ms' }} />
                        <span className="w-1.5 h-1.5 rounded-full bg-current opacity-40 animate-bounce" style={{ animationDelay: '300ms' }} />
                      </span>
                    )}
                  </div>

                  {/* Navigation buttons (assistant only) */}
                  {links.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {links.map((l) => (
                        <button
                          key={l.route}
                          onClick={() => {
                            /* In his place, so Back returns to the screen
                               they asked from. */
                            if (onNavigate) router.replace(l.route)
                            else router.push(l.route)
                            onNavigate?.()
                          }}
                          className="group min-h-tap inline-flex items-center gap-1 pl-3 pr-2.5 py-1.5 rounded-full bg-brand-bluefill text-white text-caption font-body font-semibold hover:bg-brand-bluefillhover active:scale-95 transition-all duration-200"
                        >
                          {l.label}
                          <svg className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                            <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
                          </svg>
                        </button>
                      ))}
                    </div>
                  )}

                  <p className={`text-badge font-body mt-0.5 px-1 ${
                    isUser ? 'text-right' : ''
                  } text-ink-4`}>
                    {formatTime(msg.timestamp)}
                  </p>
                </div>
              </motion.div>
            )
          })}
        </AnimatePresence>
        {portal === 'client' && messages.length === 1 && (
          <div className="flex flex-col items-start gap-2 pl-9">
            {STARTERS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendMessage(q)}
                className="min-h-tap px-4 rounded-full bg-white/[0.06] border border-white/[0.12] text-left text-brand-blueink text-body font-body hover:bg-white/[0.10] active:scale-[0.98] transition-transform duration-150"
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="px-3 py-2.5 border-t shrink-0 border-white/[0.06]">
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Message Kid Striker..."
            disabled={isStreaming}
            className="flex-1 min-w-0 min-h-tap rounded-full px-4 py-2 text-body font-body focus:outline-none focus:border focus:border-brand-blueink transition-colors duration-200 bg-white/[0.06] text-ink-2 placeholder:text-ink-4 focus:bg-white/[0.08]"
          />
          <button
            onClick={() => void sendMessage()}
            disabled={!input.trim() || isStreaming}
            aria-label="Send message"
            className="w-tap h-tap rounded-full bg-brand-bluefill flex items-center justify-center hover:bg-brand-bluefillhover active:scale-95 transition-all duration-200 disabled:opacity-30 shrink-0"
          >
            <svg className="w-4 h-4 text-white" viewBox="0 0 24 24" fill="currentColor">
              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
            </svg>
          </button>
        </div>
      </div>
    </div>
  )
}
