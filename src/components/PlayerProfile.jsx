import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSheetClose } from './useSheetClose.js'
import * as api from '@api'
import { displayName } from '../api/shared.js'
import { flagOf, countryName } from '../countries.js'
import Avatar from './Avatar.jsx'
import Icon from './Icon.jsx'
import { LevelPanel } from './Ranking.jsx'
import Card from './Card.jsx'
import { levelOf } from '../server/ranking.js'
import { profileLinks } from '../profileLinks.js'

const EMPTY = { points: 0, games: 0, wins: 0, streak: 0 }

/** Puntos, nivel, estadísticas y posición en el ranking de un jugador. */
// Lo último que se mostró de cada jugador: al volver a un perfil aparece al instante y se actualiza por detrás
const statsCache = new Map()
const friendCountCache = new Map()

export function usePlayerStats(userId, refresh) {
  const [stats, setStats] = useState(() => statsCache.get(userId) ?? null)
  useEffect(() => {
    setStats(statsCache.get(userId) ?? null)
    let alive = true
    api
      .ratingsByIds([userId])
      .then(async (r) => {
        const rating = { ...EMPTY, ...r[userId] }
        if (r[userId] && r[userId].games === null) rating.games = null // perfil privado
        const pos = rating.games ? await api.rankPosition(rating.points) : null
        statsCache.set(userId, { ...rating, pos })
        if (alive) setStats({ ...rating, pos })
      })
      .catch(() => alive && !statsCache.has(userId) && setStats({ ...EMPTY, pos: null }))
    return () => {
      alive = false
    }
  }, [userId, refresh])
  return stats
}

/** Partidas, ganadas, perdidas, efectividad, racha y ranking. */
export function StatsGrid({ stats }) {
  if (!stats) return <p className="muted small center">Cargando estadísticas…</p>
  if (stats.games === null)
    return (
      <section className="stats-grid is-private">
        <p className="muted center">
          <Icon name="lock" size={16} strokeWidth={2.2} /> Perfil privado: sus estadísticas solo las ven sus amigos.
        </p>
      </section>
    )
  const lost = stats.games - stats.wins
  const pct = stats.games ? Math.round((stats.wins / stats.games) * 100) : 0
  const items = [
    ['Partidas', stats.games],
    ['Ganadas', stats.wins],
    ['Perdidas', lost],
    ['Efectividad', stats.games ? `${pct}%` : '—'],
    [stats.streak > 0 ? 'Ganando seguidas' : stats.streak < 0 ? 'Perdiendo seguidas' : 'Racha', stats.streak ? Math.abs(stats.streak) : '—'],
    ['Ranking', stats.pos ? `#${stats.pos}` : '—'],
  ]
  return (
    <section className="stats-grid" aria-label="Estadísticas online">
      {items.map(([label, value]) => (
        <div key={label} className="stat">
          <b>{value}</b>
          <span>{label}</span>
        </div>
      ))}
      <p className="muted small stats-note">Cuentan las mesas públicas online.</p>
    </section>
  )
}

/** Nombre completo, usuario y nacionalidad. */
export function PlayerHeader({ profile, country, big = false, hideAvatar = false }) {
  return (
    <div className="player-head">
      {!hideAvatar && <Avatar profile={profile} size={big ? 112 : 88} />}
      <h2 className="page-title center">{displayName(profile)}</h2>
      <p className="muted center player-sub">
        @{profile.username}
        {country && (
          <span className="player-country">
            {' · '}
            {flagOf(country)} {countryName(country)}
          </span>
        )}
      </p>
    </div>
  )
}

