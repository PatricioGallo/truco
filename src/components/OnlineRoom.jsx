import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { legalActions, apply } from '../engine/game.js'
import { TURN_MS } from '../server/rooms.js'
import { displayName } from '../api/shared.js'
import { actionText } from '../texts.js'
import Table from './Table.jsx'
import { useStagedMatch, countPlays } from '../useStagedMatch.js'
import { speak, voiceOf, preloadVoices } from '../voices.js'
import { useRoomChat, ChatButton, ChatPanel } from './Chat.jsx'
import Avatar from './Avatar.jsx'
import { rememberKicked } from './OnlineHome.jsx'
import { LevelBadge, RatingResult } from './Ranking.jsx'
import { OnlineCoinResult } from './Coins.jsx'
import { PlayerSheet } from './PlayerProfile.jsx'
import { roomLooks } from '../collection.js'
import Icon from './Icon.jsx'

/** Sala online: espera de jugadores y mesa. `room` es mi vista (llega en tiempo real). */
export default function OnlineRoom({ room, profile, people, onBack, onGone = onBack, onView, onOpenPlayer }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [peek, setPeek] = useState(null) // jugador cuya ficha se está viendo
  const closePeek = useCallback(() => setPeek(null), [])
  const [bubbles, setBubbles] = useState({})
  const seen = useRef({ handNo: null, len: 0 })
  const [optimistic, setOptimistic] = useState(null) // jugada propia mostrada antes de que conteste el servidor
  const [deadline, setDeadline] = useState(null)
  const [levels, setLevels] = useState({}) // puntos (y nivel) de quienes están en la mesa
  const [quitting, setQuitting] = useState(false) // cartel de "¿Abandonar la partida?"
  // Las jugadas que llegan juntas (la compu por alguien) se muestran de a una
  const staged = useStagedMatch(room.match)
  const voiceKey = room.seats.map((s) => (s.userId ? voiceOf(people[s.userId], s.userId, room.id) : '')).join()
  useEffect(() => preloadVoices([voiceOf(profile, profile.id, room.id), ...voiceKey.split(',').filter(Boolean)]), [voiceKey]) // eslint-disable-line react-hooks/exhaustive-deps
  // Chat de la partida: mensajes y globitos arriba del nombre de quien habla
  // De a cuatro con un compañero de verdad (no la compu), también se puede hablar solo con él
  const partnerSeat = room.players === 4 && room.mySeat >= 0 ? (room.mySeat + 2) % 4 : -1
  const partnerIsPerson = partnerSeat >= 0 && room.seats[partnerSeat]?.type === 'user'
  const chat = useRoomChat(
    room.id,
    profile.id,
    (userId) => {
      const i = room.seats.findIndex((s) => s.userId === userId)
      return i >= 0 ? i : null
    },
    partnerIsPerson ? room.mySeat % 2 : null
  )
  const userIds = room.seats.filter((s) => s.type === 'user').map((s) => s.userId).join(',')
  useEffect(() => {
    if (room.visibility !== 'public' || !userIds) return
    api.ratingsByIds(userIds.split(',')).then(setLevels).catch(() => {})
  }, [userIds, room.visibility])

  // Cada vez que cambia la partida arranca el tiempo de la jugada siguiente
  useEffect(() => {
    setOptimistic(null)
    setDeadline(room.status === 'playing' ? Date.now() + TURN_MS : null)
  }, [room.version, room.status])

  // Mientras le toca a otro, cada 1,5 segundos pregunta si ya jugó
  const myMove = room.status === 'playing' && room.match ? legalActions(room.match, room.mySeat).length > 0 : false
  const handOver = Boolean(room.match?.hand?.finished)
  useEffect(() => {
    if (room.status !== 'playing' || myMove || handOver) return
    let alive = true
    const id = setInterval(() => {
      api
        .nudgeRoom(room.id)
        .then((v) => alive && v && v.version > room.version && onView(v))
        .catch(() => {})
    }, 1500)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [room.id, room.version, room.status, myMove, handOver]) // eslint-disable-line react-hooks/exhaustive-deps

  // En la sala llena, esperando al anfitrión: cada 2,5 segundos pregunta si ya decidió
  // (si el anfitrión es de la casa, decide en ese momento: arranca o saca a alguien)
  const waitingHost =
    room.status === 'waiting' &&
    room.hostId !== profile.id &&
    room.seats.every((s) => s.type === 'cpu' || (s.type === 'user' && s.joined))
  useEffect(() => {
    if (!waitingHost) return
    let alive = true
    const id = setInterval(() => {
      api
        .nudgeRoom(room.id)
        .then((v) => alive && v && v.version > room.version && onView(v))
        .catch(() => {})
    }, 2500)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [room.id, room.version, waitingHost]) // eslint-disable-line react-hooks/exhaustive-deps

  // Por si se pierde un aviso en tiempo real: cada 4 segundos se fija si hay algo nuevo
  useEffect(() => {
    if (room.status !== 'playing' && room.status !== 'waiting') return
    const id = setInterval(() => {
      api
        .getRoomView(room.id, profile.id)
        .then((v) => (v ? v.version > room.version && onView(v) : onGone())) // sin vista: ya no estoy en esta mesa
        .catch(() => {})
    }, 4000)
    return () => clearInterval(id)
  }, [room.id, room.version, room.status, profile.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const expire = () => {
    // Se acabó el tiempo: le pedimos al servidor que juegue la compu por quien no jugó
    api
      .timeoutRoom(room.id)
      .then((v) => onView(v))
      .catch(() => setDeadline(Date.now() + 2500)) // si el otro ya lo pidió, o todavía hay unos segundos, reintenta
  }

  const names = room.seats.map((s, i) => {
    if (i === room.mySeat) return 'Vos'
    if (s.type === 'cpu') return 'La compu'
    if (s.type === 'open') return 'Libre'
    const p = people[s.userId]
    const name = p ? p.first_name || p.username : 'Jugador'
    return s.away ? `${name} (compu)` : name
  })

  // Mesa y baraja: las de quien creó la sala (si eligió "aleatoria", salen del id de la sala)
  const looks = roomLooks(room.hostId === profile.id ? profile : people[room.hostId], room.id)

  // Foto de cada asiento (la compu muestra su inicial)
  const profiles = room.seats.map((s, i) =>
    i === room.mySeat ? profile : s.type === 'user' ? people[s.userId] ?? { username: '?' } : s.type === 'cpu' ? { username: 'compu' } : null,
  )

  // Globitos con lo que dicen los demás (a partir del registro de la mano)
  const log = room.match?.log ?? []
  const handNo = room.match?.handNo
  useEffect(() => {
    const prev = seen.current
    const start = prev.handNo === handNo ? prev.len : 0
    const fresh = log.slice(start).filter((e) => ['call', 'accept', 'reject', 'achico', 'mazo', 'declare', 'buenas', 'timeout'].includes(e.t))
    seen.current = { handNo, len: log.length }
    if (prev.handNo === null) return // al abrir la sala no repetimos lo viejo
    for (const e of fresh) {
      const mine = e.seat === room.mySeat
      const s = room.seats[e.seat]
      // Tu voz ya sonó al apretar el botón; el globito sí se muestra también para vos
      if (!mine) speak(voiceOf(s?.userId ? people[s.userId] : null, s?.userId ?? `asiento-${e.seat}`, room.id), e)
      const text =
        e.t === 'call'
          ? actionText({ type: 'call', call: e.call })
          : e.t === 'declare'
            ? `¡${e.points}!`
            : e.t === 'timeout'
              ? mine ? 'Se te acabó el tiempo' : 'Se le acabó el tiempo'
              : actionText({ type: e.t })
      const id = Math.random()
      setBubbles((b) => ({ ...b, [e.seat]: { text, id } }))
      setTimeout(() => setBubbles((b) => (b[e.seat]?.id === id ? { ...b, [e.seat]: undefined } : b)), 2200)
    }
  }, [log.length, handNo]) // eslint-disable-line react-hooks/exhaustive-deps

  const run = async (fn) => {
    setBusy(true)
    setError('')
    try {
      await fn()
    } catch (e) {
      setOptimistic(null)
      setError(e.message)
      setTimeout(() => setError(''), 3500)
    } finally {
      setBusy(false)
    }
  }

  // La sala ya no es mía: no existe, no tengo lugar o arrancó sin mí
  const isGone = (e) => /No estás en esta partida|No encontramos esa partida|La partida ya empezó/i.test(e?.message ?? '')
  // Hace algo con la sala; si el servidor dice que ya no estoy ahí, la saco de la lista y vuelvo
  const orGone = (fn) => async () => {
    try {
      await fn()
    } catch (e) {
      if (!isGone(e)) throw e
      api.dismissRoom(room.id).catch(() => {})
      onGone()
    }
  }
  // Salir de la sala. Si el servidor ya no me tiene en esa mesa (o la mesa no existe), igual la saco de la lista.
  const leave = orGone(async () => {
    await api.leaveRoom(room.id)
    onGone()
  })

  // ----- Sala de espera -----
  if (room.status === 'waiting') {
    const isHost = room.hostId === profile.id
    const isPublic = room.visibility === 'public'
    const mine = room.seats[room.mySeat]
    const invitedNotJoined = mine?.type === 'user' && !mine.joined
    // Públicas: quien entra espera en la sala; el anfitrión mira su nivel y arranca o lo saca
    const hostStarts = Boolean(room.hostStarts)
    const full = room.seats.every((s) => s.type === 'cpu' || (s.type === 'user' && s.joined))
    const kick = (userId) => run(async () => onView(await api.kickRoom(room.id, userId)))
    return (
      <main className="lobby">
        <button className="back" onClick={onBack}>
          ‹ Volver
        </button>
        <h2 className="page-title">{room.players === 2 ? 'Mano a mano' : 'De a cuatro'}</h2>
        <p className="muted">
          {isPublic ? 'Mesa pública' : 'Mesa privada'} · a {room.target ?? 30} · {room.flor ? 'con flor' : 'sin flor'}
          {isPublic ? ' · suma puntos' : ''}
        </p>
        <p className="code-line">
          Código de la mesa: <b className="code">{room.code}</b>
        </p>
        <ul className="lobby-seats">
          {room.seats.map((s, i) => (
            <li key={i} className="lobby-seat">
              <button
                className="person-open"
                disabled={s.type !== 'user'}
                onClick={() => onOpenPlayer?.(s.userId)}
                aria-label="Ver perfil"
              >
                <Avatar profile={s.type === 'user' ? people[s.userId] : { username: s.type === 'cpu' ? 'compu' : '?' }} size={38} />
              </button>
              <span className="person-text">
                <b>{i === room.mySeat ? 'Vos' : s.type === 'cpu' ? 'La compu' : s.type === 'open' ? 'Lugar libre' : displayName(people[s.userId])}</b>
                <span className="muted">
                  {room.players === 4 ? (i % 2 === room.mySeat % 2 ? 'Tu equipo' : 'Rivales') : i === room.mySeat ? '' : 'Rival'}
                </span>
                {isPublic && s.type === 'user' && <LevelBadge points={levels[s.userId]?.points ?? 0} />}
              </span>
              {isHost && i !== room.mySeat && s.type === 'user' ? (
                <button className="btn btn-ghost btn-small" disabled={busy} onClick={() => kick(s.userId)}>
                  Sacar
                </button>
              ) : (
                <span className={`tag ${s.type === 'cpu' || s.joined ? 'tag-ok' : ''}`}>
                  {s.type === 'cpu' ? 'Lista' : s.type === 'open' ? (isPublic ? 'Libre' : 'Con el código') : s.joined ? 'Adentro' : 'Invitado'}
                </span>
              )}
            </li>
          ))}
        </ul>
        {error && <p className="form-error">{error}</p>}
        {invitedNotJoined ? (
          <div className="sheet-actions">
            <button className="btn btn-primary" disabled={busy} onClick={() => run(orGone(() => api.joinRoom({ roomId: room.id })))}>
              Entrar a jugar
            </button>
            <button className="btn btn-ghost" disabled={busy} onClick={() => run(orGone(async () => (await api.declineRoom(room.id), onGone())))}>
              No puedo
            </button>
          </div>
        ) : (
          <>
            <p className="muted">
              {!isPublic
                ? 'Esperando a que entren todos. La partida arranca sola cuando estén.'
                : !hostStarts
                  ? 'Esperando a que se llene la mesa.'
                  : isHost
                    ? full
                      ? 'Ya están todos. Mirá el nivel de cada uno: arrancá la partida o sacá a quien no quieras.'
                      : 'La mesa está en la lista de mesas abiertas. Cuando se sume alguien vas a ver su nivel y elegís si jugar o sacarlo.'
                    : full
                      ? 'Ya están todos. Esperando que el anfitrión arranque la partida.'
                      : 'Esperando a que se llene la mesa. Después arranca el anfitrión.'}
            </p>
            {isHost && isPublic && full && (
              <button className="btn btn-primary" disabled={busy} onClick={() => run(async () => onView(await api.startRoom(room.id)))}>
                Jugar
              </button>
            )}
            {isHost && !isPublic && (
              <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => api.startRoom(room.id))}>
                Arrancar ya, la compu completa
              </button>
            )}
            <button className="btn btn-mazo" disabled={busy} onClick={() => run(() => leave())}>
              {isHost ? 'Cerrar la mesa' : 'Salir de la mesa'}
            </button>
          </>
        )}
      </main>
    )
  }

  if (room.status === 'kicked') {
    return (
      <main className="lobby">
        <h2 className="page-title">Te sacaron de la mesa</h2>
        <p className="muted">El anfitrión prefirió jugar con otra persona. Buscá otra mesa en la lista.</p>
        <button className="btn btn-primary" onClick={() => (rememberKicked(room.id), api.dismissRoom(room.id), onGone())}>
          Volver al inicio
        </button>
      </main>
    )
  }

  if (room.status === 'cancelled') {
    return (
      <main className="lobby">
        <h2 className="page-title">Partida cancelada</h2>
        <p className="muted">
          {room.leftBy === profile.id ? 'Te fuiste de la partida.' : 'Alguien se fue de la partida.'}
        </p>
        <button className="btn btn-primary" onClick={() => (api.dismissRoom(room.id), onGone())}>
          Volver al inicio
        </button>
      </main>
    )
  }

  const match = optimistic?.version === room.version ? optimistic.match : staged.view
  const actions = busy || staged.staging ? [] : legalActions(match, room.mySeat)
  const send = (a) => {
    speak(voiceOf(profile, profile.id, room.id), a)
    // Mostrar la jugada al instante; el servidor confirma enseguida
    try {
      const next = apply(room.match, room.mySeat, a)
      staged.reveal(countPlays(next)) // la carta propia se ve al instante
      setOptimistic({ version: room.version, match: next })
    } catch {
      /* si no se puede anticipar (necesita datos del servidor), se espera la respuesta */
    }
    run(async () => onView(await api.actRoom(room.id, a)))
  }
  const away = room.seats[room.mySeat]?.away && room.status === 'playing'
  const abandon = () =>
    run(async () => {
      await api.actRoom(room.id, { type: 'leave' })
      await api.dismissRoom(room.id)
      setQuitting(false)
      onGone()
    })
  return (
    <>
      {error && <p className="form-error floating">{error}</p>}
      {away && (
        <div className="away-banner" role="alert">
          <span>Se te acabó el tiempo: la compu está jugando por vos.</span>
          <button className="btn btn-primary btn-small" disabled={busy} onClick={() => run(async () => onView(await api.backRoom(room.id)))}>
            Volver a jugar
          </button>
        </div>
      )}
      <Table
        view={match}
        me={room.mySeat}
        mesa={looks.mesa}
        deck={looks.deck}
        actions={actions}
        names={names}
        profiles={profiles}
        bubbles={bubbles}
        chatBubbles={chat.bubbles}
        headerExtra={
          <>
            <ChatButton chat={chat} />
            {room.status === 'playing' && (
              <button className="chip chip-back chip-icon" onClick={() => setQuitting(true)} aria-label="Abandonar la partida" title="Abandonar">
                <Icon name="flag" size={16} strokeWidth={2} />
              </button>
            )}
          </>
        }
        onAct={send}
        onNextHand={() => run(() => api.actRoom(room.id, { type: 'next' }).then(onView).catch(() => {}))}
        timer={{ deadline, total: TURN_MS, onExpire: expire }}
        onRestart={null}
        onOpenSeat={(seat) => {
          const st = room.seats[seat]
          if (seat !== room.mySeat && st?.type === 'user') setPeek(st.userId)
        }}
        matchExtra={
          room.visibility === 'public' ? (
            <>
              <RatingResult roomId={room.id} userId={profile.id} />
              <OnlineCoinResult roomId={room.id} userId={profile.id} />
            </>
          ) : null
        }
        onQuit={() => (room.status === 'finished' ? (api.dismissRoom(room.id), onGone()) : onBack())}
        onBack={onBack}
      />
      {peek && <PlayerSheet userId={peek} onClose={closePeek} />}
      {quitting && room.status === 'playing' && (
        <AbandonSheet isPublic={room.visibility === 'public'} busy={busy} error={error} onCancel={() => setQuitting(false)} onConfirm={abandon} />
      )}
      <ChatPanel
        chat={chat}
        roomId={room.id}
        myId={profile.id}
        partnerName={partnerIsPerson ? names[partnerSeat]?.replace(' (compu)', '') : null}
        nameOf={(userId) => {
          const i = room.seats.findIndex((s) => s.userId === userId)
          const p = people[userId]
          return (i >= 0 && names[i] !== 'Vos' ? names[i].replace(' (compu)', '') : null) ?? (p ? p.first_name || p.username : 'Jugador')
        }}
      />
    </>
  )
}

/** Cartel para confirmar que se abandona la partida. `text` reemplaza la explicación (contra la máquina). */
export function AbandonSheet({ isPublic, busy, error, text, onCancel, onConfirm }) {
  return createPortal(
    <div className="sheet-backdrop" onClick={busy ? undefined : onCancel}>
      <div className="sheet" role="alertdialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        <h2>¿Abandonar la partida?</h2>
        <p className="muted">
          {text ??
            (isPublic
              ? 'La partida sigue y la compu juega por vos. Si tu equipo pierde, perdés puntos; si gana, no sumás.'
              : 'La partida se termina para todos.')}
        </p>
        {error && <p className="form-error">{error}</p>}
        <div className="sheet-actions">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            Seguir jugando
          </button>
          <button className="btn btn-danger" onClick={onConfirm} disabled={busy}>
            {busy ? 'Saliendo…' : 'Abandonar'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  )
}
