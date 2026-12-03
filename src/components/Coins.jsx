// Trucoins: el saldo (compartido por toda la app) y cómo se muestra.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { useSheetClose } from './useSheetClose.js'
import { rivalById } from '../rivals.js'
import { categoryById } from '../collection.js'

let balance = null // null = todavía no se sabe
const listeners = new Set()
const emit = () => listeners.forEach((cb) => cb(balance))

export function setBalance(b) {
  if (typeof b !== 'number') return
  balance = b
  emit()
}
export function refreshBalance() {
  return api
    .wallet()
    .then(setBalance)
    .catch(() => {})
}

/** El saldo actual (se actualiza solo cuando cambia). */
export function useBalance() {
  const [b, setB] = useState(balance)
  useEffect(() => {
    listeners.add(setB)
    if (balance === null) refreshBalance()
    return () => listeners.delete(setB)
  }, [])
  return b
}

/** La moneda: un círculo dorado con una T. */
export function CoinIcon({ size = 18 }) {
  return (
    <svg className="coin-icon" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill="#d4a43a" />
      <circle cx="12" cy="12" r="8.2" fill="#f2c94c" stroke="#b9862a" strokeWidth="1.2" />
      <path d="M8 8.3h8M12 8.3v8" stroke="#8a5d12" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

/** Chip con tu saldo: al tocarlo se abre el historial de movimientos. */
export function CoinBalance({ className = '' }) {
  const b = useBalance()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className={`coin-balance ${className}`} title="Tus trucoins" aria-label="Tus trucoins: ver historial" onClick={() => setOpen(true)}>
        <CoinIcon />
        <b>{b === null ? '…' : b.toLocaleString('es-AR')}</b>
      </button>
      {open && <CoinHistory onClose={() => setOpen(false)} />}
    </>
  )
}

/** Qué fue cada movimiento, en palabras. */
function describe({ reason, ref }) {
  const rival = rivalById(ref)?.name ?? 'un rival'
  if (reason === 'libre') return 'Ganaste contra la máquina'
  if (reason === 'escalera') return `Le ganaste a ${rival}`
  if (reason === 'escalera-primera') return `Primera victoria contra ${rival}`
  if (reason === 'online') return 'Ganaste una partida online'
  if (reason === 'online-perdida') return 'Jugaste una partida online'
  if (reason === 'regalo') return 'Regalo del Trucazo'
  if (reason === 'compra') {
    const [kind, id] = String(ref ?? '').split(':')
    const cat = categoryById(kind)
    const name = cat?.items.find((it) => it.id === id)?.name
    return name ? `Compraste ${name}` : 'Compra en la tienda'
  }
  return 'Movimiento'
}

/** "Hoy 21:30", "Ayer 18:05" o "12 dic". */
function when(iso) {
  const d = new Date(iso)
  const day = (x) => x.toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
  const hour = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/Argentina/Buenos_Aires' })
  const now = new Date()
  if (day(d) === day(now)) return `Hoy ${hour}`
  if (day(d) === day(new Date(now - 86400000))) return `Ayer ${hour}`
  return d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: 'America/Argentina/Buenos_Aires' })
}

/** Historial de trucoins: lo que ganaste y lo que gastaste. */
export function CoinHistory({ onClose }) {
  const b = useBalance()
  const [rows, setRows] = useState(null)
  const [closing, close] = useSheetClose(onClose)
  useEffect(() => {
    let alive = true
    refreshBalance()
    api
      .coinHistory(50)
      .then((r) => alive && setRows(r))
      .catch(() => alive && setRows('error'))
    return () => {
      alive = false
    }
  }, [])
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div className="sheet coin-history" role="dialog" aria-modal="true" aria-labelledby="coin-history-title" onClick={(e) => e.stopPropagation()}>
        <div className="coin-history-head">
          <h2 id="coin-history-title">Tus trucoins</h2>
          <span className="coin-history-total">
            <CoinIcon size={26} />
            <b>{b === null ? '…' : b.toLocaleString('es-AR')}</b>
          </span>
        </div>
        {rows === null ? (
          <p className="muted">Cargando…</p>
        ) : rows === 'error' ? (
          <p className="muted">No pudimos cargar el historial. Probá de nuevo en un rato.</p>
        ) : rows.length === 0 ? (
          <p className="muted">Todavía no tenés movimientos. Ganá partidas contra la máquina o en mesas públicas online para sumar trucoins.</p>
        ) : (
          <ul className="coin-history-list">
            {rows.map((r, i) => {
              const mult = r.amount > 0 && r.base > 0 && r.amount !== r.base ? Math.round((r.amount / r.base) * 10) / 10 : null
              return (
                <li key={i}>
                  <span className="coin-history-text">
                    <b>{describe(r)}</b>
                    <span className="muted small">{when(r.created_at)}</span>
                  </span>
                  {mult && <span className="coin-mult">x{mult}</span>}
                  <b className={r.amount >= 0 ? 'good' : 'bad'}>
                    {r.amount >= 0 ? '+' : '−'}
                    {Math.abs(r.amount).toLocaleString('es-AR')}
                  </b>
                </li>
              )
            })}
          </ul>
        )}
        <div className="sheet-actions single">
          <button className="btn btn-ghost" onClick={close}>
            Cerrar
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

/** Al terminar una partida contra la máquina: cuántas trucoins ganaste (o por qué no). */
export function CoinResult({ award, won }) {
  if (!won || !award) return null
  if (award.pending) return <p className="coin-result is-pending">Sumando trucoins…</p>
  if (award.error) return <p className="coin-result is-off">Sin conexión: esta vez no se sumaron trucoins.</p>
  if (award.amount > 0)
    return (
      <p className="coin-result">
        <CoinIcon size={22} /> <b>+{award.amount}</b> trucoins
        {award.mult > 1 && <span className="coin-mult">x{award.mult}</span>}
        {award.reason === 'escalera-primera' && <span> · ¡premio por la primera victoria!</span>}
        {award.left_today === 0 && <span className="muted"> · llegaste al tope de hoy</span>}
      </p>
    )
  if (award.reason === 'muy-rapido') return <p className="coin-result is-off">Esta partida no suma: fue demasiado rápida.</p>
  if (award.reason === 'tope') return <p className="coin-result is-off">Ya juntaste las 50 trucoins de hoy. Mañana podés ganar más.</p>
  return null
}

/** Al terminar una partida online pública: cuántas trucoins te dio (las anota el servidor, así que las busca un rato). */
export function OnlineCoinResult({ roomId, userId }) {
  const [coins, setCoins] = useState(undefined)
  useEffect(() => {
    let alive = true
    let tries = 0
    const look = () =>
      api
        .onlineCoins(roomId, userId)
        .then((c) => {
          if (!alive) return
          if (c || ++tries >= 5) {
            setCoins(c ?? null)
            if (c) refreshBalance()
          } else setTimeout(look, 1500)
        })
        .catch(() => alive && setCoins(null))
    look()
    return () => {
      alive = false
    }
  }, [roomId, userId])
  if (coins === undefined) return <p className="coin-result is-pending">Sumando trucoins…</p>
  if (!coins || coins.amount <= 0) return <p className="coin-result is-off">Esta partida no sumó trucoins.</p>
  return (
    <p className="coin-result">
      <CoinIcon size={22} /> <b>+{coins.amount}</b> trucoins
      {coins.mult > 1 && <span className="coin-mult">x{Math.round(coins.mult * 10) / 10}</span>}
    </p>
  )
}