/** Biografía, redes y cantidad de amigos (lo que cada uno carga en Configuración → Perfil). */
export function ProfileExtras({ profile }) {
  const [friends, setFriends] = useState(() => friendCountCache.get(profile.id) ?? null)
  useEffect(() => {
    let alive = true
    setFriends(friendCountCache.get(profile.id) ?? null)
    api
      .friendCount(profile.id)
      .then((n) => {
        friendCountCache.set(profile.id, n)
        if (alive) setFriends(n)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [profile.id])
  const links = profileLinks(profile)
  return (
    <section className="profile-extras">
      {friends !== null && (
        <p className="friend-count">
          <Icon name="users" size={16} strokeWidth={2} /> <b>{friends}</b> {friends === 1 ? 'amigo' : 'amigos'}
        </p>
      )}
      {profile.truco_bio && <p className="bio">{profile.truco_bio}</p>}
      {links.length > 0 && (
        <div className="social-links">
          {links.map((l) => (
            <a key={l.id} className="social-link" href={l.href} target="_blank" rel="noopener noreferrer nofollow" aria-label={`${l.label}: ${l.text}`}>
              <Icon name={l.icon} size={16} strokeWidth={2} />
              <span>{l.text}</span>
            </a>
          ))}
        </div>
      )}
    </section>
  )
}

/** Perfil de otro jugador: foto, nombre, nacionalidad, nivel, estadísticas y amistad. */
export default function PlayerProfile({ userId, me, friends, reloadFriends, onPlayWith, onBack }) {
  const [profile, setProfile] = useState(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const stats = usePlayerStats(userId)

  useEffect(() => {
    let alive = true
    api
      .getProfile(userId)
      .then((p) => alive && setProfile(p))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [userId])

  const isMe = userId === me.id
  const friend = friends.friends.find((f) => f.profile.id === userId)
  const incoming = friends.incoming.find((f) => f.profile.id === userId)
  const sent = friends.outgoing.some((f) => f.profile.id === userId)
  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
      await reloadFriends()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="player-profile">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      {!profile ? (
        <p className="muted">{error || 'Cargando…'}</p>
      ) : (
        <>
          <PlayerHeader profile={profile} country={stats?.country} />
          <ProfileExtras profile={profile} />
          {!isMe && (
            <div className="player-actions">
              {friend ? (
                <>
                  <span className="tag tag-ok">Son amigos</span>
                  {onPlayWith && (
                    <button className="btn btn-small btn-primary" onClick={() => onPlayWith(profile)}>
                      Invitar a jugar
                    </button>
                  )}
                </>
              ) : incoming ? (
                <button className="btn btn-small btn-accept" disabled={busy} onClick={() => run(() => api.acceptFriend(incoming.friendshipId))}>
                  Aceptar amistad
                </button>
              ) : sent ? (
                <span className="tag">Pedido de amistad enviado</span>
              ) : (
                <button className="btn btn-small btn-primary" disabled={busy} onClick={() => run(() => api.sendFriendRequest(me.id, userId))}>
                  Agregar de amigo
                </button>
              )}
            </div>
          )}
          {error && <p className="form-error">{error}</p>}
          <LevelPanel rating={stats} />
          <StatsGrid stats={stats} />
        </>
      )}
    </main>
  )
}

/** Las últimas 5 partidas públicas como racha: G = ganó, P = perdió (la más reciente a la derecha). */
function RecentStreak({ userId, isPrivate, waiting = false }) {
  const [games, setGames] = useState(null)
  useEffect(() => {
    if (isPrivate || waiting) return
    let alive = true
    api
      .recentGames(userId, 5)
      .then((list) => alive && setGames(list))
      .catch(() => alive && setGames('error'))
    return () => {
      alive = false
    }
  }, [userId, isPrivate, waiting])
  let body
  if (isPrivate)
    body = (
      <span className="muted small">
        <Icon name="lock" size={14} strokeWidth={2.2} /> Perfil privado
      </span>
    )
  else if (games === null) body = <span className="muted small">…</span>
  else if (games === 'error' || games.length === 0) body = <span className="muted small">Sin partidas online</span>
  else
    body = (
      <span className="recent-streak" aria-label={[...games].reverse().map((g) => (g.won ? 'ganó' : 'perdió')).join(', ')}>
        {[...games].reverse().map((g) => (
          <span key={g.room_id} className={g.won ? 'is-win' : 'is-loss'}>
            {g.won ? 'G' : 'P'}
          </span>
        ))}
      </span>
    )
  return (
    <div className="player-sheet-row">
      <span className="muted small">Últimas 5</span>
      {body}
    </div>
  )
}

/**
 * Ficha corta de un jugador sin salir de la mesa: foto, nombre, nivel, ranking y racha de las últimas 5.
 * Se arma con su tamaño final desde el primer cuadro (con lo que ya sabe la mesa y lugares reservados),
 * así la hoja sube pareja en vez de crecer a los saltos mientras llegan los datos.
 */
export function PlayerSheet({ userId, initial = null, onClose }) {
  const [profile, setProfile] = useState(initial?.username ? initial : null)
  const [error, setError] = useState('')
  const stats = usePlayerStats(userId)
  const [closing, close] = useSheetClose(onClose)
  useEffect(() => {
    let alive = true
    api
      .getProfile(userId)
      .then((p) => alive && setProfile(p))
      .catch((e) => alive && setError(e.message))
    return () => {
      alive = false
    }
  }, [userId])
  const lv = stats ? levelOf(stats.points ?? 0) : null
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div className="sheet player-sheet" role="dialog" aria-modal="true" aria-label="Perfil del jugador" onClick={(e) => e.stopPropagation()}>
        <button className="sheet-close" onClick={close} aria-label="Cerrar">
          <Icon name="x" size={20} strokeWidth={2.4} />
        </button>
        <div className="player-sheet-head">
          <Avatar profile={profile ?? { username: ' ' }} size={64} />
          <span className="person-text">
            <b className="player-sheet-name">{profile ? displayName(profile) : error ? 'No se pudo cargar' : 'Cargando…'}</b>
            <span className="muted small">{profile ? `@${profile.username}` : error || ' '}</span>
          </span>
        </div>
        <div className="player-sheet-level">
          {lv ? <Card id={lv.card.id} size="lvl" /> : <Card id={null} size="lvl" />}
          <span className="person-text">
            <b>{lv ? lv.card.name : '…'}</b>
            <span className="muted small">{stats ? `${stats.points} puntos` : '…'}</span>
          </span>
          <span className="world-rank">
            <span className="muted small">Ranking</span>
            <b>{stats ? (stats.pos ? `#${stats.pos}` : '—') : '…'}</b>
          </span>
        </div>
        {stats ? <RecentStreak userId={userId} isPrivate={stats.games === null} /> : <RecentStreak userId={userId} waiting />}
      </div>
    </div>,
    document.body
  )
}
