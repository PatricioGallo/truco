import { useEffect, useState } from 'react'
import { useMusicEnabled } from '../music.js'
import { NETWORKS, BIO_MAX, cleanLink } from '../profileLinks.js'
import { VOICES, voiceOf, speak, useVoicesEnabled } from '../voices.js'
import * as api from '@api'
import { COUNTRIES, flagOf } from '../countries.js'
import { pushStatus, enablePush, disablePush, platform } from '../pwa.js'
import { InstallGuide } from './InstallBanner.jsx'
import Icon from './Icon.jsx'
import GoogleButton, { GoogleLogo } from './GoogleButton.jsx'
import { CodeInput } from './Login.jsx'

/** Interruptor con título y explicación. */
function Switch({ label, hint, checked, disabled, onChange }) {
  return (
    <label className={`switch-row ${disabled ? 'is-disabled' : ''}`}>
      <span className="switch-text">
        <b>{label}</b>
        {hint && <span className="muted small">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="switch" aria-hidden="true" />
    </label>
  )
}

function useSaving() {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const run = async (fn, ok) => {
    setBusy(true)
    setMsg('')
    try {
      await fn()
      if (ok) setMsg(ok)
    } catch (e) {
      setMsg(e.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, msg, run, setMsg }
}

// ---------- Tus datos ----------
function PersonalData({ profile, settings, onProfile, onSettings }) {
  const [form, setForm] = useState({ first_name: profile.first_name ?? '', last_name: profile.last_name ?? '', country: settings.country ?? '' })
  const { busy, msg, run } = useSaving()
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const changed =
    form.first_name.trim() !== (profile.first_name ?? '') ||
    form.last_name.trim() !== (profile.last_name ?? '') ||
    form.country !== (settings.country ?? '')
  const submit = (e) => {
    e.preventDefault()
    run(async () => {
      onProfile(await api.updateMyProfile(profile.id, form))
      if (form.country !== (settings.country ?? '')) onSettings(await api.saveSettings(profile.id, { country: form.country || null }))
    }, 'Datos guardados.')
  }
  return (
    <form className="settings-block" onSubmit={submit}>
      <h3>Tus datos</h3>
      <div className="field-row">
        <label className="field">
          <span>Nombre</span>
          <input value={form.first_name} onChange={set('first_name')} maxLength={40} autoComplete="given-name" />
        </label>
        <label className="field">
          <span>Apellido</span>
          <input value={form.last_name} onChange={set('last_name')} maxLength={40} autoComplete="family-name" />
        </label>
      </div>
      <label className="field">
        <span>Nacionalidad</span>
        <select value={form.country} onChange={set('country')}>
          <option value="">Sin elegir</option>
          {COUNTRIES.map(([code, name]) => (
            <option key={code} value={code}>
              {flagOf(code)} {name}
            </option>
          ))}
        </select>
      </label>
      {msg && <p className="muted small">{msg}</p>}
      {changed && (
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      )}
    </form>
  )
}

// ---------- Mi mail (confirmado con código) ----------
function MyEmail({ userId }) {
  const [saved, setSaved] = useState(null) // { email, verified }
  const [editing, setEditing] = useState(false)
  const [email, setEmail] = useState('')
  const [sentTo, setSentTo] = useState('') // con código pedido
  const [code, setCode] = useState('')
  const { busy, msg, run, setMsg } = useSaving()
  useEffect(() => {
    let alive = true
    api
      .getMyEmail(userId)
      .then((e) => alive && setSaved(e))
      .catch(() => alive && setSaved({ email: '', verified: false }))
    return () => {
      alive = false
    }
  }, [userId])
  if (saved === null) return null

  const send = (to) =>
    run(async () => {
      setSentTo(await api.sendEmailCode(to))
      setCode('')
    })
  const confirm = (e) => {
    e.preventDefault()
    run(async () => {
      setSaved(await api.confirmEmail(sentTo, code))
      setSentTo('')
      setEditing(false)
      setEmail('')
    }, 'Listo: tu mail quedó confirmado.')
  }
  const cancel = () => (setSentTo(''), setEditing(false), setEmail(''), setMsg(''))

  return (
    <section className="settings-block">
      <h3>Tu mail</h3>
      <p className="muted small">
        Sirve para recuperar la cuenta si te olvidás la contraseña, y para entrar escribiéndolo en vez del usuario.
      </p>

      {sentTo ? (
        <form className="email-code" onSubmit={confirm}>
          <p className="small">
            Te mandamos un código a <b>{sentTo}</b>. Si no aparece, mirá en spam o "correo no deseado".
          </p>
          <CodeInput value={code} onChange={setCode} />
          <button className="btn btn-primary" disabled={busy || code.length < 6}>
            {busy ? 'Confirmando…' : 'Confirmar mail'}
          </button>
          <span className="login-links">
            <button type="button" className="link-btn" onClick={() => send(sentTo)} disabled={busy}>
              Mandar otro código
            </button>
            <button type="button" className="link-btn" onClick={cancel}>
              Cancelar
            </button>
          </span>
        </form>
      ) : saved.email && !editing ? (
        <>
          <p className="email-current">
            <span>{saved.email}</span>
            <span className={`email-state ${saved.verified ? 'is-ok' : ''}`}>
              {saved.verified ? (
                <>
                  <Icon name="check" size={14} strokeWidth={2.6} /> Confirmado
                </>
              ) : (
                'Sin confirmar'
              )}
            </span>
          </p>
          {!saved.verified && (
            <button className="btn btn-primary" onClick={() => send(saved.email)} disabled={busy}>
              {busy ? 'Mandando…' : 'Confirmarlo con un código'}
            </button>
          )}
          <button className="btn btn-ghost btn-small" onClick={() => (setEditing(true), setEmail(''), setMsg(''))}>
            Cambiar el mail
          </button>
        </>
      ) : (
        <form
          className="email-code"
          onSubmit={(e) => {
            e.preventDefault()
            send(email)
          }}
        >
          <label className="field">
            <span>{saved.email ? 'Mail nuevo' : 'Tu mail'}</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck="false"
              placeholder="tu@mail.com"
              required
            />
          </label>
          <button className="btn btn-primary" disabled={busy || !email.trim()}>
            {busy ? 'Mandando…' : 'Mandarme el código'}
          </button>
          {editing && (
            <button type="button" className="link-btn" onClick={cancel}>
              Cancelar
            </button>
          )}
        </form>
      )}
      {msg && <p className="muted small">{msg}</p>}
    </section>
  )
}

// ---------- Google ----------
function GoogleLink({ auth }) {
  const [error, setError] = useState('')
  return (
    <section className="settings-block">
      <h3>Google</h3>
      {auth.google ? (
        <p className="google-linked">
          <GoogleLogo size={18} />
          <span>
            {auth.password ? 'Vinculada' : 'Entrás con Google'}
            {auth.googleEmail ? `: ${auth.googleEmail}` : ''}
          </span>
        </p>
      ) : (
        <>
          <p className="muted small">
            Vinculá tu cuenta de Google para entrar con un toque, sin escribir usuario ni contraseña. Tu nivel, amigos y
            partidas siguen siendo los mismos.
          </p>
          <GoogleButton onClick={api.linkGoogle} onError={setError}>
            Vincular con Google
          </GoogleButton>
          {error && <p className="form-error">{error}</p>}
        </>
      )}
    </section>
  )
}

// ---------- Contraseña ----------
function Password({ profile }) {
  const [form, setForm] = useState({ current: '', next: '', repeat: '' })
  const [done, setDone] = useState(false) // cartel de "listo" después de cambiarla
  const { busy, msg, run, setMsg } = useSaving()
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const submit = (e) => {
    e.preventDefault()
    setDone(false)
    if (form.next !== form.repeat) return setMsg('Las dos contraseñas nuevas no coinciden.')
    run(async () => {
      await api.changePassword(profile.username, form.current, form.next)
      setForm({ current: '', next: '', repeat: '' })
      setDone(true)
    })
  }
  return (
    <form className="settings-block" onSubmit={submit}>
      <h3>Contraseña</h3>
      {done && (
        <p className="form-ok" role="status">
          <Icon name="check" size={18} strokeWidth={2.6} />
          <span>
            <b>Listo, cambiaste tu contraseña.</b> La próxima vez entrá con la nueva. Si tenés el mail
            confirmado, te mandamos un aviso.
          </span>
        </p>
      )}
      <label className="field">
        <span>Contraseña actual</span>
        <input type="password" value={form.current} onChange={set('current')} autoComplete="current-password" />
      </label>
      <div className="field-row">
        <label className="field">
          <span>Nueva</span>
          <input type="password" value={form.next} onChange={set('next')} autoComplete="new-password" minLength={6} />
        </label>
        <label className="field">
          <span>Repetila</span>
          <input type="password" value={form.repeat} onChange={set('repeat')} autoComplete="new-password" minLength={6} />
        </label>
      </div>
      {msg && <p className="muted small">{msg}</p>}
      <button className="btn btn-ghost" disabled={busy || !form.current || form.next.length < 6 || !form.repeat}>
        {busy ? 'Cambiando…' : 'Cambiar contraseña'}
      </button>
    </form>
  )
}

// ---------- Privacidad ----------
function Privacy({ profile, settings, onSettings }) {
  const { busy, msg, run } = useSaving()
  const toggle = (k) => (v) => run(async () => onSettings(await api.saveSettings(profile.id, { [k]: v })))
  return (
    <section className="settings-block">
      <h3>Privacidad</h3>
      <Switch
        label="Perfil privado"
        hint="Tus estadísticas (partidas, ganadas, perdidas, racha) y tu nacionalidad solo las ven tus amigos. Tu nombre, foto y nivel se siguen viendo."
        checked={settings.private_profile}
        disabled={busy}
        onChange={toggle('private_profile')}
      />
      {msg && <p className="form-error">{msg}</p>}
    </section>
  )
}

// ---------- Notificaciones ----------
const STATUS_TEXT = {
  'need-install': 'En iPhone, las notificaciones solo funcionan con la app instalada. Instalala (más abajo) y activalas desde ahí.',
  unsupported: 'Este navegador no permite notificaciones.',
  'no-sw': 'Las notificaciones se activan desde la app publicada (en esta versión de prueba no están).',
  denied: 'Bloqueaste las notificaciones para esta página. Habilitalas en los ajustes del navegador y volvé acá.',
}

function Notifications({ profile, settings, onSettings }) {
  const [status, setStatus] = useState('loading')
  const [isAdmin, setIsAdmin] = useState(false)
  useEffect(() => {
    api.isAdmin().then(setIsAdmin).catch(() => {})
  }, [profile.id])
  const { busy, msg, run, setMsg } = useSaving()
  const refresh = () => pushStatus().then(setStatus).catch(() => setStatus('unsupported'))
  useEffect(() => {
    refresh()
  }, [])
  const toggleDevice = (on) =>
    run(async () => {
      if (on) await enablePush()
      else await disablePush()
      await refresh()
    }, on ? 'Notificaciones activadas en este celular.' : 'Notificaciones desactivadas en este celular.')
  const toggle = (k) => (v) => run(async () => onSettings(await api.saveSettings(profile.id, { [k]: v })))
  const usable = status === 'on' || status === 'off'
  return (
    <section className="settings-block">
      <h3>Notificaciones</h3>
      {status === 'loading' ? (
        <p className="muted small">Revisando…</p>
      ) : usable ? (
        <Switch
          label={platform() === 'desktop' ? 'Avisos en esta compu' : 'Avisos en este celular'}
          hint="Te avisamos aunque tengas la app cerrada."
          checked={status === 'on'}
          disabled={busy}
          onChange={toggleDevice}
        />
      ) : (
        <p className="muted small">{STATUS_TEXT[status]}</p>
      )}
      <Switch
        label="Invitaciones a jugar"
        hint="Cuando te invitan a una mesa, te eligen de compañero o arranca una partida tuya."
        checked={settings.notify_invites}
        disabled={busy}
        onChange={toggle('notify_invites')}
      />
      <Switch
        label="Pedidos de amistad"
        checked={settings.notify_friends}
        disabled={busy}
        onChange={toggle('notify_friends')}
      />
      <Switch
        label="Te toca jugar"
        hint="Si en una partida online te toca y tenés la app cerrada o en segundo plano."
        checked={settings.notify_turn !== false}
        disabled={busy}
        onChange={toggle('notify_turn')}
      />
      <Switch
        label="Novedades del Trucazo"
        hint="Avisos generales: torneos, cosas nuevas en la app."
        checked={settings.notify_news !== false}
        disabled={busy}
        onChange={toggle('notify_news')}
      />
      {isAdmin && (
        <Switch
          label="Nuevos registros"
          hint="Solo para administradores: cuando alguien se crea una cuenta."
          checked={settings.notify_signups !== false}
          disabled={busy}
          onChange={toggle('notify_signups')}
        />
      )}
      {status === 'on' && (
        <button
          className="btn btn-ghost btn-small"
          disabled={busy}
          onClick={() =>
            run(async () => {
              const r = await api.pushTest()
              if (r && r.configured === false) throw new Error('El servidor todavía no tiene configurado el envío de avisos.')
            }, 'Te mandamos una notificación de prueba.')
          }
        >
          Probar una notificación
        </button>
      )}
      {msg && <p className="muted small">{msg}</p>}
      {status === 'denied' && (
        <button className="btn btn-ghost btn-small" onClick={() => (setMsg(''), refresh())}>
          Ya las habilité
        </button>
      )}
    </section>
  )
}

/** Biografía y redes: aparecen en tu perfil (lo ve todo el mundo). */
function ProfileSettings({ profile, onProfile }) {
  const fromProfile = (p) => ({ bio: p.truco_bio ?? '', ...Object.fromEntries(NETWORKS.map((n) => [n.id, p.truco_links?.[n.id] ?? ''])) })
  const [form, setForm] = useState(() => fromProfile(profile))
  const { busy, msg, run, setMsg } = useSaving()
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const changed = JSON.stringify(form) !== JSON.stringify(fromProfile(profile))
  const submit = (e) => {
    e.preventDefault()
    const links = {}
    for (const n of NETWORKS) {
      const r = cleanLink(n, form[n.id])
      if (r.error) return setMsg(r.error)
      if (r.value) links[n.id] = r.value
    }
    run(async () => {
      const p = await api.updateMyBio(profile.id, { bio: form.bio.trim().slice(0, BIO_MAX), links })
      onProfile(p)
      setForm(fromProfile(p))
    }, 'Perfil guardado.')
  }
  return (
    <form className="settings-block" onSubmit={submit}>
      <h3>Tu perfil</h3>
      <p className="muted small">Lo que pongas acá aparece en tu perfil y lo ve cualquier jugador.</p>
      <label className="field">
        <span>
          Sobre vos <span className="muted small">({form.bio.length}/{BIO_MAX})</span>
        </span>
        <textarea value={form.bio} onChange={set('bio')} maxLength={BIO_MAX} rows={3} placeholder="Ej.: Juego desde los 10 años. Siempre con flor." />
      </label>
      <h3 className="settings-sub">Tus redes</h3>
      {NETWORKS.map((n) => (
        <label key={n.id} className="field">
          <span className="field-label-icon">
            <Icon name={n.icon} size={16} strokeWidth={2} /> {n.label}
          </span>
          <input
            value={form[n.id]}
            onChange={set(n.id)}
            placeholder={n.placeholder}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck="false"
            inputMode={n.id === 'web' ? 'url' : 'text'}
            maxLength={200}
          />
        </label>
      ))}
      {msg && <p className="muted small">{msg}</p>}
      {changed && (
        <button className="btn btn-primary" disabled={busy}>
          {busy ? 'Guardando…' : 'Guardar'}
        </button>
      )}
    </form>
  )
}

/** Música y voces. Prender o apagar se guarda en este celular; tu voz, en tu cuenta (la escuchan todos). */
function SoundSettings({ profile, onProfile }) {
  const [music, setMusic] = useMusicEnabled()
  const [voices, setVoices] = useVoicesEnabled()
  const { busy, msg, run } = useSaving()
  const mine = voiceOf(profile)
  const choose = (v) =>
    run(async () => {
      onProfile(await api.setMyVoice(profile.id, v))
      speak(v, { type: 'call', call: 'truco' })
    })
  return (
    <section className="settings-block">
      <h3>Sonido</h3>
      <Switch label="Música de fondo" hint="Folclore en el inicio y en las salas de espera. En la partida no suena." checked={music} onChange={setMusic} />
      <Switch label="Voces en la mesa" hint="Se escucha cuando alguien canta truco, envido, quiero…" checked={voices} onChange={setVoices} />
      <div className="field">
        <span>Tu voz en la mesa</span>
        <div className="segmented voice-picker" role="radiogroup" aria-label="Tu voz en la mesa">
          {VOICES.map(([id, name]) => (
            <button key={id} role="radio" aria-checked={mine === id} aria-selected={mine === id} disabled={busy} onClick={() => choose(id)}>
              {name}
            </button>
          ))}
        </div>
        <span className="muted small">La escuchan todos los de la mesa cuando cantás. Tocala para escucharla.</span>
      </div>
      {msg && <p className="muted small">{msg}</p>}
    </section>
  )
}

// ---------- Reportar un error ----------
/** Datos del dispositivo que ayudan a reproducir el error (no incluye nada personal). */
function reportContext() {
  return {
    userAgent: navigator.userAgent,
    screen: `${window.innerWidth}x${window.innerHeight}`,
    installed: window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true,
    url: location.href,
    lang: navigator.language,
  }
}

function ReportBug() {
  const [text, setText] = useState('')
  const { busy, msg, run, setMsg } = useSaving()
  const [sent, setSent] = useState(false)
  const ready = text.trim().length >= 3
  const send = (e) => {
    e.preventDefault()
    run(async () => {
      await api.sendReport(text, reportContext())
      setText('')
      setSent(true)
    }, '¡Gracias! Nos llegó tu reporte y lo vamos a revisar.')
  }
  return (
    <form className="settings-block" onSubmit={send}>
      <h3>Reportar un error</h3>
      <p className="muted small">
        ¿Algo no anduvo bien? Contanos qué pasó y qué estabas haciendo (por ejemplo: "en una partida online, al cantar envido se trabó la
        pantalla"). Junto con tu mensaje nos llega el tipo de celular o navegador, para poder encontrarlo.
      </p>
      <label className="field">
        <span>¿Qué pasó?</span>
        <textarea
          value={text}
          onChange={(e) => (setText(e.target.value), sent && (setSent(false), setMsg('')))}
          rows={5}
          maxLength={2000}
          placeholder="Contanos el error…"
        />
      </label>
      {msg && <p className={sent ? 'muted small' : 'form-error'}>{msg}</p>}
      <button className="btn btn-primary" disabled={!ready || busy}>
        {busy ? 'Mandando…' : 'Mandar reporte'}
      </button>
    </form>
  )
}

/** Configuración completa de la cuenta. */
const TABS = [
  ['perfil', 'user', 'Perfil'],
  ['cuenta', 'gear', 'Cuenta'],
  ['privacidad', 'lock', 'Privacidad'],
  ['avisos', 'bell', 'Avisos'],
  ['app', 'install', 'App'],
  ['ayuda', 'bug', 'Ayuda'],
]
const TAB_KEY = 'truco.settingsTab'

export default function Settings({ profile, onProfile, onBack }) {
  const [settings, setSettings] = useState(null)
  const [auth, setAuth] = useState(null) // cómo entra: contraseña, Google o los dos
  const [error, setError] = useState('')
  const [tab, setTabState] = useState(() => {
    try {
      const t = localStorage.getItem(TAB_KEY)
      return TABS.some(([id]) => id === t) ? t : 'cuenta'
    } catch {
      return 'cuenta'
    }
  })
  const setTab = (t) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      /* sin storage */
    }
  }
  useEffect(() => {
    let alive = true
    api
      .getSettings(profile.id)
      .then((s) => alive && setSettings(s))
      .catch((e) => alive && setError(e.message))
    api
      .authInfo()
      .then((a) => alive && setAuth(a))
      .catch(() => alive && setAuth({ password: true, google: false }))
    return () => {
      alive = false
    }
  }, [profile.id])
  const onSettings = (s) => setSettings((prev) => ({ ...prev, ...s }))

  return (
    <main className="settings">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <h2 className="page-title">Configuración</h2>
      <nav className="settings-tabs" role="tablist" aria-label="Secciones de la configuración">
        {TABS.map(([id, icon, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
            <Icon name={icon} size={22} strokeWidth={1.9} />
            {label}
          </button>
        ))}
      </nav>
      {error && <p className="form-error">{error}</p>}
      {!settings ? (
        !error && <p className="muted">Cargando…</p>
      ) : (
        <div className="settings-panel" role="tabpanel" key={tab}>
          {tab === 'perfil' && <ProfileSettings profile={profile} onProfile={onProfile} />}
          {tab === 'cuenta' && (
            <>
              <PersonalData profile={profile} settings={settings} onProfile={onProfile} onSettings={onSettings} />
              {auth && <GoogleLink auth={auth} />}
              {auth?.password !== false && <MyEmail userId={profile.id} />}
              {auth?.password !== false && <Password profile={profile} />}
              <section className="settings-block">
                <h3>Sesión</h3>
                <button className="btn btn-ghost" onClick={() => api.signOut()}>
                  Cerrar sesión
                </button>
              </section>
            </>
          )}
          {tab === 'privacidad' && <Privacy profile={profile} settings={settings} onSettings={onSettings} />}
          {tab === 'avisos' && <Notifications profile={profile} settings={settings} onSettings={onSettings} />}
          {tab === 'ayuda' && <ReportBug />}
          {tab === 'app' && <SoundSettings profile={profile} onProfile={onProfile} />}
          {tab === 'app' && (
            <section className="settings-block">
              <h3>Instalar la app</h3>
              <p className="muted small">
                Instalada se abre a pantalla completa con su ícono, anda sin conexión contra la compu y te llegan los avisos.
              </p>
              <InstallGuide />
            </section>
          )}
        </div>
      )}
    </main>
  )
}
