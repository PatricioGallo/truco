// "¡Te llegó un regalo!": los regalos de la administración que todavía no viste.
import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { useSheetClose } from './useSheetClose.js'
import { refreshBalance } from './Coins.jsx'
import { setMyCollection } from '../collection.js'
import { addNew } from '../newItems.js'
import { giftText } from '../gifts.js'
import Icon from './Icon.jsx'

function GiftSheet({ gifts, onClose }) {
  const [closing, close] = useSheetClose(onClose)
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div
        className="sheet gift-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gift-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className="gift-sheet-icon" aria-hidden="true">
          <Icon name="gift" size={46} strokeWidth={1.8} />
        </span>
        <h2 id="gift-title">{gifts.length > 1 ? '¡Te llegaron regalos!' : '¡Te llegó un regalo!'}</h2>
        <p className="muted">El Trucazo te regaló:</p>
        <ul className="gift-list">
          {gifts.map((g) => (
            <li key={g.id}>
              <b>{giftText(g)}</b>
              {g.message && <span className="muted gift-msg">“{g.message}”</span>}
            </li>
          ))}
        </ul>
        {gifts.some((g) => g.kind) && <p className="muted small">Ya está en tu colección.</p>}
        <button className="btn btn-primary" onClick={close} autoFocus>
          ¡Gracias!
        </button>
      </div>
    </div>,
    document.body
  )
}

/** Busca regalos sin ver al entrar y al volver a la app, y los muestra. */
export default function Gifts({ profile }) {
  const [gifts, setGifts] = useState([])
  const check = useCallback(() => {
    api
      .myNewGifts?.()
      .then((list) => {
        if (!list?.length) return
        setGifts((prev) => {
          const known = new Set(prev.map((g) => g.id))
          const fresh = list.filter((g) => !known.has(g.id))
          return fresh.length ? [...prev, ...fresh] : prev
        })
        // Ya está acreditado: saldo, colección y la etiqueta "Nuevo"
        refreshBalance()
        for (const g of list) if (g.kind) addNew(profile.id, g.kind, g.item_id)
        api
          .myItems?.()
          .then((rows) => setMyCollection(profile.truco_collection, rows))
          .catch(() => {})
      })
      .catch(() => {})
  }, [profile.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    check()
    const onVisible = () => document.visibilityState === 'visible' && check()
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [check])

  if (!gifts.length) return null
  return (
    <GiftSheet
      gifts={gifts}
      onClose={() => {
        api.markGiftsSeen?.(gifts.map((g) => g.id)).catch(() => {})
        setGifts([])
      }}
    />
  )
}
