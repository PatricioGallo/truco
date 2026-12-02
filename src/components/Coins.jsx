// Trucoins: el saldo (compartido por toda la app) y cómo se muestra.
import { useEffect, useState } from 'react'
import * as api from '@api'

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

/** Chip con tu saldo. */
export function CoinBalance({ className = '' }) {
  const b = useBalance()
  return (
    <span className={`coin-balance ${className}`} title="Tus trucoins">
      <CoinIcon />
      <b>{b === null ? '…' : b.toLocaleString('es-AR')}</b>
    </span>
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
