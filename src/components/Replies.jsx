// "Te respondimos": las respuestas de la administración a los reportes que mandó el jugador.
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { useSheetClose } from './useSheetClose.js'
import Icon from './Icon.jsx'

function ReplySheet({ replies, onClose }) {
  const [closing, close] = useSheetClose(onClose)
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div
        className="sheet gift-sheet reply-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reply-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="gift-sheet-icon" aria-hidden="true">
          <Icon name="chat" size={42} strokeWidth={1.8} />
        </span>
        <h2 id="reply-title">Te respondimos</h2>
        <ul className="gift-list reply-list">
          {replies.map((r) => (
            <li key={r.id}>
              <span className="muted small reply-question">Escribiste: “{r.message}”</span>
              <p className="reply-text">{r.reply}</p>
            </li>
          ))}
        </ul>
        <button className="btn btn-primary" onClick={close} autoFocus>
          ¡Gracias!
        </button>
      </div>
    </div>,
    document.body
  )
}

/** Busca respuestas sin ver al entrar, al volver a la app y cada minuto, y las muestra. */
export default function Replies() {
  const [replies, setReplies] = useState([])
  const check = useCallback(() => {
    api
      .myReportReplies?.()
      .then((list) => {
        if (!list?.length) return
        setReplies((prev) => {
          const known = new Set(prev.map((r) => r.id))
          const fresh = list.filter((r) => !known.has(r.id))
          return fresh.length ? [...prev, ...fresh] : prev
        })
      })
      .catch(() => {})
  }, [])

  useEffect(() => {
    check()
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    // Y cada minuto mientras está abierta, por si le contestan mientras juega
    const timer = setInterval(() => document.visibilityState === 'visible' && check(), 60_000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      clearInterval(timer)
    }
  }, [check])

  if (!replies.length) return null
  return (
    <ReplySheet
      replies={replies}
      onClose={() => {
        api.markReportRepliesSeen?.(replies.map((r) => r.id)).catch(() => {})
        setReplies([])
      }}
    />
  )
}
