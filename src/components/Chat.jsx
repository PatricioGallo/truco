import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import Icon from './Icon.jsx'

// Frases rápidas para no tener que escribir en medio de la mano
const QUICK = ['¡Buena!', 'Jaja', '¡Qué suerte!', 'Bien jugado', 'Dale que va', '¡Uh!', 'Gracias', '¿Revancha?', '👏', '😂', '😅', '🔥', '🧉']
// Con tu compañero: lo que se dice en la mesa sin que escuchen los rivales
const QUICK_TEAM = ['¿Voy a vos?', 'Vení a mí', 'Matá', 'Pardá', 'Tengo el macho', 'Tengo envido', 'Cantale truco', 'Quereles', 'No tengo nada', '👍', '🤫']
const BUBBLE_MS = 5000

/**
 * Chat de una partida online: mensajes, avisos de no leídos y globitos sobre el nombre de quien habla.
 * `seatOf(userId)` dice en qué asiento está cada uno.
 * De a cuatro hay dos pestañas: la mesa (todos) y tu compañero (`team`: los rivales no lo reciben).
 */
export function useRoomChat(roomId, myId, seatOf, myTeam = null) {
  const [messages, setMessages] = useState([])
  const [open, setOpen] = useState(false)
  const [tab, setTab] = useState('mesa') // 'mesa' | 'equipo'
  const [unread, setUnread] = useState({ mesa: 0, equipo: 0 })
  const [bubbles, setBubbles] = useState({}) // asiento -> { text, id, team }
  const openRef = useRef(open)
  openRef.current = open
  const tabRef = useRef(tab)
  tabRef.current = tab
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
        setBubbles((b) => ({ ...b, [seat]: { text: msg.text, id: msg.id, team: msg.team != null } }))
        const t = setTimeout(() => {
          setBubbles((b) => (b[seat]?.id === msg.id ? { ...b, [seat]: null } : b))
          timers.delete(t)
        }, BUBBLE_MS)
        timers.add(t)
      }
      const where = msg.team != null ? 'equipo' : 'mesa'
      if (msg.user_id !== myId && !(openRef.current && tabRef.current === where))
        setUnread((u) => ({ ...u, [where]: u[where] + 1 }))
    })
    return () => {
      alive = false
      unsub()
      timers.forEach(clearTimeout)
    }
  }, [roomId, myId])

  const show = (v) => {
    setOpen(v)
    // Si hay mensajes de tu compañero sin leer (y ninguno de la mesa), abre en su pestaña
    if (v) {
      const t = unread.equipo > 0 && unread.mesa === 0 && myTeam !== null ? 'equipo' : tab
      setTab(t)
      setUnread((u) => ({ ...u, [t]: 0 }))
    }
  }
  const pickTab = (t) => {
    setTab(t)
    setUnread((u) => ({ ...u, [t]: 0 }))
  }
  return {
    messages,
    open,
    setOpen: show,
    tab: myTeam === null ? 'mesa' : tab,
    setTab: pickTab,
    unread: unread.mesa + unread.equipo,
    unreadByTab: unread,
    bubbles,
    myTeam,
  }
}

function merge(a, b) {
  const byId = new Map([...a, ...b].map((m) => [m.id, m]))
  return [...byId.values()].sort((x, y) => x.id - y.id)
}

/** Botón del chat (va en el marcador), con la cantidad de mensajes sin leer. */
export function ChatButton({ chat }) {
  return (
    <button className="chip chip-chat" onClick={() => chat.setOpen(true)} aria-label="Abrir el chat">
      <Icon name="chat" size={17} strokeWidth={2.2} />
      {chat.unread > 0 && (
        // En el color de tu compañero si lo que no leíste es todo de él
        <span className={`chat-unread ${chat.unreadByTab?.mesa === 0 ? 'is-team' : ''}`}>{chat.unread > 9 ? '9+' : chat.unread}</span>
      )}
    </button>
  )
}

/** Panel del chat: mensajes de la mesa, frases rápidas y para escribir. */
export function ChatPanel({ chat, roomId, myId, nameOf, partnerName }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const listRef = useRef(null)
  useEffect(() => {
    const el = listRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [chat.messages.length, chat.open, chat.tab])
  if (!chat.open) return null
  const teamTab = chat.myTeam !== null && chat.tab === 'equipo'
  const shown = chat.messages.filter((m) => (teamTab ? m.team != null : m.team == null))

  const send = async (value) => {
    const t = value.trim()
    if (!t || sending) return
    setSending(true)
    setError('')
    try {
      await api.sendChat(roomId, t, teamTab ? chat.myTeam : null)
      setText('')
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  return createPortal(
    <div className="sheet-backdrop chat-backdrop" onClick={() => chat.setOpen(false)}>
      <section
        className={`sheet chat-sheet ${teamTab ? 'is-team' : ''}`}
        role="dialog"
        aria-label={teamTab ? 'Chat con tu compañero' : 'Chat de la mesa'}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="chat-head">
          <h2>{teamTab ? 'Con tu compañero' : 'Chat de la mesa'}</h2>
          <button className="chat-close" onClick={() => chat.setOpen(false)} aria-label="Cerrar el chat">
            ✕
          </button>
        </header>
        {chat.myTeam !== null && (
          <div className="chat-tabs" role="tablist">
            <button role="tab" aria-selected={!teamTab} className={!teamTab ? 'is-on' : ''} onClick={() => chat.setTab('mesa')}>
              Mesa
              {chat.unreadByTab.mesa > 0 && <span className="chat-tab-dot">{chat.unreadByTab.mesa}</span>}
            </button>
            <button
              role="tab"
              aria-selected={teamTab}
              className={`is-team-tab ${teamTab ? 'is-on' : ''}`}
              onClick={() => chat.setTab('equipo')}
            >
              🤫 {partnerName ?? 'Compañero'}
              {chat.unreadByTab.equipo > 0 && <span className="chat-tab-dot is-team">{chat.unreadByTab.equipo}</span>}
            </button>
          </div>
        )}
        <ol className="chat-list" ref={listRef} aria-live="polite">
          {shown.length === 0 && (
            <li className="chat-empty">
              {teamTab ? 'Hablale a tu compañero: los rivales no ven nada de esto.' : 'Todavía nadie escribió. ¡Saludá a la mesa!'}
            </li>
          )}
          {shown.map((m) => {
            const mine = m.user_id === myId
            return (
              <li key={m.id} className={`chat-msg ${mine ? 'is-mine' : ''} ${m.team != null ? 'is-team' : ''}`}>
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
          {(teamTab ? QUICK_TEAM : QUICK).map((q) => (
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
        <p className="chat-note">
          {teamTab ? 'Solo lo ven vos y tu compañero: los rivales no.' : 'El chat es solo de esta partida: lo ven los que están en la mesa.'}
        </p>
      </section>
    </div>,
    document.body
  )
}
