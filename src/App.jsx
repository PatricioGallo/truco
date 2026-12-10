import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import * as api from '@api'
import { legalActions } from './engine/game.js'
import { useLocalMatch, savedLocalMatch } from './useLocalMatch.js'
import { displayName } from './api/shared.js'
import Table from './components/Table.jsx'
import Login from './components/Login.jsx'
import MiniaSign from './components/MiniaSign.jsx'
import Demo from './components/Demo.jsx'
import Contact from './components/Contact.jsx'
import Friends from './components/Friends.jsx'
import NewOnline from './components/NewOnline.jsx'
import OnlineRoom, { AbandonSheet } from './components/OnlineRoom.jsx'
import Avatar from './components/Avatar.jsx'
import Icon from './components/Icon.jsx'
import EmailReminder from './components/EmailReminder.jsx'
import { setMusicWanted, TRACKS, useMusicEnabled } from './music.js'
import { voiceOf, takePendingVoice } from './voices.js'
import CpuSetup, { RivalResult } from './components/CpuSetup.jsx'
import { rivalProfile } from './rivals.js'
import { learnerOn } from './coach.js'
import Collection from './components/Collection.jsx'
import Logo from './components/Logo.jsx'
import Shop from './components/Shop.jsx'
import { setMyCollection, DECKS, DIALOGS, giftActive } from './collection.js'
import { CoinResult, CoinBalance } from './components/Coins.jsx'
import { useNewItems, addNew } from './newItems.js'
import OnlineHome from './components/OnlineHome.jsx'
import { RankingScreen, LevelPanel, HomeRanking } from './components/Ranking.jsx'
import PlayerProfile, { PlayerHeader, StatsGrid, usePlayerStats, ProfileExtras } from './components/PlayerProfile.jsx'
import Settings from './components/Settings.jsx'
import Admin from './components/Admin.jsx'
import Gifts from './components/Gifts.jsx'
import { InviteSheet, InviteWelcome } from './components/Invite.jsx'
import { INVITE_PRIZE } from './invite.js'
import { startVisits, setPlaying, trackEvent } from './visits.js'
import InstallBanner, { PushBanner } from './components/InstallBanner.jsx'
import { refreshPush } from './pwa.js'
import { useNotifications, Toast, Bell } from './components/Notifications.jsx'
import { useAdminInbox } from './adminInbox.js'

const LOCAL_NAMES = { 2: ['Vos', 'La compu'], 4: ['Vos', 'Compu 1', 'Compañero', 'Compu 2'] }
const PROFILE_KEY = 'truco.profile'

/** Si Google o Supabase devolvieron un error en la dirección, lo toma y limpia la dirección. */
/** ¿Pidió abrir el contacto (?contacto, desde términos o privacidad)? Lo saca de la dirección. */
function takeContactLink() {
  const params = new URLSearchParams(window.location.search)
  if (!params.has('contacto')) return false
  window.history.replaceState(null, '', window.location.pathname)
  return true
}
const wantsContact = takeContactLink()

function takeAuthError() {
  const params = new URLSearchParams(window.location.search + '&' + window.location.hash.slice(1))
  const desc = params.get('error_description') || params.get('error')
  if (!desc) return ''
  window.history.replaceState(null, '', window.location.pathname)
  const msg = desc.replace(/\+/g, ' ')
  if (/already linked|identity.*(exists|linked)/i.test(msg)) return 'Esa cuenta de Google ya está usada en otra cuenta del Trucazo.'
  if (/manual linking/i.test(msg)) return 'Todavía no se puede vincular Google. Probá más tarde.'
  if (/access_denied|cancel/i.test(msg)) return ''
  return 'No se pudo entrar con Google. Probá de nuevo.'
}

