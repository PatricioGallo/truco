// Contacto: nombre, apellido, mail y mensaje. Se guarda en la base y lo leen los administradores
// (Administración → Contacto). Se puede mandar con o sin cuenta.
import { useState } from 'react'
import * as api from '@api'
import Icon from './Icon.jsx'

const MAX = 2000

export default function Contact({ profile, onBack }) {
  const [form, setForm] = useState({
    firstName: profile?.first_name ?? '',
    lastName: profile?.last_name ?? '',
    email: '',
    message: '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.sendContact(form)
      setSent(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="contact-page">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <h2 className="page-title">Contacto</h2>

      {sent ? (
        <section className="panel contact-sent">
          <Icon name="mail" size={40} strokeWidth={1.7} />
          <p>
            <b>¡Gracias, {form.firstName.trim()}!</b> Nos llegó tu mensaje. Te vamos a responder a <b>{form.email.trim()}</b>.
          </p>
          <button className="btn btn-primary" onClick={onBack}>
            Volver
          </button>
        </section>
      ) : (
        <form className="login-form contact-form" onSubmit={submit}>
          <p className="muted small">¿Una duda, una idea o un problema? Escribinos y te respondemos por mail.</p>
          <div className="field-row">
            <label className="field">
              <span>Nombre</span>
              <input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" maxLength={40} required />
            </label>
            <label className="field">
              <span>Apellido</span>
              <input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" maxLength={40} required />
            </label>
          </div>
          <label className="field">
            <span>Mail</span>
            <input
              type="email"
              value={form.email}
              onChange={set('email')}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck="false"
              maxLength={120}
              required
            />
          </label>
          <label className="field">
            <span>Mensaje</span>
            <textarea value={form.message} onChange={set('message')} maxLength={MAX} minLength={5} rows={6} required />
          </label>
          <span className="muted small contact-count">
            {form.message.length} / {MAX}
          </span>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Mandando…' : 'Mandar mensaje'}
          </button>
        </form>
      )}
    </main>
  )
}
