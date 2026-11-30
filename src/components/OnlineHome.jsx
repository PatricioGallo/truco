import { useEffect, useState } from 'react'
import * as api from '@api'
import { displayName } from '../api/shared.js'
import Avatar from './Avatar.jsx'
import { LevelBadge } from './Ranking.jsx'
import { levelOf } from '../server/ranking.js'

const NEAR_LEVELS = 2 // "Para vos": hasta 2 cartas de diferencia con tu nivel
const SHOW_NEAR = 8 // cuántas se ven de cada sección antes de "Ver más"
const SHOW_OTHERS = 5
const FILTER_KEY = 'truco.lobbyFilter'
// Mesas públicas de las que me sacó el anfitrión: no puedo volver a entrar, así que no se muestran
const KICKED_KEY = 'truco.kickedFrom'
function readKicked() {
  try {
    return JSON.parse(localStorage.getItem(KICKED_KEY)) ?? []
  } catch {
    return []
  }
}
export function rememberKicked(roomId) {
  try {
    localStorage.setItem(KICKED_KEY, JSON.stringify([roomId, ...readKicked().filter((id) => id !== roomId)].slice(0, 50)))
  } catch {
    /* sin storage */
  }
}
const readFilter = () => {
  try {
    const v = Number(localStorage.getItem(FILTER_KEY))
    return v === 2 || v === 4 ? v : 0
  } catch {
    return 0
  }
}

/** Mesas públicas esperando gente (se actualiza sola). */
function useOpenTables() {
  const [tables, setTables] = useState(null)
  const [hosts, setHosts] = useState({})
  const [hostLevels, setHostLevels] = useState({})
  useEffect(() => {
    let alive = true
    const load = () =>
      api
        .openTables()
        .then(async (list) => {
          if (!alive) return
          setTables(list)
          const ids = [...new Set(list.map((t) => t.host_id))]
          if (ids.length) {
            const [ps, rs] = await Promise.all([api.profilesByIds(ids), api.ratingsByIds(ids)])
            if (alive) {
              setHosts((h) => ({ ...h, ...Object.fromEntries(ps.map((p) => [p.id, p])) }))
              setHostLevels((l) => ({ ...l, ...rs }))
            }
          }
        })
        .catch(() => alive && setTables((t) => t ?? []))
    load()
    const unsub = api.subscribeLobby(load)
    const t = setInterval(load, 15000)
    return () => {
      alive = false
      unsub()
      clearInterval(t)
    }
  }, [])
  return { tables, hosts, hostLevels }
}

