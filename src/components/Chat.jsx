import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import Icon from './Icon.jsx'

// Frases rápidas para no tener que escribir en medio de la mano
const QUICK = ['¡Buena!', 'Jaja', '¡Qué suerte!', 'Bien jugado', 'Dale que va', '¡Uh!', 'Gracias', '¿Revancha?', '👏', '😂', '😅', '🔥', '🧉']
const BUBBLE_MS = 5000

/**
 * Chat de una partida online: mensajes, avisos de no leídos y globitos sobre el nombre de quien habla.
 * `seatOf(userId)` dice en qué asiento está cada uno.
 */
export function useRoomChat(roomId, myId, seatOf) {
  const [messages, setMessages] = useState([])
  const [open, setOpen] = useState(false)
  const [unread, setUnread] = useState(0)
  const [bubbles, setBubbles] = useState({}) // asiento -> { text, id }
  const openRef = useRef(open)
  openRef.current = open
  const seatRef = useRef(seatOf)
  seatRef.current = seatOf

  useEffect(() => {
    let alive = true
    const timers = new Set()
    setMessages([])
    api
      .chatMessages(roomId)
      .then((list) => alive && setMessages((m) => merge(list, m)))
      .catch(() => {})
    const unsub = api.subscribeChat(roomId, (msg) => {
      if (!alive) return
      setMessages((m) => merge(m, [msg]))
      // Globito arriba del nombre de quien habló
      const seat = seatRef.current(msg.user_id)
      if (seat !== null && seat !== undefined) {
        setBubbles((b) => ({ ...b, [seat]: { text: msg.text, id: msg.id } }))
        const t = setTimeout(() => {
          setBubbles((b) => (b[seat]?.id === msg.id ? { ...b, [seat]: null } : b))
          timers.delete(t)
        }, BUBBLE_MS)
        timers.add(t)
      }
      if (msg.user_id !== myId && !openRef.current) setUnread((n) => n + 1)
    })
    return () => {
      alive = false
      unsub()
      timers.forEach(clearTimeout)
    }
  }, [roomId, myId])

  const show = (v) => {
    setOpen(v)
    if (v) setUnread(0)
  }
  return { messages, open, setOpen: show, unread, bubbles }
}

function merge(a, b) {
  const byId = new Map([...a, ...b].map((m) => [m.id, m]))
  return [...byId.values()].sort((x, y) => x.id - y.id)
}

/** Botón del chat (va en el marcador), con la cantidad de mensajes sin leer. */
export function ChatButton({ chat }) {
  return (
    <button className="chip chip-chat" onClick={() => chat.setOpen(true)} aria-label="Abrir el chat">
      <Icon name="chat" size={16} strokeWidth={2.2} /> Chat
      {chat.unread > 0 && <span className="chat-unread">{chat.unread > 9 ? '9+' : chat.unread}</span>}
    </button>
  )
}

/** Panel del chat: mensajes de la mesa, frases rápidas y para escribir. */
export function ChatPanel({ chat, roomId, myId, nameOf }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef(null)
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.messages.length, chat.open])
  if (!chat.open) return null

  const send = async (value) => {
    const t = value.trim()
    if (!t || sending) return
    setSending(true)
    setError('')
    try {
      await api.sendChat(roomId, t)
      setText('')
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  return createPortal(
    <div className="sheet-backdrop chat-backdrop" onClick={() => chat.setOpen(false)}>
      <section className="sheet chat-sheet" role="dialog" aria-label="Chat de la mesa" onClick={(e) => e.stopPropagation()}>
        <header className="chat-head">
          <h2>Chat de la mesa</h2>
          <button className="chat-close" onClick={() => chat.setOpen(false)} aria-label="Cerrar el chat">
            ✕
          </button>
        </header>
        <ol className="chat-list" ref={listRef} aria-live="polite">
          {chat.messages.length === 0 && <li className="chat-empty">Todavía nadie escribió. ¡Saludá a la mesa!</li>}
          {chat.messages.map((m) => {
            const mine = m.user_id === myId
            return (
              <li key={m.id} className={`chat-msg ${mine ? 'is-mine' : ''}`}>
                {!mine && <b className="chat-who">{nameOf(m.user_id)}</b>}
                <span className="chat-text">{m.text}</span>
                <time className="chat-time">
                  {new Date(m.created_at).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}
                </time>
              </li>
            )
          })}
        </ol>
        <div className="chat-quick" aria-label="Frases rápidas">
          {QUICK.map((q) => (
            <button key={q} onClick={() => send(q)} disabled={sending}>
              {q}
            </button>
          ))}
        </div>
        {error && <p className="chat-error">{error}</p>}
        <form
          className="chat-form"
          onSubmit={(e) => {
            e.preventDefault()
            send(text)
          }}
        >
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Escribí un mensaje…"
            maxLength={200}
            aria-label="Mensaje"
            enterKeyHint="send"
          />
          <button className="btn btn-primary" disabled={sending || !text.trim()}>
            Enviar
          </button>
        </form>
        <p className="chat-note">El chat es solo de esta partida: lo ven los que están en la mesa.</p>
      </section>
    </div>,
    document.body
  )
}
