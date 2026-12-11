'use client'

import { motion } from 'framer-motion'
import { useState, useEffect, useRef, useCallback } from 'react'
import CheaChat from '@/components/chat/CheaChat'
import { fadeInAdmin as fadeIn } from '@/lib/animations'
import {
  fetchAllThreads,
  fetchThread,
  sendMessage as dbSendMessage,
  markThreadRead,
  formatMsgTime,
  type ThreadSummary,
  type Message,
} from '@/lib/messages'

function initialsOf(name: string): string {
  return name.trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase() || '?'
}

export default function MessagesPage() {
  const [activeView, setActiveView] = useState<'clients' | 'chea'>('clients')
  const [threads, setThreads] = useState<ThreadSummary[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const [search, setSearch] = useState('')
  const endRef = useRef<HTMLDivElement>(null)

  const loadThreads = useCallback(async () => {
    const t = await fetchAllThreads()
    setThreads(t)
    setSelected((cur) => cur ?? (t[0]?.userId ?? null))
  }, [])

  const loadThread = useCallback(async (userId: string) => {
    const msgs = await fetchThread(userId)
    setMessages(msgs)
    void markThreadRead(userId, true)
  }, [])

  useEffect(() => {
    let active = true
    loadThreads().finally(() => active && setLoading(false))
    const timer = setInterval(() => active && loadThreads(), 7000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [loadThreads])

  useEffect(() => {
    if (!selected) return
    let active = true
    loadThread(selected)
    const timer = setInterval(() => active && loadThread(selected), 5000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [selected, loadThread])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages])

  const active = threads.find((t) => t.userId === selected) ?? null
  const totalUnread = threads.reduce((s, t) => s + t.unread, 0)
  const visible = search
    ? threads.filter((t) => t.name.toLowerCase().includes(search.toLowerCase()))
    : threads

  const send = async () => {
    const body = input.trim()
    if (!body || !selected || sending) return
    setSending(true)
    setInput('')
    try {
      await dbSendMessage(selected, body, true)
      // Tell the client. Not awaited: the message is already saved, and a mail
      // failure must not make a sent message look unsent.
      void fetch('/api/admin/client-notify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: selected, excerpt: body }),
      }).catch(() => {})
      await loadThread(selected)
      void loadThreads()
    } catch {
      setInput(body)
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="p-6 lg:p-10 max-w-[1400px] mx-auto">
      <div className="mb-6">
        <motion.h1 initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="font-display font-extrabold text-3xl uppercase tracking-tight text-white">
          Messages
        </motion.h1>
        <p className="text-ink-3 font-body text-body mt-1">
          {totalUnread} unread &middot; {threads.length} clients
        </p>
      </div>

      <div className="flex gap-2 mb-6">
        <button onClick={() => setActiveView('clients')} className={`px-5 py-2.5 rounded-control text-label font-display font-bold uppercase tracking-wide transition-all duration-200 ${activeView === 'clients' ? 'bg-brand-orangefill text-white' : 'bg-white/[0.04] text-ink-3 hover:text-ink-2'}`}>
          Client Messages
        </button>
        <button onClick={() => setActiveView('chea')} className={`px-5 py-2.5 rounded-control text-label font-display font-bold uppercase tracking-wide transition-all duration-200 flex items-center gap-2 ${activeView === 'chea' ? 'bg-brand-orangefill text-white' : 'bg-white/[0.04] text-ink-3 hover:text-ink-2'}`}>
          {/* The dot used to hold the letters "CH" at 6px, inside a 16px
              circle, two inches from a button naming the assistant. Nobody
              has ever read it. Removing the text is the fix the audit asks
              for before enlarging anything. */}
          <div className="w-4 h-4 rounded-full bg-gradient-to-br from-brand-orange to-brand-orangedark shrink-0" aria-hidden="true" />
          Kid Striker
        </button>
      </div>

      {activeView === 'chea' ? (
        <motion.div custom={0} variants={fadeIn} initial="hidden" animate="visible" className="h-[600px]">
          <CheaChat portal="admin" />
        </motion.div>
      ) : (
        <motion.div custom={0} variants={fadeIn} initial="hidden" animate="visible" className="bg-white/[0.03] border border-white/[0.06] rounded-card overflow-hidden">
          <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
            {/* Conversation list */}
            <div className="lg:col-span-4 border-r border-white/[0.06]">
              <div className="p-4 border-b border-white/[0.06]">
                <div className="relative">
                  <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-ink-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" />
                  </svg>
                  <input value={search} onChange={(e) => setSearch(e.target.value)} type="text" placeholder="Search clients..." className="w-full bg-white/[0.04] border border-white/[0.06] rounded-control pl-10 pr-4 py-2.5 text-body text-ink-2 font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-orange" />
                </div>
              </div>
              <div className="overflow-y-auto max-h-[540px]">
                {loading ? (
                  <div className="p-6 flex justify-center"><div className="w-5 h-5 border-2 border-white/10 border-t-white/40 rounded-full animate-spin" /></div>
                ) : visible.length === 0 ? (
                  <p className="p-6 text-ink-4 text-body font-body text-center">No clients yet.</p>
                ) : (
                  visible.map((t) => (
                    <button key={t.userId} onClick={() => setSelected(t.userId)} className={`w-full px-4 py-3.5 flex items-center gap-3 text-left transition-colors duration-200 border-b border-white/[0.03] ${selected === t.userId ? 'bg-white/[0.04]' : 'hover:bg-white/[0.02]'}`}>
                      <div className="w-10 h-10 rounded-full bg-white/[0.08] flex items-center justify-center shrink-0">
                        <span className="text-white text-caption font-display font-bold">{initialsOf(t.name)}</span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between">
                          <p className="text-white text-body font-body font-semibold truncate">{t.name}</p>
                          <span className="text-ink-4 text-caption font-body shrink-0 ml-2">{t.lastAt ? formatMsgTime(t.lastAt) : ''}</span>
                        </div>
                        <p className="text-ink-4 text-label font-body truncate mt-0.5">{t.lastBody ?? 'No messages yet'}</p>
                      </div>
                      {t.unread > 0 && (
                        <div className="w-5 h-5 rounded-full bg-brand-orange flex items-center justify-center shrink-0">
                          <span className="text-white text-caption font-display font-bold">{t.unread}</span>
                        </div>
                      )}
                    </button>
                  ))
                )}
              </div>
            </div>

            {/* Thread */}
            <div className="lg:col-span-8 flex flex-col">
              {active ? (
                <>
                  <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-3">
                    <div className="w-9 h-9 rounded-full bg-white/[0.08] flex items-center justify-center">
                      <span className="text-white text-caption font-display font-bold">{initialsOf(active.name)}</span>
                    </div>
                    <div>
                      <p className="text-white text-body font-body font-semibold">{active.name}</p>
                      <p className="text-ink-4 text-caption font-body">{active.email}</p>
                    </div>
                  </div>

                  <div className="flex-1 p-6 overflow-y-auto space-y-4 max-h-[460px]">
                    {messages.length === 0 ? (
                      <p className="text-ink-4 text-body font-body text-center mt-8">No messages yet. Say hello.</p>
                    ) : (
                      messages.map((msg) => (
                        <div key={msg.id} className={`flex ${msg.from_trainer ? 'justify-end' : 'justify-start'}`}>
                          <div className={`max-w-[75%] px-4 py-3 rounded-card ${msg.from_trainer ? 'bg-brand-bluefill text-white rounded-br-md' : 'bg-white/[0.06] text-ink rounded-bl-md'}`}>
                            <p className="text-body font-body leading-relaxed">{msg.body}</p>
                            <p className={`text-caption font-body mt-1 ${msg.from_trainer ? 'text-ink-3' : 'text-ink-4'}`}>{formatMsgTime(msg.created_at)}</p>
                          </div>
                        </div>
                      ))
                    )}
                    <div ref={endRef} />
                  </div>

                  <div className="px-6 py-4 border-t border-white/[0.06]">
                    <div className="flex items-center gap-3">
                      <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send() } }} type="text" placeholder="Type a message..." className="flex-1 bg-white/[0.04] border border-white/[0.06] rounded-control px-4 py-2.5 text-body text-ink-2 font-body placeholder:text-ink-4 focus:outline-none focus:border-brand-orange" />
                      <button onClick={send} disabled={!input.trim() || sending} aria-label="Send message" className="w-10 h-10 rounded-control bg-brand-orange flex items-center justify-center hover:bg-brand-orangedark active:scale-95 transition-all duration-200 disabled:opacity-30">
                        <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M6 12 3.269 3.125A59.769 59.769 0 0 1 21.485 12 59.768 59.768 0 0 1 3.27 20.875L5.999 12Zm0 0h7.5" />
                        </svg>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex-1 flex items-center justify-center text-ink-4 text-body font-body">
                  {loading ? '' : 'Select a client to view the conversation.'}
                </div>
              )}
            </div>
          </div>
        </motion.div>
      )}
    </div>
  )
}