/** Vos en modo online: tus partidas, jugar ya / crear mesa, mesas abiertas, amigos y código. */
export default function OnlineHome({ profile, friends, rooms, onNew, onFriends, onOpenRoom, onJoinCode, onJoinTable, onRanking, onBack }) {
  const [code, setCode] = useState('')
  const [codeError, setCodeError] = useState('')
  const [filter, setFilterState] = useState(readFilter) // 0 todas, 2 mano a mano, 4 de a cuatro
  const setFilter = (v) => {
    setFilterState(v)
    try {
      localStorage.setItem(FILTER_KEY, String(v))
    } catch {
      /* sin storage */
    }
  }
  const [more, setMore] = useState({ near: 0, others: 0 }) // cuántas de más se muestran con "Ver más"
  const [joining, setJoining] = useState(null)
  const [joinError, setJoinError] = useState('')
  const [partner, setPartner] = useState('') // amigo con quien sumarse en dupla
  const [myPoints, setMyPoints] = useState(0)
  useEffect(() => {
    api
      .ratingsByIds([profile.id])
      .then((r) => setMyPoints(r[profile.id]?.points ?? 0))
      .catch(() => {})
  }, [profile.id])
  const { tables, hosts, hostLevels } = useOpenTables()

  const mine = new Set([...rooms.map((r) => r.id), ...readKicked()])
  const visible = (tables ?? []).filter(
    (t) =>
      !mine.has(t.room_id) &&
      t.host_id !== profile.id &&
      (partner ? t.players === 4 && t.pair_open && !t.busy : !filter || t.players === filter)
  )
  // Ordenadas por cercanía a tu nivel; entre parecidas, primero las más llenas (arrancan antes)
  const myLevel = levelOf(myPoints).level
  const gap = (t) => Math.abs(levelOf(hostLevels[t.host_id]?.points ?? 0).level - myLevel)
  const free = visible.filter((t) => !t.busy).sort((a, b) => gap(a) - gap(b) || b.taken / b.players - a.taken / a.players)
  const near = free.filter((t) => gap(t) <= NEAR_LEVELS)
  const others = free.filter((t) => gap(t) > NEAR_LEVELS)
  const busy = visible.filter((t) => t.busy)
  const best = free[0] ?? null

  const join = async (t) => {
    setJoining(t.room_id)
    setJoinError('')
    try {
      await onJoinTable(t.room_id, partner || null)
    } catch (e) {
      setJoinError(e.message)
      setJoining(null)
    }
  }
  const active = rooms.filter(
    (r) =>
      ['waiting', 'playing'].includes(r.status) &&
      !(r.status === 'waiting' && !r.seats[r.mySeat]?.joined) &&
      !r.seats[r.mySeat]?.left // abandonó: la compu termina por él, no es una partida suya en curso
  )
  const row = (t) => <TableRow key={t.room_id} t={t} hosts={hosts} hostLevels={hostLevels} joining={joining} onJoin={join} />

  return (
    <main className="online-home">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <h2 className="page-title">Online</h2>

      {active.length > 0 && (
        <section className="block">
          <h2>Tus partidas</h2>
          <div className="room-list">
            {active.map((r) => (
              <button key={r.id} className="room-row" onClick={() => onOpenRoom(r.id)}>
                <span>
                  {r.players === 2 ? 'Mano a mano' : 'De a cuatro'}{' '}
                  <span className="muted">
                    {r.status === 'waiting'
                      ? `esperando jugadores (${r.code})`
                      : `${r.match?.score[r.mySeat % 2] ?? 0} a ${r.match?.score[1 - (r.mySeat % 2)] ?? 0}`}
                  </span>
                </span>
                <span className="tag tag-gold">{r.status === 'waiting' ? 'Sala' : 'Seguir'}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Siempre a mano, aunque haya muchas mesas */}
      <div className="lobby-actions">
        <button className="btn btn-primary" disabled={joining !== null} onClick={() => (best ? join(best) : onNew())}>
          {joining !== null ? 'Entrando…' : 'Jugar ya'}
        </button>
        <button className="btn" onClick={onNew}>
          Crear mesa
        </button>
      </div>

      <section className="block">
        <button className="mode mode-friends" onClick={onFriends}>
          <span className="mode-title">
            Amigos{friends.incoming.length > 0 && <span className="badge">{friends.incoming.length}</span>}
          </span>
          <span className="mode-sub">
            {friends.friends.length ? `${friends.friends.length} agregados` : 'Buscá y agregá jugadores'}
          </span>
        </button>
        <form
          className="code-join"
          onSubmit={async (e) => {
            e.preventDefault()
            setCodeError('')
            try {
              await onJoinCode(code.trim())
            } catch (err) {
              setCodeError(err.message)
            }
          }}
        >
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="Código de mesa"
            maxLength={5}
            autoCapitalize="characters"
            autoCorrect="off"
          />
          <button className="btn btn-ghost" disabled={code.trim().length < 5}>
            Unirme
          </button>
        </form>
        {codeError && <p className="form-error">{codeError}</p>}
      </section>
      <section className="block">
        <h2>Mesas abiertas</h2>
        {friends.friends.length > 0 && (
          <label className="field">
            <span>Ir con</span>
            <select value={partner} onChange={(e) => setPartner(e.target.value)}>
              <option value="">Solo</option>
              {friends.friends.map(({ profile: p }) => (
                <option key={p.id} value={p.id}>
                  {displayName(p)} de compañero
                </option>
              ))}
            </select>
          </label>
        )}
        {partner ? (
          <p className="muted small">
            Mesas de a cuatro con dos lugares juntos. Al entrar, a tu amigo le llega la invitación para sentarse con vos.
          </p>
        ) : (
          <div className="segmented" role="tablist">
            {[
              [0, 'Todas'],
              [2, 'Mano a mano'],
              [4, 'De a cuatro'],
            ].map(([v, text]) => (
              <button key={v} role="tab" aria-selected={filter === v} onClick={() => setFilter(v)}>
                {text}
              </button>
            ))}
          </div>
        )}
        {joinError && <p className="form-error">{joinError}</p>}
        {tables === null ? (
          <p className="muted small">Buscando mesas…</p>
        ) : free.length === 0 ? (
          <p className="muted small">
            {partner
              ? 'No hay mesas de a cuatro con dos lugares juntos. Abrí una con tu amigo de compañero.'
              : 'No hay mesas con lugar ahora. ¡Abrí una y esperá que se sumen!'}
          </p>
        ) : (
          <>
            {near.length > 0 && (
              <TableSection
                title="Para vos"
                hint="cerca de tu nivel"
                list={near}
                limit={SHOW_NEAR + more.near}
                onMore={() => setMore((m) => ({ ...m, near: m.near + 10 }))}
                row={row}
              />
            )}
            {others.length > 0 && (
              <TableSection
                title={near.length ? 'Otras mesas' : 'Mesas'}
                list={others}
                limit={SHOW_OTHERS + more.others}
                onMore={() => setMore((m) => ({ ...m, others: m.others + 10 }))}
                row={row}
              />
            )}
          </>
        )}
        {busy.length > 0 && (
          <details className="busy-tables">
            <summary>En juego ({busy.length})</summary>
            <div className="room-list">{busy.slice(0, 10).map(row)}</div>
          </details>
        )}
      </section>

    </main>
  )
}

/** Una sección de la lista de mesas, con tope y "Ver más". */
function TableSection({ title, hint, list, limit, onMore, row }) {
  return (
    <div className="table-section">
      <h3>
        {title}
        {hint && <span className="muted small"> · {hint}</span>}
      </h3>
      <div className="room-list">{list.slice(0, limit).map(row)}</div>
      {list.length > limit && (
        <button className="btn btn-ghost btn-small" onClick={onMore}>
          Ver más ({list.length - limit})
        </button>
      )}
    </div>
  )
}

/** Una mesa: anfitrión, su nivel, cómo se juega y cuántos hay sentados. */
function TableRow({ t, hosts, hostLevels, joining, onJoin }) {
  return (
    <button
      className={`room-row table-row ${t.busy ? 'is-busy' : ''}`}
      disabled={joining !== null || t.busy}
      onClick={() => !t.busy && onJoin(t)}
    >
      <Avatar profile={hosts[t.host_id] ?? { username: '?' }} size={38} />
      <span className="person-text">
        <b>{hosts[t.host_id] ? displayName(hosts[t.host_id]) : 'Jugador'}</b>
        <span className="muted">
          {t.players === 2 ? 'Mano a mano' : 'De a cuatro'} · a {t.target} · {t.flor ? 'con flor' : 'sin flor'}
        </span>
        <LevelBadge points={hostLevels[t.host_id]?.points ?? 0} />
      </span>
      {t.busy ? (
        <span className="tag tag-playing">En juego</span>
      ) : (
        <span className="tag tag-gold">{joining === t.room_id ? '…' : `${t.taken}/${t.players}`}</span>
      )}
    </button>
  )
}
