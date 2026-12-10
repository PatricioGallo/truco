import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { displayName } from '../api/shared.js'
import { levelOf } from '../server/ranking.js'
import Avatar from './Avatar.jsx'
import Icon from './Icon.jsx'
import { GoogleLogo } from './GoogleButton.jsx'
import { GIFTABLE, giftText } from '../gifts.js'

// ---------- Formatos ----------
const fmtDate = (iso) =>
  iso ? new Date(iso).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '—'
const fmtDateTime = (iso) =>
  iso
    ? new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—'
function ago(iso) {
  if (!iso) return 'nunca'
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 90) return 'recién'
  if (s < 3600) return `hace ${Math.round(s / 60)} min`
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`
  const d = Math.round(s / 86400)
  return d === 1 ? 'ayer' : d < 30 ? `hace ${d} días` : fmtDate(iso)
}
function duration(sec) {
  const m = Math.round((sec ?? 0) / 60)
  if (m < 1) return '0 min'
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  return `${h} h ${m % 60 ? `${m % 60} min` : ''}`.trim()
}
const num = (n) => (n ?? 0).toLocaleString('es-AR')

/** Cartel de "¿Estás seguro?" */
function Confirm({ title, children, confirmLabel, busy, error, onCancel, onConfirm }) {
  // Fuera del panel (que tiene su propia capa) para que tape toda la pantalla
  return createPortal(
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel}>
      <div className="sheet" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>{title}</h2>
        {children}
        {error && <p className="form-error">{error}</p>}
        <div className="sheet-actions">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Cancelar
          </button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy ? 'Borrando…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}

// =============== Usuarios ===============
const lastIn = (u) => Math.max(new Date(u.last_seen_at ?? 0).getTime(), new Date(u.last_sign_in_at ?? 0).getTime())
const PAGE = 50 // filas que se muestran de a una tanda

// Columnas de la tabla: cómo se ordena cada una y hacia dónde arranca
const COLUMNS = [
  { key: 'name', label: 'Usuario', dir: 1, get: (u) => displayName(u).toLowerCase() },
  { key: 'email', label: 'Mail', dir: 1, get: (u) => u.email ?? '\uffff' },
  { key: 'created', label: 'Registro', dir: -1, get: (u) => new Date(u.created_at).getTime() },
  { key: 'seen', label: 'Último ingreso', dir: -1, get: lastIn },
  { key: 'played', label: 'Jugado', dir: -1, get: (u) => u.play_seconds ?? 0 },
  { key: 'rank', label: 'Ranking', dir: 1, get: (u) => (u.rank_pos ? u.rank_pos : Number.MAX_SAFE_INTEGER) },
  { key: 'games', label: 'Partidas', dir: -1, get: (u) => u.games ?? 0 },
]

function UsersTab({ profile, onOpenPlayer, onGift }) {
  const [users, setUsers] = useState(null)
  const [error, setError] = useState('')
  const [q, setQ] = useState('')
  const [sort, setSort] = useState({ key: 'seen', dir: -1 })
  const [limit, setLimit] = useState(PAGE)
  const [toDelete, setToDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const [bots, setBots] = useState(() => new Set())
  const [showBots, setShowBots] = useState(false)
  const load = useCallback(() => {
    api
      .adminUsers()
      .then(setUsers)
      .catch((e) => setError(e.message))
    api
      .adminBotIds()
      .then((ids) => setBots(new Set(ids)))
      .catch(() => {})
  }, [])
  useEffect(load, [load])

  const list = useMemo(() => {
    if (!users) return []
    const t = q.trim().toLowerCase()
    const base = showBots ? users : users.filter((u) => !bots.has(u.id))
    const f = t
      ? base.filter((u) =>
          [u.username, u.first_name, u.last_name, u.email].some((x) => (x ?? '').toLowerCase().includes(t))
        )
      : base
    const col = COLUMNS.find((c) => c.key === sort.key)
    return [...f].sort((a, b) => {
      const x = col.get(a)
      const y = col.get(b)
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir
    })
  }, [users, q, sort, bots, showBots])

  const sortBy = (c) => {
    setSort((s) => (s.key === c.key ? { key: c.key, dir: -s.dir } : { key: c.key, dir: c.dir }))
    setLimit(PAGE)
  }

  const remove = async () => {
    setDeleting(true)
    setDeleteError('')
    try {
      await api.adminDeleteUser(toDelete.id)
      setUsers((us) => us.filter((u) => u.id !== toDelete.id))
      setToDelete(null)
    } catch (e) {
      setDeleteError(e.message)
    } finally {
      setDeleting(false)
    }
  }

  if (error) return <p className="form-error">{error}</p>
  if (!users) return <p className="muted">Cargando usuarios…</p>

  const shown = list.slice(0, limit)

  return (
    <>
      <label className="search">
        <span className="search-icon" aria-hidden="true">
          <Icon name="search" size={20} strokeWidth={2} />
        </span>
        <input
          type="search"
          value={q}
          onChange={(e) => (setQ(e.target.value), setLimit(PAGE))}
          placeholder="Buscar por nombre, usuario o mail"
          aria-label="Buscar usuarios"
        />
      </label>
      <label className="toggle admin-bots-toggle">
        <input type="checkbox" checked={showBots} onChange={(e) => (setShowBots(e.target.checked), setLimit(PAGE))} />
        <span>Mostrar jugadores de la casa ({bots.size})</span>
      </label>
      <p className="muted small admin-count">
        {num(list.length)} {showBots ? 'cuentas' : 'personas registradas'}
        <span> · Tocá una columna para ordenar</span>
      </p>

      <div className="users-table-wrap">
        <table className="users-table">
          <thead>
            <tr>
              {COLUMNS.map((c) => (
                <th
                  key={c.key}
                  aria-sort={sort.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}
                >
                  <button onClick={() => sortBy(c)}>
                    {c.label}
                    <span className="sort-arrow" aria-hidden="true">
                      {sort.key === c.key ? (sort.dir === 1 ? '▲' : '▼') : ''}
                    </span>
                  </button>
                </th>
              ))}
              <th className="col-actions">
                <span className="sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((u) => {
              const google = u.providers?.includes('google')
              const lv = u.games ? levelOf(u.points) : null
              const last = lastIn(u)
              return (
                <tr key={u.id}>
                  <td className="col-user">
                    <button className="user-cell" onClick={() => onOpenPlayer(u.id)} title="Ver perfil">
                      <Avatar profile={u} size={30} />
                      <span>
                        <b>
                          {displayName(u)}
                          {u.is_admin && <span className="tag tag-gold">Admin</span>}
                          {bots.has(u.id) && <span className="tag tag-bot">Casa</span>}
                        </b>
                        <span className="muted">
                          @{u.username}
                          {google && (
                            <span className="admin-provider" title="Entra con Google">
                              {' '}
                              · <GoogleLogo size={11} />
                            </span>
                          )}
                        </span>
                      </span>
                    </button>
                  </td>
                  <td className="col-email">
                    {u.email ? (
                      <>
                        <span>{u.email}</span>
                        <span className={`email-mini ${u.email_verified ? 'is-ok' : ''}`}>
                          {u.email_verified ? 'Confirmado' : 'Sin confirmar'}
                        </span>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{fmtDate(u.created_at)}</td>
                  <td title={last ? fmtDateTime(new Date(last).toISOString()) : ''}>
                    {ago(last ? new Date(last).toISOString() : null)}
                  </td>
                  <td>{duration(u.play_seconds)}</td>
                  <td>
                    {u.rank_pos ? (
                      <>
                        <b>#{u.rank_pos}</b> <span className="muted">· {u.points} pts</span>
                        <span className="muted block">{lv.card.name}</span>
                      </>
                    ) : (
                      <span className="muted">—</span>
                    )}
                  </td>
                  <td>{u.games ? `${u.games} (${u.wins} G)` : '0'}</td>
                  <td className="col-actions">
                    {!bots.has(u.id) && (
                      <button
                        className="icon-btn"
                        onClick={() => onGift(u)}
                        aria-label={`Hacerle un regalo a ${displayName(u)}`}
                        title="Regalar"
                      >
                        <Icon name="gift" size={18} strokeWidth={2} />
                      </button>
                    )}
                    {u.id !== profile.id && !u.is_admin && (
                      <button
                        className="icon-btn danger"
                        onClick={() => (setToDelete(u), setDeleteError(''))}
                        aria-label={`Eliminar a ${displayName(u)}`}
                        title="Eliminar"
                      >
                        <Icon name="trash" size={18} strokeWidth={2} />
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {list.length === 0 && <p className="muted center users-empty">No hay usuarios que coincidan con la búsqueda.</p>}
      </div>

      {list.length > limit && (
        <button className="btn btn-ghost" onClick={() => setLimit((l) => l + PAGE)}>
          Mostrar {Math.min(PAGE, list.length - limit)} más ({num(list.length - limit)} restantes)
        </button>
      )}

      {toDelete && (
        <Confirm
          title="¿Seguro que querés eliminarlo?"
          confirmLabel="Sí, eliminar"
          busy={deleting}
          error={deleteError}
          onCancel={() => setToDelete(null)}
          onConfirm={remove}
        >
          <p>
            Vas a eliminar la cuenta de <b>{displayName(toDelete)}</b> (@{toDelete.username}).
          </p>
          <ul className="admin-warn">
            <li>Se borran su perfil, mail, puntos, ranking, amigos y partidas.</li>
            <li>La cuenta es compartida con los otros juegos: también pierde esos datos.</li>
            <li>
              <b>No se puede deshacer.</b>
            </li>
          </ul>
        </Confirm>
      )}
    </>
  )
}

// =============== Estadísticas ===============
function Tile({ label, value, hint, live }) {
  return (
    <div className={`stat-tile ${live ? 'is-live' : ''}`}>
      <span className="stat-label">
        {live && <i className="live-dot" aria-hidden="true" />}
        {label}
      </span>
      <b className="stat-value">{value}</b>
      {hint && <span className="stat-hint">{hint}</span>}
    </div>
  )
}

const DEVICE_NAMES = { android: 'Android', ios: 'iPhone / iPad', desktop: 'Compu', otro: 'Otro' }

function VisitsChart({ days }) {
  const max = Math.max(1, ...days.map((d) => d.visits))
  const total = days.reduce((s, d) => s + d.visits, 0)
  return (
    <figure className="visits-chart">
      <figcaption>
        <b>Visitas por día</b>
        <span className="muted small">Últimos 30 días · {num(total)} en total</span>
      </figcaption>
      <div className="visits-bars" role="img" aria-label={`Visitas de los últimos 30 días: ${days.map((d) => d.visits).join(', ')}`}>
        {days.map((d) => {
          const date = new Date(d.day + 'T12:00:00')
          return (
            <span
              key={d.day}
              className="visits-bar"
              title={`${date.toLocaleDateString('es-AR', { weekday: 'short', day: 'numeric', month: 'short' })}: ${d.visits} visitas, ${d.signups} registros`}
            >
              <i style={{ height: `${(d.visits / max) * 100}%` }} />
              {d.signups > 0 && <em aria-hidden="true" />}
            </span>
          )
        })}
      </div>
      <div className="visits-axis muted small">
        <span>{new Date(days[0].day + 'T12:00:00').toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })}</span>
        <span>
          <em className="signup-dot" aria-hidden="true" /> día con registros
        </span>
        <span>Hoy</span>
      </div>
    </figure>
  )
}

function StatsTab() {
  const [s, setS] = useState(null)
  const [error, setError] = useState('')
  const [at, setAt] = useState(null)
  const load = useCallback(() => {
    api
      .adminStats()
      .then((x) => (setS(x), setAt(new Date()), setError('')))
      .catch((e) => setError(e.message))
  }, [])
  useEffect(() => {
    load()
    const t = setInterval(load, 30000)
    return () => clearInterval(t)
  }, [load])

  if (error && !s) return <p className="form-error">{error}</p>
  if (!s) return <p className="muted">Cargando estadísticas…</p>
  const devices = Object.entries(s.devices ?? {}).sort((a, b) => b[1] - a[1])
  const devTotal = devices.reduce((n, [, v]) => n + v, 0) || 1

  return (
    <>
      <div className="admin-refresh">
        <span className="muted small">Se actualiza solo · {at?.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' })}</span>
        <button className="link-btn" onClick={load}>
          Actualizar
        </button>
      </div>

      <section className="stat-group">
        <h3>Ahora</h3>
        <div className="stat-grid">
          <Tile live label="En la app" value={num(s.online_now)} hint={`${num(s.online_users)} con sesión`} />
          <Tile live label="Jugando" value={num(s.playing_now)} hint="contra la compu u online" />
          <Tile label="Mesas en juego" value={num(s.rooms_playing)} hint={`${num(s.rooms_waiting)} esperando gente`} />
        </div>
      </section>

      <section className="stat-group">
        <h3>Usuarios</h3>
        <div className="stat-grid">
          <Tile label="Registrados" value={num(s.users_total)} />
          <Tile label="Nuevos hoy" value={num(s.users_today)} />
          <Tile label="Últimos 7 días" value={num(s.users_week)} />
          <Tile label="Este mes" value={num(s.users_month)} />
          <Tile label="Con Google" value={num(s.users_google)} />
          <Tile label="Mail confirmado" value={num(s.users_with_email)} />
        </div>
      </section>

      <section className="stat-group">
        <h3>Visitas</h3>
        <div className="stat-grid">
          <Tile label="Hoy" value={num(s.visits_today)} hint={`${num(s.visitors_today)} personas`} />
          <Tile label="Ayer" value={num(s.visits_yesterday)} />
          <Tile label="Este mes" value={num(s.visits_month)} hint={`${num(s.visitors_month)} personas`} />
          <Tile label="Activos hoy" value={num(s.active_users_today)} hint="usuarios con sesión" />
          <Tile label="Activos este mes" value={num(s.active_users_month)} />
          <Tile label="Total histórico" value={num(s.visits_total)} />
        </div>
        {s.by_day?.length > 0 && <VisitsChart days={s.by_day} />}
      </section>

      <section className="stat-group">
        <h3>Página de entrada y prueba sin cuenta</h3>
        <p className="muted small">
          Personas que llegaron sin sesión a la página de entrada y cuántas probaron la partida contra la máquina sin
          registrarse.
        </p>
        <div className="stat-grid">
          <Tile label="Vieron la entrada hoy" value={num(s.landing_today)} hint={`${num(s.landing_month)} este mes`} />
          <Tile label="Probaron hoy" value={num(s.demo_today)} hint={`${num(s.demo_month)} este mes`} />
          <Tile
            label="Probaron / vieron"
            value={`${s.landing_month ? Math.round((100 * (s.demo_month ?? 0)) / s.landing_month) : 0}%`}
            hint="este mes"
          />
          <Tile label="Partidas de prueba" value={num(s.demo_games_month)} hint={`${num(s.demo_finished_month)} terminadas, este mes`} />
          <Tile label="Entraron o se registraron" value={num(s.landing_signed_month)} hint="de los que vieron la entrada, este mes" />
          <Tile label="Después de probar" value={num(s.demo_signup_month)} hint="tocaron Registrarme o entraron, este mes" />
          <Tile label="Total histórico" value={num(s.landing_total)} hint={`${num(s.demo_total)} probaron`} />
        </div>
      </section>

      <section className="stat-group">
        <h3>Uso</h3>
        <div className="stat-grid">
          <Tile label="Horas jugadas" value={num(s.play_hours_month)} hint="este mes" />
          <Tile label="Minutos por visita" value={num(s.avg_minutes_visit)} hint="promedio, 30 días" />
          <Tile label="Con la app instalada" value={`${num(s.installed_share)}%`} hint="de las visitas" />
          <Tile label="Partidas online hoy" value={num(s.online_games_today)} hint={`${num(s.online_games_total)} en total`} />
        </div>
      </section>

      <section className="stat-group">
        <h3>¿De dónde vienen?</h3>
        <p className="muted small">
          Últimos 30 días. Para medir una publicidad, usá links con <code>?utm_source=instagram&amp;utm_campaign=nombre</code>.
        </p>
        {s.sources?.length ? (
          <table className="admin-table">
            <thead>
              <tr>
                <th>Origen</th>
                <th>Visitas</th>
                <th>Con sesión</th>
              </tr>
            </thead>
            <tbody>
              {s.sources.map((x) => (
                <tr key={`${x.source}-${x.campaign ?? ''}`}>
                  <td>
                    {x.source}
                    {x.campaign && <span className="muted small"> · {x.campaign}</span>}
                  </td>
                  <td>{num(x.visits)}</td>
                  <td>{num(x.signed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted small">Todavía no hay visitas registradas.</p>
        )}
        {devices.length > 0 && (
          <ul className="device-bars">
            {devices.map(([k, v]) => (
              <li key={k}>
                <span>{DEVICE_NAMES[k] ?? k}</span>
                <span className="device-track">
                  <i style={{ width: `${(v / devTotal) * 100}%` }} />
                </span>
                <b>{Math.round((v / devTotal) * 100)}%</b>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="stat-group">
        <h3>Últimas visitas</h3>
        {s.recent?.length ? (
          <ul className="recent-visits">
            {s.recent.map((v, i) => (
              <li key={i}>
                <b>{v.name ? `${v.name} (@${v.user})` : 'Sin sesión'}</b>
                <span className="muted small">
                  {ago(v.at)} · {DEVICE_NAMES[v.device] ?? 'Otro'} · {v.minutes} min
                  {v.source ? ` · desde ${v.source}` : ''}
                  {v.demo > 0 ? ` · probó ${v.demo === 1 ? '1 partida' : `${v.demo} partidas`} sin cuenta` : ''}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">Todavía no hay visitas registradas.</p>
        )}
      </section>
    </>
  )
}

// =============== Tareas ===============
const STATUSES = [
  ['pendiente', 'Pendiente'],
  ['en_curso', 'En curso'],
  ['finalizado', 'Finalizado'],
]
const KINDS = [
  ['tarea', 'Tarea'],
  ['issue', 'Issue / error'],
  ['mejora', 'Mejora'],
]
const PRIORITIES = [
  ['baja', 'Baja'],
  ['media', 'Media'],
  ['alta', 'Alta'],
  ['urgente', 'Urgente'],
]
const label = (list, v) => list.find(([k]) => k === v)?.[1] ?? v
const EMPTY_TASK = { title: '', description: '', kind: 'tarea', priority: 'media', status: 'pendiente', assigned_to: '' }

function TaskSheet({ task, admins, onClose, onSaved, onDeleted }) {
  const [form, setForm] = useState(() => ({ ...EMPTY_TASK, ...task, assigned_to: task?.assigned_to ?? '' }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const save = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      onSaved(await api.saveTask(form))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  const remove = async () => {
    setBusy(true)
    try {
      await api.deleteTask(task.id)
      onDeleted(task.id)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return createPortal(
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <form className="sheet task-sheet" onSubmit={save} onClick={(e) => e.stopPropagation()}>
        <h2>{task?.id ? `Tarea #${task.id}` : 'Nueva tarea'}</h2>
        <label className="field">
          <span>Título</span>
          <input value={form.title} onChange={set('title')} maxLength={200} required autoFocus={!task?.id} />
        </label>
        <label className="field">
          <span>Descripción</span>
          <textarea value={form.description ?? ''} onChange={set('description')} rows={4} maxLength={5000} />
        </label>
        <div className="field-row">
          <label className="field">
            <span>Tipo</span>
            <select value={form.kind} onChange={set('kind')}>
              {KINDS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Prioridad</span>
            <select value={form.priority} onChange={set('priority')}>
              {PRIORITIES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="field-row">
          <label className="field">
            <span>Estado</span>
            <select value={form.status} onChange={set('status')}>
              {STATUSES.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Asignada a</span>
            <select value={form.assigned_to ?? ''} onChange={set('assigned_to')}>
              <option value="">Sin asignar</option>
              {admins.map((a) => (
                <option key={a.id} value={a.id}>
                  {displayName(a)}
                </option>
              ))}
            </select>
          </label>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="btn btn-primary" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar'}
          </button>
        </div>
        {task?.id &&
          (confirmDelete ? (
            <div className="task-delete-confirm">
              <p>¿Seguro que querés borrar esta tarea? No se puede deshacer.</p>
              <div className="sheet-actions">
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmDelete(false)}>
                  No
                </button>
                <button type="button" className="btn btn-danger btn-small" onClick={remove} disabled={busy}>
                  Sí, borrar
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="link-btn task-delete" onClick={() => setConfirmDelete(true)}>
              Borrar tarea
            </button>
          ))}
      </form>
    </div>,
    document.body
  )
}

