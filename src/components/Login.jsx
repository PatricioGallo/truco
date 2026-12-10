import { useState } from 'react'
import Logo from './Logo.jsx'
import { SEX_OPTIONS, voiceForSex, setPendingVoice, takePendingVoice } from '../voices.js'
import * as api from '@api'
import Card from './Card.jsx'
import GoogleButton from './GoogleButton.jsx'
import Icon from './Icon.jsx'
import MiniaSign from './MiniaSign.jsx'
import { pendingInvite, INVITE_PRIZE } from '../invite.js'

/** Campo para el código de 6 números que llega por mail. */
export function CodeInput({ value, onChange }) {
  return (
    <label className="field">
      <span>Código de 6 números</span>
      <input
        className="code-input"
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        placeholder="000000"
        autoFocus
        required
      />
    </label>
  )
}

const EMPTY = { username: '', password: '', repeat: '', firstName: '', lastName: '', email: '', sex: '' }

/**
 * Entrada: con Google o con usuario.
 * - Entrar: usuario (o mail) y contraseña.
 * - Crear cuenta: datos + mail obligatorio → código que llega al mail → cuenta creada.
 * - Olvidé mi contraseña: usuario o mail → código → contraseña nueva.
 */
export default function Login({ startMode, onDemo, onContact }) {
  const [amigo] = useState(pendingInvite) // entró con el link de alguien
  const [mode, setMode] = useState(startMode ?? (amigo ? 'signup' : 'login')) // login | signup | recover
  const [step, setStep] = useState('form') // form | code
  const [form, setForm] = useState(EMPTY)
  const [code, setCode] = useState('')
  const [sentTo, setSentTo] = useState('')
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')
  const [loading, setLoading] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const signup = mode === 'signup'
  const recover = mode === 'recover'

  const go = (m) => {
    setMode(m)
    setStep('form')
    setCode('')
    setError('')
    setInfo('')
  }

  const run = async (fn) => {
    setLoading(true)
    setError('')
    setInfo('')
    try {
      await fn()
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const sendCode = () =>
    run(async () => {
      if (signup) setSentTo(await api.sendSignupCode(form))
      else {
        if (!form.username.trim()) throw new Error('Escribí tu usuario o tu mail.')
        await api.sendRecoveryCode(form.username)
        setSentTo('')
      }
      setStep('code')
      setCode('')
    })

  const submit = (e) => {
    e.preventDefault()
    if (mode === 'login') return run(() => api.signIn(form.username, form.password))
    if (step === 'form') {
      if (signup && !form.sex) return setError('Elegí una opción en "Sexo" (sirve para tu voz en la mesa).')
      return sendCode()
    }
    if (signup)
      return run(async () => {
        // La voz inicial se aplica cuando carga el perfil (el sexo no se guarda)
        setPendingVoice(voiceForSex(form.sex))
        try {
          await api.signUpWithCode(form, code)
        } catch (err) {
          takePendingVoice()
          throw err
        }
      })
    if (form.password !== form.repeat) return setError('Las dos contraseñas no coinciden.')
    return run(() => api.recoverPassword(form.username, code, form.password))
  }

  const resend = () => run(async () => {
    if (signup) await api.sendSignupCode(form)
    else await api.sendRecoveryCode(form.username)
    setInfo('Te mandamos un código nuevo.')
  })

  const label = loading
    ? mode === 'login'
      ? 'Entrando…'
      : step === 'form'
        ? 'Mandando el código…'
        : signup
          ? 'Creando cuenta…'
          : 'Cambiando…'
    : mode === 'login'
      ? 'Entrar'
      : step === 'form'
        ? 'Mandarme el código'
        : signup
          ? 'Crear cuenta'
          : 'Cambiar contraseña y entrar'

  return (
    <div className={`screen login ${signup || recover ? 'is-signup' : ''}`}>
      <div className="home-hero">
        <div className="hero-cards" aria-hidden="true">
          <Card id="1e" size="lg" className="fan fan-1" />
          <Card id="1b" size="lg" className="fan fan-2" />
          <Card id="7e" size="lg" className="fan fan-3" />
        </div>
        <Logo />
      </div>

      <form className="login-form" onSubmit={submit}>
        {amigo && step === 'form' && !recover && (
          <p className="login-invite">
            <Icon name="gift" size={26} strokeWidth={1.9} />
            <span>
              Te invitó @{amigo}. Creá tu cuenta, jugá tu primera partida y los dos ganan {INVITE_PRIZE} trucoins.
            </span>
          </p>
        )}
        {!recover && step === 'form' && (
          <>
            <GoogleButton onClick={api.signInWithGoogle} onError={setError} />
            <p className="login-or">
              <span>o con tu usuario</span>
            </p>
            <div className="segmented" role="tablist">
              <button type="button" role="tab" aria-selected={!signup} onClick={() => go('login')}>
                Entrar
              </button>
              <button type="button" role="tab" aria-selected={signup} onClick={() => go('signup')}>
                Crear cuenta
              </button>
            </div>
          </>
        )}

        {recover && step === 'form' && (
          <>
            <h2 className="login-step-title">¿Olvidaste tu contraseña?</h2>
            <p className="muted small">
              Escribí tu usuario o tu mail. Te mandamos un código al mail confirmado de tu cuenta.
            </p>
          </>
        )}

        {step === 'code' && (
          <>
            <h2 className="login-step-title">{signup ? 'Revisá tu mail' : 'Elegí una contraseña nueva'}</h2>
            <p className="muted small">
              {signup ? (
                <>
                  Te mandamos un código a <b>{sentTo}</b>. Si no aparece, mirá en spam o "correo no deseado".
                </>
              ) : (
                'Si la cuenta tiene un mail confirmado, te llegó un código. Si no aparece, mirá en spam o "correo no deseado".'
              )}
            </p>
            <CodeInput value={code} onChange={setCode} />
          </>
        )}

        {step === 'form' && (
          <label className="field">
            <span>{signup ? 'Usuario' : 'Usuario o mail'}</span>
            <input
              value={form.username}
              onChange={set('username')}
              autoComplete="username"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck="false"
              required
            />
          </label>
        )}

        {signup && step === 'form' && (
          <>
            <div className="field-row">
              <label className="field">
                <span>Nombre</span>
                <input value={form.firstName} onChange={set('firstName')} autoComplete="given-name" maxLength={40} />
              </label>
              <label className="field">
                <span>Apellido</span>
                <input value={form.lastName} onChange={set('lastName')} autoComplete="family-name" maxLength={40} />
              </label>
            </div>
            <div className="field">
              <span>Sexo</span>
              <div className="segmented" role="radiogroup" aria-label="Sexo">
                {SEX_OPTIONS.map(([id, name]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={form.sex === id}
                    aria-selected={form.sex === id}
                    onClick={() => setForm((f) => ({ ...f, sex: id }))}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <span className="muted small">Solo para elegir tu voz en la mesa (no se guarda). La podés cambiar en Configuración.</span>
            </div>
            <label className="field">
              <span>Mail (te mandamos un código para confirmarlo)</span>
              <input
                type="email"
                value={form.email}
                onChange={set('email')}
                autoComplete="email"
                autoCapitalize="none"
                spellCheck="false"
                required
              />
            </label>
          </>
        )}

        {/* Contraseña: al entrar, al crear la cuenta, y la nueva al recuperar */}
        {((!recover && step === 'form') || (recover && step === 'code')) && (
          <label className="field">
            <span>{recover ? 'Contraseña nueva' : 'Contraseña'}</span>
            <input
              type="password"
              value={form.password}
              onChange={set('password')}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              minLength={mode === 'login' ? undefined : 6}
              required
            />
          </label>
        )}
        {recover && step === 'code' && (
          <label className="field">
            <span>Repetila</span>
            <input type="password" value={form.repeat} onChange={set('repeat')} autoComplete="new-password" minLength={6} required />
          </label>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {info && <p className="muted small center">{info}</p>}

        <button className="btn btn-primary" disabled={loading || (step === 'code' && code.length < 6)}>
          {label}
        </button>

        {mode === 'login' && (
          <button type="button" className="link-btn" onClick={() => go('recover')}>
            ¿Olvidaste tu contraseña?
          </button>
        )}
        {step === 'code' && (
          <span className="login-links">
            <button type="button" className="link-btn" onClick={resend} disabled={loading}>
              Mandar otro código
            </button>
            <button type="button" className="link-btn" onClick={() => (setStep('form'), setError(''), setInfo(''))}>
              {signup ? 'Cambiar el mail' : 'Volver'}
            </button>
          </span>
        )}
        {recover && step === 'form' && (
          <button type="button" className="link-btn" onClick={() => go('login')}>
            Volver a entrar
          </button>
        )}
      </form>

      {step === 'form' && !recover && onDemo && (
        <div className="login-demo">
          <button type="button" className="btn btn-ghost" onClick={onDemo}>
            <Icon name="robot" size={20} strokeWidth={1.9} /> Probar sin cuenta
          </button>
        </div>
      )}

      <footer className="login-legal">
        <p>
          <b>No es un sitio de apuestas.</b> Se juega por diversión o para competir en el ranking. No hay pagos ni dinero
          real: las trucoins solo se ganan jugando.
        </p>
        <p>
          <a href="./terminos.html">Términos y juego responsable</a> · <a href="./privacidad.html">Privacidad</a>
          {onContact && (
            <>
              {' · '}
              <a
                href="./?contacto"
                onClick={(e) => {
                  e.preventDefault()
                  onContact()
                }}
              >
                Contacto
              </a>
            </>
          )}
        </p>
        <MiniaSign />
      </footer>
    </div>
  )
}
