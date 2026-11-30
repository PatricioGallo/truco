import { useEffect, useState } from 'react'
import * as api from '@api'
import Icon from './Icon.jsx'

const KEY = 'truco.emailReminderAt'
const EVERY = 7 * 24 * 3600 * 1000 // si lo cierra, vuelve a aparecer en una semana

/** A las cuentas con contraseña sin mail confirmado: sin mail no hay forma de recuperar la cuenta. */
export default function EmailReminder({ userId, onOpen }) {
  const [show, setShow] = useState(false)
  useEffect(() => {
    let alive = true
    try {
      if (Date.now() - Number(localStorage.getItem(KEY) || 0) < EVERY) return
    } catch {
      /* sin storage */
    }
    Promise.all([api.authInfo(), api.getMyEmail(userId)])
      .then(([auth, mail]) => alive && setShow(auth.password && !mail.verified))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [userId])
  if (!show) return null
  const later = () => {
    setShow(false)
    try {
      localStorage.setItem(KEY, String(Date.now()))
    } catch {
      /* sin storage */
    }
  }
  return (
    <section className="panel email-reminder" role="status">
      <span className="email-reminder-icon" aria-hidden="true">
        <Icon name="lock" size={22} strokeWidth={2} />
      </span>
      <div>
        <b>Protegé tu cuenta</b>
        <p className="muted small">Cargá y confirmá tu mail: si te olvidás la contraseña, es la única forma de recuperarla.</p>
        <span className="email-reminder-actions">
          <button className="btn btn-primary btn-small" onClick={onOpen}>
            Cargar mail
          </button>
          <button className="btn btn-ghost btn-small" onClick={later}>
            Ahora no
          </button>
        </span>
      </div>
    </section>
  )
}