function TasksTab() {
  const [tasks, setTasks] = useState(null)
  const [admins, setAdmins] = useState([])
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('abiertas')
  const [editing, setEditing] = useState(null) // tarea o {} para nueva

  useEffect(() => {
    api
      .listTasks()
      .then(setTasks)
      .catch((e) => setError(e.message))
    api
      .adminList()
      .then(setAdmins)
      .catch(() => {})
  }, [])

  const who = (id) => {
    if (!id) return null
    const a = admins.find((x) => x.id === id)
    return a ? displayName(a) : 'Alguien'
  }
  const counts = useMemo(() => {
    const c = { abiertas: 0, pendiente: 0, en_curso: 0, finalizado: 0, todas: tasks?.length ?? 0 }
    for (const t of tasks ?? []) {
      c[t.status]++
      if (t.status !== 'finalizado') c.abiertas++
    }
    return c
  }, [tasks])
  const PRIO_ORDER = { urgente: 0, alta: 1, media: 2, baja: 3 }
  const shown = useMemo(
    () =>
      (tasks ?? [])
        .filter((t) => filter === 'todas' || (filter === 'abiertas' ? t.status !== 'finalizado' : t.status === filter))
        .sort((a, b) =>
          a.status === 'finalizado' && b.status === 'finalizado'
            ? new Date(b.closed_at) - new Date(a.closed_at)
            : PRIO_ORDER[a.priority] - PRIO_ORDER[b.priority] || new Date(b.updated_at) - new Date(a.updated_at)
        ),
    [tasks, filter] // eslint-disable-line react-hooks/exhaustive-deps
  )

  const upsert = (t) => setTasks((ts) => [t, ...(ts ?? []).filter((x) => x.id !== t.id)])
  const quickStatus = async (t, status) => {
    try {
      upsert(await api.saveTask({ id: t.id, status }))
    } catch (e) {
      setError(e.message)
    }
  }

  if (!tasks) return error ? <p className="form-error">{error}</p> : <p className="muted">Cargando tareas…</p>

  return (
    <>
      <button className="btn btn-primary" onClick={() => setEditing({})}>
        <Icon name="plus" size={20} strokeWidth={2.4} /> Nueva tarea
      </button>
      <div className="task-filters" role="tablist" aria-label="Filtrar tareas">
        {[
          ['abiertas', 'Abiertas'],
          ...STATUSES,
          ['todas', 'Todas'],
        ].map(([v, l]) => (
          <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
            {l} <span>{counts[v]}</span>
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}

      {shown.length === 0 ? (
        <p className="muted center">{tasks.length ? 'No hay tareas con este filtro.' : 'Todavía no hay tareas. ¡Cargá la primera!'}</p>
      ) : (
        <ul className="task-list">
          {shown.map((t) => (
            <li key={t.id} className={`task-card is-${t.status}`}>
              <button className="task-main" onClick={() => setEditing(t)}>
                <span className="task-tags">
                  <span className={`task-kind kind-${t.kind}`}>{label(KINDS, t.kind)}</span>
                  <span className={`task-prio prio-${t.priority}`}>{label(PRIORITIES, t.priority)}</span>
                  <span className="muted small">#{t.id}</span>
                </span>
                <b className="task-title">{t.title}</b>
                {t.description && <span className="task-desc">{t.description}</span>}
                <span className="task-meta">
                  <span>
                    Creada por <b>{who(t.created_by) ?? '—'}</b> · {fmtDateTime(t.created_at)}
                  </span>
                  <span>
                    Asignada a <b>{who(t.assigned_to) ?? 'nadie'}</b>
                  </span>
                  {t.status === 'finalizado' && (
                    <span className="task-closed">
                      Cerrada por <b>{who(t.closed_by) ?? '—'}</b> · {fmtDateTime(t.closed_at)}
                    </span>
                  )}
                </span>
              </button>
              <div className="task-status" role="group" aria-label="Estado">
                {STATUSES.map(([v, l]) => (
                  <button key={v} aria-pressed={t.status === v} onClick={() => t.status !== v && quickStatus(t, v)}>
                    {l}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && (
        <TaskSheet
          task={editing.id ? editing : null}
          admins={admins}
          onClose={() => setEditing(null)}
          onSaved={(t) => (upsert(t), setEditing(null))}
          onDeleted={(id) => (setTasks((ts) => ts.filter((x) => x.id !== id)), setEditing(null))}
        />
      )}
    </>
  )
}

// =============== Reportes de errores ===============
/** Resumen corto del dispositivo: "Android · Chrome · app instalada · 412x915" */
function deviceText(c = {}) {
  const ua = c.userAgent ?? ''
  const os = /iPhone|iPad|iPod/.test(ua) ? 'iPhone' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : null
  const browser = /Edg\//.test(ua) ? 'Edge' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /FxiOS|Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : null
  return [os, browser, c.installed ? 'app instalada' : c.userAgent ? 'navegador' : null, c.screen].filter(Boolean).join(' · ')
}

const REPORT_FILTERS = [
  ['nuevo', 'Nuevos'],
  ['resuelto', 'Resueltos'],
  ['todos', 'Todos'],
]

function ReportsTab({ onOpenPlayer, onChange, live }) {
  const [reports, setReports] = useState(null)
  const [people, setPeople] = useState({})
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')
  const [filter, setFilter] = useState('nuevo')
  const [deleting, setDeleting] = useState(null)
  const [replying, setReplying] = useState(null) // id del reporte que se está respondiendo
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)

  useEffect(() => {
    api
      .listReports()
      .then(async (rs) => {
        setReports(rs)
        const ids = [...new Set(rs.map((r) => r.user_id).filter(Boolean))]
        const ps = await api.profilesByIds(ids).catch(() => [])
        setPeople(Object.fromEntries(ps.map((p) => [p.id, p])))
      })
      .catch((e) => setError(e.message))
  }, [live]) // llegó un reporte nuevo: se vuelve a cargar la lista

  const counts = useMemo(() => {
    const c = { nuevo: 0, resuelto: 0, todos: reports?.length ?? 0 }
    for (const r of reports ?? []) c[r.status]++
    return c
  }, [reports])
  const shown = (reports ?? []).filter((r) => filter === 'todos' || r.status === filter)
  const replace = (r) => setReports((rs) => rs.map((x) => (x.id === r.id ? r : x)))

  const toggle = async (r) => {
    setError('')
    try {
      replace(await api.setReportStatus(r.id, r.status === 'nuevo' ? 'resuelto' : 'nuevo'))
      onChange?.()
    } catch (e) {
      setError(e.message)
    }
  }
  const toTask = async (r) => {
    setError('')
    setMsg('')
    try {
      const who = r.user_id && people[r.user_id] ? displayName(people[r.user_id]) : 'un jugador'
      const first = r.message.split('\n')[0].trim()
      const t = await api.saveTask({
        title: first.length > 80 ? `${first.slice(0, 79)}…` : first,
        description: [
          r.message,
          '',
          `Reportado por ${who} el ${fmtDateTime(r.created_at)} (reporte #${r.id}).`,
          `Dispositivo: ${deviceText(r.context)}`,
        ].join('\n'),
        kind: 'issue',
      })
      setMsg(`Se creó la tarea #${t.id} en Tareas.`)
    } catch (e) {
      setError(e.message)
    }
  }
  const openReply = (r) => {
    setReplying(r.id)
    setDraft(r.reply ?? '')
    setError('')
    setMsg('')
  }
  const sendReply = async (r) => {
    setSending(true)
    setError('')
    try {
      replace(await api.replyReport(r.id, draft))
      onChange?.()
      setReplying(null)
      const p = people[r.user_id]
      setMsg(`Respuesta enviada${p ? ` a ${displayName(p)}` : ''}: le aparece cuando entra al Trucazo.`)
      // Si tiene las notificaciones prendidas, le llega un aviso al celular
      api.pushUser?.(r.user_id, 'Te respondimos', draft.trim().slice(0, 200)).catch(() => {})
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }
  const remove = async (r) => {
    setError('')
    try {
      await api.deleteReport(r.id)
      setReports((rs) => rs.filter((x) => x.id !== r.id))
      onChange?.()
      setDeleting(null)
    } catch (e) {
      setError(e.message)
    }
  }

  if (!reports) return error ? <p className="form-error">{error}</p> : <p className="muted">Cargando reportes…</p>

  return (
    <>
      <div className="task-filters" role="tablist" aria-label="Filtrar reportes">
        {REPORT_FILTERS.map(([v, l]) => (
          <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
            {l} <span>{counts[v]}</span>
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}
      {msg && <p className="muted small">{msg}</p>}

      {shown.length === 0 ? (
        <p className="muted center">{reports.length ? 'No hay reportes con este filtro.' : 'Todavía nadie reportó errores.'}</p>
      ) : (
        <ul className="task-list">
          {shown.map((r) => {
            const p = r.user_id ? people[r.user_id] : null
            return (
              <li key={r.id} className={`task-card report-card ${r.status === 'resuelto' ? 'is-finalizado' : ''}`}>
                <div className="task-main">
                  {p ? (
                    <button className="report-who" onClick={() => onOpenPlayer(p.id)} title="Ver perfil">
                      <Avatar profile={p} size={36} />
                      <span>
                        <b>{displayName(p)}</b>
                        <span className="muted small">
                          @{p.username} · {fmtDateTime(r.created_at)} ({ago(r.created_at)})
                        </span>
                      </span>
                    </button>
                  ) : (
                    <span className="report-who">
                      <Avatar profile={{ username: '?' }} size={36} />
                      <span>
                        <b>{r.user_id ? 'Jugador' : 'Cuenta borrada'}</b>
                        <span className="muted small">
                          {fmtDateTime(r.created_at)} ({ago(r.created_at)})
                        </span>
                      </span>
                    </span>
                  )}
                  <p className="report-msg">{r.message}</p>
                  {deviceText(r.context) && (
                    <span className="report-device" title={r.context?.userAgent}>
                      {deviceText(r.context)} · #{r.id}
                    </span>
                  )}
                  {r.reply && replying !== r.id && (
                    <div className="report-reply">
                      <span className="muted small">
                        Respondiste el {fmtDateTime(r.replied_at)} · {r.reply_seen_at ? 'ya la vio' : 'todavía no la vio'}
                      </span>
                      <p>{r.reply}</p>
                    </div>
                  )}
                  {replying === r.id && (
                    <div className="report-reply-form field">
                      <textarea
                        value={draft}
                        onChange={(e) => setDraft(e.target.value)}
                        maxLength={1000}
                        rows={4}
                        placeholder="Tu respuesta. Le aparece cuando entra al Trucazo."
                        autoFocus
                      />
                      <div className="report-reply-buttons">
                        <button className="btn btn-ghost" onClick={() => setReplying(null)} disabled={sending}>
                          Cancelar
                        </button>
                        <button className="btn btn-primary" onClick={() => sendReply(r)} disabled={sending || !draft.trim()}>
                          {sending ? 'Enviando…' : 'Enviar'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {deleting === r.id ? (
                  <div className="report-actions">
                    <button onClick={() => setDeleting(null)}>No</button>
                    <button className="is-danger" onClick={() => remove(r)}>
                      Sí, borrar
                    </button>
                    <span />
                  </div>
                ) : (
                  <div className="report-actions has-reply">
                    {r.user_id && <button onClick={() => openReply(r)}>{r.reply ? 'Responder otra vez' : 'Responder'}</button>}
                    <button onClick={() => toggle(r)}>{r.status === 'nuevo' ? 'Resuelto' : 'Reabrir'}</button>
                    <button onClick={() => toTask(r)}>Pasar a tarea</button>
                    <button className="is-danger" onClick={() => setDeleting(r.id)}>
                      Borrar
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

// =============== Mensajes de contacto ===============
function ContactTab({ onOpenPlayer, onChange, live }) {
  const [items, setItems] = useState(null)
  const [people, setPeople] = useState({})
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('nuevo')
  const [deleting, setDeleting] = useState(null)

  useEffect(() => {
    api
      .listContacts()
      .then(async (cs) => {
        setItems(cs)
        const ids = [...new Set(cs.map((c) => c.user_id).filter(Boolean))]
        const ps = await api.profilesByIds(ids).catch(() => [])
        setPeople(Object.fromEntries(ps.map((p) => [p.id, p])))
      })
      .catch((e) => setError(e.message))
  }, [live]) // llegó un mensaje nuevo: se vuelve a cargar la lista

  const counts = useMemo(() => {
    const c = { nuevo: 0, resuelto: 0, todos: items?.length ?? 0 }
    for (const x of items ?? []) c[x.status]++
    return c
  }, [items])
  const shown = (items ?? []).filter((x) => filter === 'todos' || x.status === filter)

  const toggle = async (c) => {
    setError('')
    try {
      const next = await api.setContactStatus(c.id, c.status === 'nuevo' ? 'resuelto' : 'nuevo')
      setItems((xs) => xs.map((x) => (x.id === c.id ? next : x)))
      onChange?.()
    } catch (e) {
      setError(e.message)
    }
  }
  const remove = async (c) => {
    setError('')
    try {
      await api.deleteContact(c.id)
      setItems((xs) => xs.filter((x) => x.id !== c.id))
      onChange?.()
      setDeleting(null)
    } catch (e) {
      setError(e.message)
    }
  }

  if (!items) return error ? <p className="form-error">{error}</p> : <p className="muted">Cargando mensajes…</p>

  return (
    <>
      <div className="task-filters" role="tablist" aria-label="Filtrar mensajes">
        {REPORT_FILTERS.map(([v, l]) => (
          <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
            {l} <span>{counts[v]}</span>
          </button>
        ))}
      </div>
      {error && <p className="form-error">{error}</p>}

      {shown.length === 0 ? (
        <p className="muted center">{items.length ? 'No hay mensajes con este filtro.' : 'Todavía nadie escribió.'}</p>
      ) : (
        <ul className="task-list">
          {shown.map((c) => {
            const p = c.user_id ? people[c.user_id] : null
            const subject = encodeURIComponent('Tu mensaje al Trucazo')
            return (
              <li key={c.id} className={`task-card report-card ${c.status === 'resuelto' ? 'is-finalizado' : ''}`}>
                <div className="task-main">
                  <span className="report-who">
                    <Avatar profile={p ?? { username: c.first_name }} size={36} />
                    <span>
                      <b>
                        {c.first_name} {c.last_name}
                      </b>
                      <span className="muted small">
                        <a href={`mailto:${c.email}?subject=${subject}`}>{c.email}</a> · {fmtDateTime(c.created_at)} ({ago(c.created_at)})
                      </span>
                      {p && (
                        <button className="link-btn contact-user" onClick={() => onOpenPlayer(p.id)}>
                          Tiene cuenta: @{p.username}
                        </button>
                      )}
                    </span>
                  </span>
                  <p className="report-msg">{c.message}</p>
                  <span className="report-device">{c.user_id ? 'Mandado con la sesión iniciada' : 'Mandado sin cuenta'} · #{c.id}</span>
                </div>
                {deleting === c.id ? (
                  <div className="report-actions">
                    <button onClick={() => setDeleting(null)}>No</button>
                    <button className="is-danger" onClick={() => remove(c)}>
                      Sí, borrar
                    </button>
                    <span />
                  </div>
                ) : (
                  <div className="report-actions">
                    <button onClick={() => toggle(c)}>{c.status === 'nuevo' ? 'Resuelto' : 'Reabrir'}</button>
                    <a className="report-action-link" href={`mailto:${c.email}?subject=${subject}`}>
                      Responder
                    </a>
                    <button className="is-danger" onClick={() => setDeleting(c.id)}>
                      Borrar
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}

// =============== Regalos ===============
const COIN_PRESETS = [50, 100, 250, 500, 1000]
const EMPTY_GIFT = { coins: '', item: '', qty: 1, message: '', notify: true }

/** Regalar trucoins, un ítem o consumibles a un jugador o a todos. */
function GiftsTab({ initialUser, onOpenPlayer }) {
  const [users, setUsers] = useState(null)
  const [bots, setBots] = useState(() => new Set())
  const [toAll, setToAll] = useState(false) // por las dudas, arranca en "a un jugador"
  const [user, setUser] = useState(initialUser ?? null)
  const [q, setQ] = useState('')
  const [form, setForm] = useState(EMPTY_GIFT)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const [history, setHistory] = useState(null)

  const loadHistory = useCallback(() => {
    api
      .adminGiftHistory(30)
      .then(setHistory)
      .catch(() => setHistory([]))
  }, [])
  useEffect(() => {
    api
      .adminUsers()
      .then(setUsers)
      .catch((e) => setError(e.message))
    api
      .adminBotIds()
      .then((ids) => setBots(new Set(ids)))
      .catch(() => {})
    loadHistory()
  }, [loadHistory])

  const people = useMemo(() => (users ?? []).filter((u) => !bots.has(u.id)), [users, bots])
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (t.length < 2) return []
    return people
      .filter((u) => [u.username, u.first_name, u.last_name, u.email].some((x) => (x ?? '').toLowerCase().includes(t)))
      .slice(0, 8)
  }, [people, q])

  const change = (patch) => (setForm((f) => ({ ...f, ...patch })), setConfirming(false), setMsg(''), setError(''))
  const [kind, itemId] = form.item ? form.item.split(':') : [null, null]
  const isCons = kind === 'consumables'
  const coins = Math.max(0, Math.floor(Number(form.coins) || 0))
  const qty = Math.min(20, Math.max(1, Math.floor(Number(form.qty) || 1)))
  const gift = { coins, kind, item_id: itemId, qty: isCons ? qty : 1 }
  const what = giftText(gift)
  const ready = (coins > 0 || kind) && (toAll || user) && coins <= 100000

  const send = async () => {
    setBusy(true)
    setError('')
    setMsg('')
    try {
      const r = await api.adminGift({
        userId: toAll ? null : user.id,
        coins,
        kind,
        itemId,
        qty: gift.qty,
        message: form.message,
      })
      const who = toAll ? 'jugadores' : displayName(user)
      if (!r.sent) setMsg(toAll ? 'Nadie lo recibió: todos ya tenían ese ítem.' : `${who} ya tenía ese ítem: no se mandó nada.`)
      else setMsg(toAll ? `¡Listo! Le llegó a ${num(r.sent)} ${r.sent === 1 ? 'jugador' : 'jugadores'}.` : `¡Listo! Le llegó a ${who}.`)
      if (r.sent && form.notify) {
        const body = form.message.trim() ? `${what}. ${form.message.trim()}` : `Te regalamos ${what}. ¡Entrá a verlo!`
        const title = '🎁 ¡Te llegó un regalo!'
        ;(toAll ? api.pushBroadcast(title, body.slice(0, 200)) : api.pushUser(user.id, title, body.slice(0, 200))).catch(() => {})
      }
      setForm(EMPTY_GIFT)
      setConfirming(false)
      loadHistory()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <section className="settings-block">
        <h3>Hacer un regalo</h3>
        <p className="muted small">
          Se acredita en el momento. El jugador ve un cartel de regalo la próxima vez que abre la app.
        </p>

        <div className="gift-to" role="radiogroup" aria-label="A quién">
          <button role="radio" aria-checked={!toAll} onClick={() => (setToAll(false), setConfirming(false))}>
            <Icon name="user" size={18} strokeWidth={2} /> A un jugador
          </button>
          <button role="radio" aria-checked={toAll} onClick={() => (setToAll(true), setConfirming(false))}>
            <Icon name="users" size={18} strokeWidth={2} /> A todos
          </button>
        </div>

        {toAll ? (
          <p className="muted small">
            Les llega a las {users ? num(people.length) : '…'} personas registradas (no a los jugadores de la casa). Si
            regalás un ítem, a quien ya lo tenía no le llega.
          </p>
        ) : user ? (
          <div className="gift-user">
            <button className="user-cell" onClick={() => onOpenPlayer(user.id)} title="Ver perfil">
              <Avatar profile={user} size={36} />
              <span>
                <b>{displayName(user)}</b>
                <span className="muted small">@{user.username}</span>
              </span>
            </button>
            <button className="link-btn" onClick={() => (setUser(null), setQ(''), setConfirming(false))}>
              Cambiar
            </button>
          </div>
        ) : (
          <div className="gift-search">
            <label className="search">
              <span className="search-icon" aria-hidden="true">
                <Icon name="search" size={20} strokeWidth={2} />
              </span>
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={users ? 'Buscar por nombre, usuario o mail' : 'Cargando jugadores…'}
                aria-label="Buscar jugador"
                autoFocus
              />
            </label>
            {matches.length > 0 && (
              <ul className="gift-matches">
                {matches.map((u) => (
                  <li key={u.id}>
                    <button className="user-cell" onClick={() => (setUser(u), setConfirming(false))}>
                      <Avatar profile={u} size={30} />
                      <span>
                        <b>{displayName(u)}</b>
                        <span className="muted small">@{u.username}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {q.trim().length >= 2 && users && matches.length === 0 && (
              <p className="muted small">No hay jugadores que coincidan.</p>
            )}
          </div>
        )}

        <label className="field">
          <span>Trucoins</span>
          <input
            type="number"
            inputMode="numeric"
            min={0}
            max={100000}
            value={form.coins}
            onChange={(e) => change({ coins: e.target.value })}
            placeholder="0"
          />
        </label>
        <div className="gift-presets">
          {COIN_PRESETS.map((n) => (
            <button key={n} className={coins === n ? 'is-on' : ''} onClick={() => change({ coins: String(n) })}>
              {num(n)}
            </button>
          ))}
        </div>

        <div className={isCons ? 'field-row' : ''}>
          <label className="field">
            <span>Ítem (opcional)</span>
            <select value={form.item} onChange={(e) => change({ item: e.target.value })}>
              <option value="">Sin ítem</option>
              {GIFTABLE.map((c) => (
                <optgroup key={c.id} label={c.name}>
                  {c.items.map((it) => (
                    <option key={it.id} value={`${c.id}:${it.id}`}>
                      {it.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          {isCons && (
            <label className="field">
              <span>Cantidad</span>
              <input
                type="number"
                inputMode="numeric"
                min={1}
                max={20}
                value={form.qty}
                onChange={(e) => change({ qty: e.target.value })}
              />
            </label>
          )}
        </div>

        <label className="field">
          <span>Mensaje (opcional)</span>
          <textarea
            value={form.message}
            onChange={(e) => change({ message: e.target.value })}
            rows={2}
            maxLength={200}
            placeholder="¡Gracias por jugar al Trucazo!"
          />
        </label>
        <label className="toggle">
          <input type="checkbox" checked={form.notify} onChange={(e) => change({ notify: e.target.checked })} />
          <span>Avisar con una notificación al celular</span>
        </label>

        {what && (toAll || user) && (
          <p className="gift-summary">
            <Icon name="gift" size={20} strokeWidth={2} />
            <span>
              {toAll ? 'A todos' : `A ${displayName(user)}`}: <b>{what}</b>
            </span>
          </p>
        )}
        {coins > 100000 && <p className="form-error">Las trucoins van de 0 a 100.000.</p>}
        {error && <p className="form-error">{error}</p>}
        {msg && <p className="muted small">{msg}</p>}

        {confirming ? (
          <div className="sheet-actions">
            <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => setConfirming(false)}>
              Cancelar
            </button>
            <button className="btn btn-danger btn-small" disabled={busy} onClick={send}>
              {busy ? 'Mandando…' : toAll ? '¿Seguro? Regalar a todos' : '¿Seguro? Regalar'}
            </button>
          </div>
        ) : (
          <button className="btn btn-primary btn-small" disabled={!ready || busy} onClick={() => setConfirming(true)}>
            <Icon name="gift" size={20} strokeWidth={2.2} /> Regalar
          </button>
        )}
      </section>

      <section className="settings-block">
        <h3>Últimos regalos</h3>
        {!history ? (
          <p className="muted small">Cargando…</p>
        ) : history.length === 0 ? (
          <p className="muted small">Todavía no regalaste nada.</p>
        ) : (
          <ul className="recent-visits">
            {history.map((h) => (
              <li key={h.batch}>
                <b>{giftText(h) || 'Regalo'}</b>
                <span className="muted small">
                  {h.to_all
                    ? `A todos · ${num(h.recipients)} ${h.recipients === 1 ? 'jugador' : 'jugadores'}`
                    : `A ${displayName({ username: h.to_username, first_name: h.to_first_name, last_name: h.to_last_name })}`}
                  {' · '}
                  {ago(h.created_at)}
                  {h.by_username ? ` · por @${h.by_username}` : ''}
                  {' · '}
                  {h.to_all ? `${num(h.seen)} lo vieron` : h.seen ? 'Lo vio' : 'Sin ver'}
                </span>
                {h.message && <span className="muted small">“{h.message}”</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  )
}

// =============== Pantalla ===============
const TABS = [
  ['usuarios', 'users', 'Usuarios'],
  ['estadisticas', 'chart', 'Estadísticas'],
  ['tareas', 'tasks', 'Tareas'],
  ['reportes', 'bug', 'Reportes'],
  ['contacto', 'mail', 'Contacto'],
  ['avisos', 'bell', 'Avisos'],
  ['regalos', 'gift', 'Regalos'],
]
const TAB_KEY = 'truco.adminTab'

// =============== Avisos generales ===============
/** Manda una notificación push a todos los que tienen los avisos activados (y no apagaron las novedades). */
function NewsTab() {
  const [form, setForm] = useState({ title: '', body: '', go: '' })
  const [busy, setBusy] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const set = (k) => (e) => (setForm((f) => ({ ...f, [k]: e.target.value })), setConfirming(false), setMsg(''))
  const ready = form.title.trim() && form.body.trim()
  const send = async (onlyMe) => {
    setBusy(true)
    setError('')
    setMsg('')
    try {
      const r = await api.pushBroadcast(form.title.trim(), form.body.trim(), onlyMe, form.go || null)
      if (r?.configured === false) throw new Error('El servidor todavía no tiene configurado el envío de avisos.')
      if (onlyMe) setMsg(r.sent ? 'Te mandamos la prueba: fijate en tu celular.' : 'No tenés los avisos activados en ningún celular.')
      else {
        setMsg(`Aviso enviado a ${num(r.sent)} ${r.sent === 1 ? 'celular' : 'celulares'}.`)
        setForm({ title: '', body: '', go: '' })
      }
      setConfirming(false)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className="settings-block">
      <h3>Aviso a todos</h3>
      <p className="muted small">
        Les llega como notificación a todos los que activaron los avisos, aunque tengan la app cerrada. Quien apagó
        "Novedades del Trucazo" no lo recibe.
      </p>
      <label className="field">
        <span>Título</span>
        <input value={form.title} onChange={set('title')} maxLength={60} placeholder="¡Torneo este sábado!" />
      </label>
      <label className="field">
        <span>Mensaje</span>
        <textarea value={form.body} onChange={set('body')} rows={3} maxLength={200} placeholder="Anotate desde la app…" />
      </label>
      <label className="field">
        <span>Al tocarla, abre</span>
        <select value={form.go} onChange={set('go')}>
          <option value="">El inicio</option>
          <option value="coleccion">La colección</option>
          <option value="tienda">La tienda</option>
        </select>
      </label>
      {error && <p className="form-error">{error}</p>}
      {msg && <p className="muted small">{msg}</p>}
      <div className="sheet-actions">
        <button className="btn btn-ghost btn-small" disabled={!ready || busy} onClick={() => send(true)}>
          Probar conmigo
        </button>
        {confirming ? (
          <button className="btn btn-danger btn-small" disabled={busy} onClick={() => send(false)}>
            {busy ? 'Mandando…' : '¿Seguro? Mandar a todos'}
          </button>
        ) : (
          <button className="btn btn-primary btn-small" disabled={!ready || busy} onClick={() => setConfirming(true)}>
            Mandar a todos
          </button>
        )}
      </div>
    </section>
  )
}

/** Administración: usuarios, estadísticas, tareas, reportes, contacto, avisos y regalos. Solo la ven los administradores (lo controla la base). */
export default function Admin({ profile, tab: initialTab, inbox, onBack, onOpenPlayer }) {
  const [tab, setTabState] = useState(() => {
    if (TABS.some(([id]) => id === initialTab)) return initialTab // vino desde una notificación
    try {
      const t = localStorage.getItem(TAB_KEY)
      return TABS.some(([id]) => id === t) ? t : 'usuarios'
    } catch {
      return 'usuarios'
    }
  })
  const [giftTo, setGiftTo] = useState(null) // jugador elegido desde la tabla de usuarios
  const setTab = (t) => {
    if (t !== 'regalos') setGiftTo(null)
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      /* sin storage */
    }
  }
  return (
    <main className="settings admin">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <h2 className="page-title">Administración</h2>
      <nav className="settings-tabs admin-tabs" role="tablist" aria-label="Secciones de la administración">
        {TABS.map(([id, icon, l]) => {
          // Lo que queda sin resolver en Reportes y Contacto
          const pending = id === 'reportes' ? inbox?.reports.length : id === 'contacto' ? inbox?.contacts.length : 0
          return (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              aria-label={pending ? `${l}: ${pending} sin resolver` : undefined}
            >
              <Icon name={icon} size={22} strokeWidth={1.9} />
              {l}
              {pending > 0 && <span className="badge tab-count">{pending}</span>}
            </button>
          )
        })}
      </nav>
      <div className="settings-panel" role="tabpanel" key={tab === 'regalos' ? `regalos-${giftTo?.id ?? ''}` : tab}>
        {tab === 'usuarios' && (
          <UsersTab profile={profile} onOpenPlayer={onOpenPlayer} onGift={(u) => (setTab('regalos'), setGiftTo(u))} />
        )}
        {tab === 'estadisticas' && <StatsTab />}
        {tab === 'tareas' && <TasksTab />}
        {tab === 'reportes' && (
          <ReportsTab onOpenPlayer={onOpenPlayer} onChange={inbox?.refresh} live={inbox?.reports.map((r) => r.id).join()} />
        )}
        {tab === 'contacto' && (
          <ContactTab onOpenPlayer={onOpenPlayer} onChange={inbox?.refresh} live={inbox?.contacts.map((c) => c.id).join()} />
        )}
        {tab === 'avisos' && <NewsTab />}
        {tab === 'regalos' && <GiftsTab initialUser={giftTo} onOpenPlayer={onOpenPlayer} />}
      </div>
    </main>
  )
}