export default function App() {
  const [user, setUser] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [authError, setAuthError] = useState(takeAuthError)
  // Sin cuenta: 'login' | 'demo' (partida de prueba) | 'signup' (volvió de la prueba a registrarse)
  const [guest, setGuest] = useState(wantsContact ? 'contact' : 'login')

  useEffect(() => {
    api.getSessionUser().then(setUser)
    return api.onAuthChange(setUser)
  }, [])

  // Estadísticas: cuenta la visita (y la vuelve a asociar cuando inicia sesión)
  useEffect(() => {
    if (user !== undefined) startVisits()
    if (user === null) trackEvent('landing') // vio la página de entrada (sin sesión)
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!user) {
      setProfile(null)
      return
    }
    api
      .getProfile(user.id)
      .then((p) => {
        setProfile(p)
        try {
          localStorage.setItem(PROFILE_KEY, JSON.stringify(p))
        } catch {
          /* nada */
        }
      })
      .catch(() => {
        // Sin conexión: el último perfil usado alcanza para jugar contra la compu
        try {
          const p = JSON.parse(localStorage.getItem(PROFILE_KEY))
          if (p?.id === user.id) setProfile(p)
        } catch {
          /* nada */
        }
      })
  }, [user?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const authErrorBox = authError && (
    <p className="form-error floating" role="alert" onClick={() => setAuthError('')}>
      {authError} <b>✕</b>
    </p>
  )
  if (user === undefined || (user && !profile)) return <Splash />
  if (!user) {
    if (guest === 'demo') return <Demo onExit={() => setGuest('login')} onSignup={() => setGuest('signup')} />
    if (guest === 'contact')
      return (
        <div className="screen">
          <Contact onBack={() => setGuest('login')} />
        </div>
      )
    return (
      <>
        {authErrorBox}
        <Login
          key={guest}
          startMode={guest === 'signup' ? 'signup' : undefined}
          onDemo={() => setGuest('demo')}
          onContact={() => setGuest('contact')}
        />
      </>
    )
  }
  return <Main profile={profile} setProfile={setProfile} />
}

function Splash() {
  return (
    <div className="screen splash">
      <Logo />
    </div>
  )
}

/** Pantalla que pidió abrir un aviso (?ir=coleccion | tienda). La saca de la dirección. */
const SCREENS_FROM_LINK = { coleccion: 'collection', tienda: 'shop' }
function takeScreenLink() {
  const params = new URLSearchParams(window.location.search)
  const name = SCREENS_FROM_LINK[params.get('ir')]
  if (params.has('ir')) window.history.replaceState(null, '', window.location.pathname)
  return name ?? null
}

/** Partida que pidió abrir un aviso (?sala=...). La saca de la dirección. */
function takeRoomLink() {
  const id = new URLSearchParams(window.location.search).get('sala')
  if (id) window.history.replaceState(null, '', window.location.pathname)
  return id
}

function Main({ profile, setProfile }) {
  const [screen, setScreen] = useState(() => {
    const roomId = takeRoomLink()
    const screen = takeScreenLink()
    if (wantsContact) return { name: 'contact' }
    return roomId ? { name: 'room', roomId } : { name: screen ?? 'home' }
  })
  // Tocaron un aviso con la app ya abierta: va a esa partida
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onMessage = (e) => {
      if (e.data?.type === 'open-room' && e.data.roomId) setScreen({ name: 'room', roomId: e.data.roomId })
      if (e.data?.type === 'open-screen' && SCREENS_FROM_LINK[e.data.screen]) setScreen({ name: SCREENS_FROM_LINK[e.data.screen] })
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
  }, [])
  // Recién registrado: se guarda la voz que salió del formulario
  useEffect(() => {
    const v = takePendingVoice()
    if (v && !profile.truco_voice) api.setMyVoice(profile.id, v).then(setProfile).catch(() => {})
  }, [profile.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const go = (name, extra = {}) => setScreen({ name, ...extra })
  const openPlayer = (userId) => setScreen((s) => ({ name: 'player', userId, back: s }))

  // Avisos: renueva la suscripción de este celular (por si cambió la clave del servidor)
  useEffect(() => {
    refreshPush()
  }, [profile.id])

  // ¿Es administrador? (la base es la que decide qué puede ver)
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    let alive = true
    api
      .isAdmin()
      .then((a) => alive && setAdmin(a))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [profile.id])

  // Partida contra la compu (se guarda en el celular)
  const [initialLocal] = useState(() => savedLocalMatch()?.match ?? null)
  const local = useLocalMatch(initialLocal, voiceOf(profile))
  // Colección: lo que elegiste (mesa, baraja, voz) se usa en las partidas contra la máquina
  setMyCollection(profile.truco_collection)
  useEffect(() => {
    api
      .myItems?.()
      .then((rows) => setMyCollection(profile.truco_collection, rows))
      .catch(() => {})
  }, [profile.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // Regalos de temporada (ej.: la baraja y el diálogo de Navidad): la primera vez aparecen como "Nuevo" en la colección
  useEffect(() => {
    const gifts = [...DECKS.map((d) => ['decks', d]), ...DIALOGS.map((d) => ['dialogs', d])].filter(([, x]) => giftActive(x))
    for (const [kind, d] of gifts) {
      const key = `truco.gift.${kind === 'decks' ? '' : `${kind}.`}${d.id}.${profile.id}`
      try {
        if (localStorage.getItem(key)) continue
        localStorage.setItem(key, '1')
      } catch {
        continue
      }
      addNew(profile.id, kind, d.id)
    }
  }, [profile.id])
  const [quitting, setQuitting] = useState(false) // cartel de "¿Abandonar la partida?" contra la máquina

  // Amigos
  const [friends, setFriends] = useState({ friends: [], incoming: [], outgoing: [] })
  const reloadFriends = useCallback(() => api.friendsData(profile.id).then(setFriends).catch(() => {}), [profile.id])
  useEffect(() => {
    reloadFriends()
    const t = setInterval(reloadFriends, 20000)
    const unsub = api.subscribeFriendships(profile.id, () => reloadFriends())
    return () => {
      clearInterval(t)
      unsub()
    }
  }, [reloadFriends, profile.id])

  // Partidas online: lista inicial + cambios en tiempo real
  const [rooms, setRooms] = useState({})
  const [people, setPeople] = useState({ [profile.id]: profile })
  const upsertRoom = useCallback(
    (v) => v && setRooms((r) => (r[v.id] && r[v.id].version > v.version ? r : { ...r, [v.id]: v })),
    []
  )
  // Saca una sala de la lista (salí, rechacé o el servidor ya no me tiene ahí)
  const dropRoom = useCallback(
    (id) =>
      setRooms((r) => {
        if (!r[id]) return r
        const { [id]: _gone, ...rest } = r
        return rest
      }),
    []
  )
  // Lista completa desde el servidor: las salas de las que me sacaron (o que se borraron) desaparecen.
  // El tiempo real solo avisa altas y cambios, no cuando se borra mi vista de una sala.
  const reloadRooms = useCallback(
    () =>
      api
        .myRooms(profile.id)
        .then((list) =>
          setRooms((r) =>
            Object.fromEntries(list.map((v) => [v.id, r[v.id] && r[v.id].version > v.version ? r[v.id] : v]))
          )
        )
        .catch(() => {}),
    [profile.id]
  )
  useEffect(() => {
    reloadRooms()
    // Cada tanto y al volver a la app: así desaparecen las invitaciones a salas donde ya no tengo lugar
    const t = setInterval(reloadRooms, 15000)
    const onVisible = () => document.visibilityState === 'visible' && reloadRooms()
    document.addEventListener('visibilitychange', onVisible)
    const unsub = api.subscribeRooms(profile.id, upsertRoom)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
      unsub()
    }
  }, [profile.id]) // eslint-disable-line react-hooks/exhaustive-deps
  // "Te toca": si la app queda en segundo plano con una partida online en juego, el servidor avisa
  const playingRef = useRef(false)
  playingRef.current = Object.values(rooms).some((r) => r.status === 'playing')
  useEffect(() => {
    let marked = true // por si quedó una marca de antes (la app se cerró sin volver)
    const sync = () => {
      const away = document.visibilityState === 'hidden' && playingRef.current
      if (away === marked) return
      marked = away
      api.setAway(profile.id, away).catch(() => {})
    }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => document.removeEventListener('visibilitychange', sync)
  }, [profile.id])

  // Al volver a la lista de partidas, se actualiza
  useEffect(() => {
    if (screen.name === 'online' || screen.name === 'home') reloadRooms()
  }, [screen.name]) // eslint-disable-line react-hooks/exhaustive-deps

  // Administradores: reportes y mensajes de contacto sin resolver (campanita y contador del escudo)
  const inbox = useAdminInbox(admin)

  // Nombres y fotos de quienes aparecen en las salas (y de quienes mandaron un reporte)
  const roomUserIds = useMemo(
    () => [
      ...new Set([
        ...Object.values(rooms).flatMap((r) => r.seats.filter((s) => s.userId).map((s) => s.userId)),
        ...inbox.reports.map((r) => r.user_id).filter(Boolean),
      ]),
    ],
    [rooms, inbox.reports]
  )
  useEffect(() => {
    const missing = roomUserIds.filter((id) => !people[id])
    if (missing.length)
      api.profilesByIds(missing).then((ps) => setPeople((p) => ({ ...p, ...Object.fromEntries(ps.map((x) => [x.id, x])) })))
  }, [roomUserIds]) // eslint-disable-line react-hooks/exhaustive-deps

  // Notificaciones (aviso arriba + campanita)
  const notif = useNotifications({ profile, friends, rooms: Object.values(rooms), people, inbox })
  const notifHandlers = {
    onOpenAdmin: (tab) => go('admin', { tab }),
    onAcceptFriend: (id) => api.acceptFriend(id).then(reloadFriends).catch(() => {}),
    onRejectFriend: (id) => api.removeFriendship(id).then(reloadFriends).catch(() => {}),
    onOpenRoom: (id) => go('room', { roomId: id }),
    // Cerrar una invitación: es como decir "No puedo" (si la sala ya no existe, solo se borra)
    onDismissInvite: (id) => {
      dropRoom(id)
      api.declineRoom(id).catch(() => api.dismissRoom(id).catch(() => {}))
    },
  }
  const withToast = (node) => (
    <>
      {node}
      <Toast notif={notif} {...notifHandlers} />
    </>
  )

  const openRoom = (view) => {
    setRooms((r) => ({ ...r, [view.id]: view }))
    go('room', { roomId: view.id })
  }

  // Para el "tiempo jugado" de las estadísticas
  const inGame =
    (screen.name === 'local' && Boolean(local.match) && local.match.winner === null) ||
    (screen.name === 'room' && rooms[screen.roomId]?.status === 'playing')
  useEffect(() => setPlaying(inGame), [inGame])

  // Música de fondo: en el inicio, los menús y las salas de espera; en la mesa no
  const atTable =
    (screen.name === 'local' && Boolean(local.match)) ||
    (screen.name === 'room' && ['playing', 'finished'].includes(rooms[screen.roomId]?.status))
  useEffect(() => setMusicWanted(!atTable), [atTable])
  useEffect(() => () => setMusicWanted(false), [])

  // ----- Pantallas -----
  if (screen.name === 'local' && local.match) {
    const n = local.match.config.players
    const rival = local.rival
    return withToast(
      <div className="screen screen-game">
        <Table
          view={local.view}
          me={local.me}
          mesa={local.match.config.mesa}
          deck={local.match.config.deck}
          ask={local.ask}
          actions={legalActions(local.match, local.me)}
          names={rival ? ['Vos', rival.name] : LOCAL_NAMES[n]}
          profiles={rival ? [profile, rivalProfile(rival)] : undefined}
          bubbles={local.bubbles}
          chatBubbles={local.talkBubbles}
          onAct={(a) => local.act(local.me, a)}
          onNextHand={local.nextHand}
          onRestart={() => local.restart(local.match.config)}
          matchExtra={
            <>
              <CoinResult award={local.award} won={local.match.winner === 0} />
              {rival && <RivalResult rival={rival} won={local.match.winner === 0} onPlay={(opts) => local.restart(opts)} />}
            </>
          }
          onQuit={() => (local.quit(), go('home'))}
          onBack={() => go('home')}
          timer={local.timer}
          coach={learnerOn()}
          headerExtra={
            local.match.winner === null && (
              <button className="chip chip-back chip-icon" onClick={() => setQuitting(true)} aria-label="Abandonar la partida" title="Abandonar">
                <Icon name="flag" size={16} strokeWidth={2} />
              </button>
            )
          }
        />
        {quitting && local.match.winner === null && (
          <AbandonSheet
            text="La partida se da por perdida y gana la máquina."
            onCancel={() => setQuitting(false)}
            onConfirm={() => (local.forfeit(), setQuitting(false))}
          />
        )}
      </div>
    )
  }

  if (screen.name === 'room' && rooms[screen.roomId]) {
    return withToast(
      <div className="screen screen-game">
        <OnlineRoom
          room={rooms[screen.roomId]}
          profile={profile}
          people={people}
          onView={upsertRoom}
          onOpenPlayer={openPlayer}
          onGone={() => (dropRoom(screen.roomId), go('online'))}
          onBack={() => go('online')}
        />
      </div>
    )
  }

  if (screen.name === 'friends') {
    return withToast(
      <div className="screen">
        <Friends
          profile={profile}
          data={friends}
          reload={reloadFriends}
          onPlayWith={(p) => go('new', { preset: p })}
          onOpenPlayer={openPlayer}
          onBack={() => go('online')}
        />
      </div>
    )
  }

  if (screen.name === 'new') {
    return withToast(
      <div className="screen">
        <NewOnline
          friends={friends.friends}
          preset={screen.preset}
          onCreate={async (opts) => openRoom(await api.createRoom(opts))}
          onBack={() => go('online')}
        />
      </div>
    )
  }

  if (screen.name === 'cpu') {
    return withToast(
      <div className="screen">
        <CpuSetup
          saved={local.match && local.match.winner === null ? local.match : null}
          onResume={() => go('local')}
          onStart={(opts) => (local.restart(opts), go('local'))}
          onBack={() => go('home')}
        />
      </div>
    )
  }

  if (screen.name === 'online') {
    return withToast(
      <div className="screen">
        <OnlineHome
          profile={profile}
          friends={friends}
          rooms={Object.values(rooms)}
          onNew={() => go('new')}
          onFriends={() => go('friends')}
          onOpenRoom={(id) => go('room', { roomId: id })}
          onJoinCode={async (code) => openRoom(await api.joinRoom({ code }))}
          onJoinTable={async (roomId, partnerId) => openRoom(await api.joinRoom({ roomId, partnerId }))}
          onRanking={() => go('ranking', { from: 'online' })}
          onBack={() => go('home')}
        />
      </div>
    )
  }

  if (screen.name === 'player') {
    return withToast(
      <div className="screen">
        <PlayerProfile
          key={screen.userId}
          userId={screen.userId}
          me={profile}
          friends={friends}
          reloadFriends={reloadFriends}
          onPlayWith={(p) => go('new', { preset: p })}
          onBack={() => setScreen(screen.back ?? { name: 'home' })}
        />
      </div>
    )
  }

  if (screen.name === 'ranking') {
    return withToast(
      <div className="screen">
        <RankingScreen profile={profile} onOpenPlayer={openPlayer} onBack={() => go(screen.from ?? 'home')} />
      </div>
    )
  }

  if (screen.name === 'admin' && admin) {
    return withToast(
      <div className="screen">
        <Admin
          key={screen.tab ?? ''}
          profile={profile}
          tab={screen.tab}
          inbox={inbox}
          onBack={() => go('home')}
          onOpenPlayer={openPlayer}
        />
      </div>
    )
  }

  if (screen.name === 'collection') {
    return withToast(
      <div className="screen">
        <Collection profile={profile} onProfile={setProfile} onBack={() => go(screen.from ?? 'home')} onShop={() => go('shop', { from: 'collection' })} />
      </div>
    )
  }

  if (screen.name === 'shop') {
    return withToast(
      <div className="screen">
        <Shop profile={profile} onBack={() => go(screen.from ?? 'home')} onCollection={() => go('collection', { from: 'shop' })} />
      </div>
    )
  }

  if (screen.name === 'contact') {
    return withToast(
      <div className="screen">
        <Contact profile={profile} onBack={() => go(screen.from ?? 'home')} />
      </div>
    )
  }

  if (screen.name === 'settings') {
    return withToast(
      <div className="screen">
        <Settings
          profile={profile}
          onProfile={setProfile}
          onBack={() => go(screen.from ?? 'home')}
          onContact={() => go('contact', { from: 'settings' })}
        />
      </div>
    )
  }

  if (screen.name === 'profile') {
    return withToast(
      <div className="screen">
        <Profile profile={profile} onChange={setProfile} onBack={() => go('home')} onRanking={() => go('ranking', { from: 'profile' })} onSettings={() => go('settings', { from: 'profile' })} onContact={() => go('contact', { from: 'profile' })} />
      </div>
    )
  }

  return withToast(
    <div className="screen">
      <Home
        profile={profile}
        friends={friends}
        rooms={Object.values(rooms)}
        local={local}
        onCpu={() => go('cpu')}
        onCollection={() => go('collection')}
        onShop={() => go('shop')}
        onOnline={() => go('online')}
        onRanking={() => go('ranking', { from: 'home' })}
        onOpenPlayer={openPlayer}
        onProfile={() => go('profile')}
        onSettings={() => go('settings', { from: 'home' })}
        onAdmin={admin ? () => go('admin') : null}
        adminCount={inbox.total}
        onOpenRoom={(id) => go('room', { roomId: id })}
        onDismissInvite={notifHandlers.onDismissInvite}
        people={people}
        notif={notif}
        notifHandlers={notifHandlers}
      />
      <Gifts profile={profile} />
      <InviteWelcome profile={profile} />
    </div>
  )
}

/** Prender o apagar la música desde el inicio (lo mismo que en Configuración → App). */
function MusicButton() {
  const [on, setOn] = useMusicEnabled()
  return (
    <button
      className={`music-toggle ${on ? '' : 'is-off'}`}
      onClick={() => setOn(!on)}
      aria-label={on ? 'Apagar la música' : 'Prender la música'}
      aria-pressed={on}
    >
      <Icon name={on ? 'music' : 'music-off'} size={20} strokeWidth={1.8} />
    </button>
  )
}

function Home({ profile, friends, rooms, local, onCpu, onCollection, onShop, onOnline, onRanking, onOpenPlayer, onProfile, onSettings, onAdmin, adminCount = 0, onOpenRoom, onDismissInvite, people, notif, notifHandlers }) {
  const invites = rooms.filter((r) => r.status === 'waiting' && r.seats[r.mySeat]?.type === 'user' && !r.seats[r.mySeat].joined)
  const playing = rooms.filter((r) => r.status === 'playing' && !r.seats[r.mySeat]?.left).length
  const hostName = (r) => {
    const p = people[r.seats[r.mySeat]?.invitedBy ?? r.hostId]
    return p ? displayName(p) : 'Un amigo'
  }
  const localOn = local.match && local.match.winner === null
  const newItems = useNewItems(profile.id).length // compras que todavía no viste en la colección
  const onlineSub = playing
    ? `${playing} ${playing === 1 ? 'partida' : 'partidas'} en curso`
    : friends.incoming.length
      ? `${friends.incoming.length} ${friends.incoming.length === 1 ? 'pedido' : 'pedidos'} de amistad`
      : 'Mesas con otros jugadores. Suman puntos'

  return (
    <main className="home">
      <header className="home-top">
        <Logo small />
        <span className="top-actions">
          <Bell notif={notif} {...notifHandlers} />
          {onAdmin && (
            <button
              className="bell bell-admin"
              onClick={onAdmin}
              aria-label={`Administrar${adminCount ? `: ${adminCount} sin resolver` : ''}`}
            >
              <Icon name="shield" size={22} strokeWidth={1.8} />
              {adminCount > 0 && <span className="badge bell-badge">{adminCount}</span>}
            </button>
          )}
          <button className="bell" onClick={onSettings} aria-label="Configuración">
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path
                d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-2.5a7.6 7.6 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.3 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.3 2.5h4l.3-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6Z"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          </button>
          <button className="me" onClick={onProfile} aria-label="Mi perfil">
            <Avatar profile={profile} size={40} />
          </button>
        </span>
      </header>
      <div className="greeting-row">
        <p className="greeting">Hola, {profile.first_name || profile.username}. ¿Una mano?</p>
        <CoinBalance />
        <MusicButton />
      </div>

      <InstallBanner />
      <PushBanner />

      {invites.length > 0 && (
        <section className="panel invites">
          <h3>Te invitaron</h3>
          {invites.map((r) => (
            <div key={r.id} className="invite-row">
              <button className="room-row is-invite" onClick={() => onOpenRoom(r.id)}>
                <span>
                  <b>{hostName(r)}</b>{' '}
                  {r.visibility === 'public'
                    ? 'te eligió de compañero en una mesa pública'
                    : `te invitó a ${r.players === 2 ? 'un mano a mano' : 'jugar de a cuatro'}`}
                </span>
                <span className="tag tag-gold">Ver</span>
              </button>
              <button className="notif-close invite-close" onClick={() => onDismissInvite(r.id)} aria-label="Rechazar la invitación">
                ×
              </button>
            </div>
          ))}
        </section>
      )}

      <EmailReminder
        userId={profile.id}
        onOpen={() => {
          try {
            localStorage.setItem('truco.settingsTab', 'cuenta')
          } catch {
            /* sin storage */
          }
          onSettings()
        }}
      />
      <HomeRanking
        profile={profile}
        refresh={rooms.filter((r) => r.status === 'finished').length}
        onOpen={onRanking}
        onOpenPlayer={onOpenPlayer}
      />

      <nav className="categories">
        <button className="category" onClick={onCpu}>
          <span className="category-icon" aria-hidden="true">
            <Icon name="robot" size={32} strokeWidth={1.6} />
          </span>
          <span className="category-text">
            <span className="mode-title">Contra la máquina</span>
            <span className="mode-sub">
              {localOn
                ? `Partida empezada: ${local.match.score[0]} a ${local.match.score[1]}`
                : 'Mano a mano o de a cuatro, a tu ritmo'}
            </span>
          </span>
          <span className="category-arrow" aria-hidden="true">›</span>
        </button>
        <button className="category category-online" onClick={onOnline}>
          <span className="category-icon" aria-hidden="true">
            <Icon name="globe" size={32} strokeWidth={1.6} />
          </span>
          <span className="category-text">
            <span className="mode-title">
              Online
              {friends.incoming.length > 0 && <span className="badge">{friends.incoming.length}</span>}
            </span>
            <span className="mode-sub">{onlineSub}</span>
          </span>
          <span className="category-arrow" aria-hidden="true">›</span>
        </button>
        <button className="category category-collection" onClick={onCollection}>
          <span className="category-icon" aria-hidden="true">
            <Icon name="chest" size={32} strokeWidth={1.6} />
          </span>
          <span className="category-text">
            <span className="mode-title">
              Colección
              {newItems > 0 && <span className="badge">{newItems}</span>}
            </span>
            <span className="mode-sub">Tus voces, barajas, mesas y más</span>
          </span>
          <span className="category-arrow" aria-hidden="true">›</span>
        </button>
        <button className="category category-shop" onClick={onShop}>
          <span className="category-icon" aria-hidden="true">
            <Icon name="shop" size={32} strokeWidth={1.6} />
          </span>
          <span className="category-text">
            <span className="mode-title">
              Tienda <span className="tag tag-offer">Oferta del día</span>
            </span>
            <span className="mode-sub">Mesas y barajas nuevas con tus trucoins</span>
          </span>
          <span className="category-arrow" aria-hidden="true">›</span>
        </button>
        <button className="category category-ranked" disabled>
          <span className="category-icon" aria-hidden="true">
            <Icon name="trophy" size={32} strokeWidth={1.6} />
          </span>
          <span className="category-text">
            <span className="mode-title">Competitivo</span>
            <span className="mode-sub">Mano a mano con gente de tu nivel</span>
          </span>
          <span className="tag">Pronto</span>
        </button>
      </nav>
    </main>
  )
}

function Profile({ profile, onChange, onBack, onRanking, onSettings, onContact }) {
  const stats = usePlayerStats(profile.id)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [inviting, setInviting] = useState(false)
  const onPhoto = async (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setBusy(true)
    setMsg('')
    try {
      onChange(await api.uploadAvatar(profile.id, file))
      setMsg('Foto actualizada.')
    } catch (err) {
      setMsg(err.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="profile">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <label className="photo-btn">
        <Avatar profile={profile} size={112} />
        <span className="photo-badge">{busy ? '…' : <Icon name="camera" size={22} strokeWidth={2} />}</span>
        <input type="file" accept="image/*" hidden onChange={onPhoto} />
      </label>
      <PlayerHeader profile={profile} country={stats?.country} hideAvatar />
      <ProfileExtras profile={profile} />
      {msg && <p className="muted center">{msg}</p>}
      <LevelPanel rating={stats} onOpenRanking={onRanking} />
      <StatsGrid stats={stats} />
      <button className="profile-invite" onClick={() => setInviting(true)}>
        <Icon name="users" size={26} strokeWidth={1.8} />
        <span>
          <b>Invitá amigos</b>
          <span className="small">Por cada uno que se sume, los dos ganan {INVITE_PRIZE} trucoins</span>
        </span>
        <span aria-hidden="true">›</span>
      </button>
      <button className="btn btn-ghost" onClick={onSettings}>
        <Icon name="gear" size={20} /> Configuración
      </button>
      {inviting && <InviteSheet profile={profile} onClose={() => setInviting(false)} />}
      <p className="credits">
        Naipes: dibujos de{' '}
        <a href="https://commons.wikimedia.org/wiki/User:Basquetteur" target="_blank" rel="noreferrer">
          Basquetteur
        </a>{' '}
        (Wikimedia Commons), con licencia{' '}
        <a href="https://creativecommons.org/licenses/by-sa/3.0/deed.es" target="_blank" rel="noreferrer">
          CC BY-SA 3.0
        </a>
        . Adaptados a imágenes livianas. Música:{' '}
        {TRACKS.map((t, i) => (
          <span key={t.file}>
            {i > 0 && ', '}
            <a href={t.url} target="_blank" rel="noreferrer">
              {t.title}
            </a>{' '}
            de {t.author}
          </span>
        ))}{' '}
        (RedPanal), con licencia{' '}
        <a href="https://creativecommons.org/licenses/by-sa/4.0/deed.es" target="_blank" rel="noreferrer">
          CC BY-SA 4.0
        </a>
        . <a href="./terminos.html">Términos</a> · <a href="./privacidad.html">Privacidad</a> ·{' '}
        <a
          href="./?contacto"
          onClick={(e) => {
            e.preventDefault()
            onContact()
          }}
        >
          Contacto
        </a>
      </p>
      <MiniaSign />
    </main>
  )
}
