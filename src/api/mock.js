// Backend simulado para probar sin Supabase: `npm run dev:mock`.
// Todo vive en localStorage; la sesión es por pestaña (sessionStorage), así se
// pueden abrir dos pestañas con dos usuarios y jugar entre ellos.
import { normalizeUsername, normalizeEmail, looksLikeEmail, validateSignUp, validateEmail, resizeImage } from './shared.js'
import * as rooms from '../server/rooms.js'
import { rateRoom, rankingDay, rivalPairs, pairLimitSkip, pairsToCount, LEVEL_MIN, MAX_LEVEL } from '../server/ranking.js'

export const configured = true
const KEY = 'truco.mockdb'
const SESSION = 'truco.mock.session'
const authListeners = new Set()
const roomListeners = new Set()
const wait = () => new Promise((r) => setTimeout(r, 80))
const net = async () => {
  await wait()
  if (!navigator.onLine) throw new Error('Sin conexión. Revisá internet y probá de nuevo.')
}

function db() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY))
    if (d) return d
  } catch {
    /* nada */
  }
  return { users: {}, profiles: {}, friendships: [], rooms: {}, views: {}, seq: 1 }
}
function save(d) {
  localStorage.setItem(KEY, JSON.stringify(d))
  notifyRooms()
}
const session = () => sessionStorage.getItem(SESSION)

// ---------- Cuenta ----------
export async function getSessionUser() {
  const id = session()
  return id ? { id } : null
}
export function onAuthChange(cb) {
  authListeners.add(cb)
  return () => authListeners.delete(cb)
}
const emitAuth = (u) => authListeners.forEach((cb) => cb(u))

export async function signIn(raw, password) {
  await net()
  const ident = normalizeUsername(raw)
  const u = Object.values(db().users).find((x) => (looksLikeEmail(ident) ? x.email === ident : x.username === ident))
  if (!u || u.password !== password) throw new Error('Usuario o contraseña incorrectos.')
  sessionStorage.setItem(SESSION, u.id)
  emitAuth({ id: u.id })
  return { id: u.id }
}
function checkSignUp({ username: raw, password, firstName = '', lastName = '', email: rawEmail = '' }) {
  const username = normalizeUsername(raw)
  const email = normalizeEmail(rawEmail)
  if (!email) throw new Error('Falta el mail: lo vas a necesitar si te olvidás la contraseña.')
  const invalid = validateSignUp({ username, password, firstName, lastName }) || validateEmail(email)
  if (invalid) throw new Error(invalid)
  const d = db()
  if (Object.values(d.users).some((x) => x.username === username)) throw new Error('Ese usuario ya existe. Elegí otro.')
  if (Object.values(d.users).some((x) => x.email === email)) throw new Error('Ese mail ya está en uso en otra cuenta.')
  return { username, email, password, firstName: firstName.trim(), lastName: lastName.trim() }
}
export async function sendSignupCode(form) {
  await net()
  return checkSignUp(form).email
}
export async function signUpWithCode(form, code) {
  await net()
  checkCode(code)
  const { username, email, password, firstName, lastName } = checkSignUp(form)
  const d = db()
  const id = crypto.randomUUID()
  d.users[id] = { id, username, password, email, emailVerified: true }
  d.profiles[id] = { id, username, first_name: firstName || null, last_name: lastName || null, avatar_url: null }
  save(d)
  sessionStorage.setItem(SESSION, id)
  emitAuth({ id })
  return { id }
}
export async function signInWithGoogle() {
  throw new Error('En el modo de prueba no se puede entrar con Google.')
}
export async function linkGoogle() {
  throw new Error('En el modo de prueba no se puede vincular Google.')
}
export async function authInfo() {
  return { password: true, google: false, googleEmail: null }
}
export async function signOut() {
  sessionStorage.removeItem(SESSION)
  emitAuth(null)
}
// En el modo de prueba no se mandan mails: el código siempre es 123456
const MOCK_CODE = '123456'
const checkCode = (code) => {
  if (String(code).trim() !== MOCK_CODE) throw new Error('Código incorrecto. (En el modo de prueba es 123456.)')
}
export async function getMyEmail(id) {
  await net()
  const u = db().users[id]
  return { email: u?.email || '', verified: Boolean(u?.email && u?.emailVerified) }
}
export async function sendEmailCode(rawEmail) {
  await net()
  const email = normalizeEmail(rawEmail)
  if (!email) throw new Error('Escribí tu mail.')
  const invalid = validateEmail(email)
  if (invalid) throw new Error(invalid)
  const me = session()
  if (Object.values(db().users).some((x) => x.id !== me && x.email === email)) throw new Error('Ese mail ya está en uso en otra cuenta.')
  return email
}
export async function confirmEmail(rawEmail, code) {
  await net()
  checkCode(code)
  const d = db()
  d.users[session()].email = normalizeEmail(rawEmail)
  d.users[session()].emailVerified = true
  save(d)
  return { email: normalizeEmail(rawEmail), verified: true }
}
export async function sendRecoveryCode() {
  await net()
}
export async function recoverPassword(ident, code, password) {
  await net()
  checkCode(code)
  if (password.length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.')
  const d = db()
  const id = normalizeEmail(ident)
  const u = Object.values(d.users).find((x) => x.username === id || (x.email === id && x.emailVerified))
  if (!u) throw new Error('El código venció. Pedí uno nuevo.')
  u.password = password
  save(d)
  return signIn(u.username, password)
}
export async function getProfile(id) {
  await net()
  return db().profiles[id]
}
export async function profilesByIds(ids) {
  const d = db()
  return ids.map((id) => d.profiles[id]).filter(Boolean)
}
export async function updateMyBio(id, { bio, links }) {
  await net()
  const d = db()
  d.profiles[id] = { ...d.profiles[id], truco_bio: bio || null, truco_links: links }
  save(d)
  return d.profiles[id]
}
export async function friendCount(id) {
  return db().friendships.filter((f) => f.status === 'accepted' && (f.requester === id || f.addressee === id)).length
}
// ---------- Trucoins (modo de prueba: sin tope ni controles) ----------
const SHOP = [
  { kind: 'voices', item_id: 'martin', price: 250 },
  { kind: 'voices', item_id: 'denis', price: 250 },
  { kind: 'voices', item_id: 'melani', price: 250 },
  { kind: 'mesas', item_id: 'bodegon', price: 400 },
  { kind: 'mesas', item_id: 'poker', price: 400 },
  { kind: 'mesas', item_id: 'campo', price: 400 },
  { kind: 'mesas', item_id: 'cafe', price: 400 },
  { kind: 'mesas', item_id: 'club', price: 400 },
  { kind: 'mesas', item_id: 'medianoche', price: 600 },
  { kind: 'mesas', item_id: 'tango', price: 600 },
  { kind: 'mesas', item_id: 'playa', price: 600 },
  { kind: 'mesas', item_id: 'parrilla', price: 600 },
  { kind: 'mesas', item_id: 'quincho', price: 400 },
  { kind: 'mesas', item_id: 'tribuna', price: 600 },
  { kind: 'mesas', item_id: 'fileteado', price: 600 },
  { kind: 'mesas', item_id: 'oficina', price: 400 },
  { kind: 'decks', item_id: 'neon', price: 1000 },
  { kind: 'decks', item_id: 'deco', price: 1000 },
  { kind: 'decks', item_id: 'boca', price: 1000 },
  { kind: 'decks', item_id: 'river', price: 1000 },
  { kind: 'decks', item_id: 'celeste', price: 1000 },
  { kind: 'decks', item_id: 'fileteado', price: 1000 },
  { kind: 'decks', item_id: 'racing', price: 1000 },
  { kind: 'decks', item_id: 'independiente', price: 1000 },
  { kind: 'decks', item_id: 'sanlorenzo', price: 1000 },
  { kind: 'decks', item_id: 'gaucho', price: 1000 },
  { kind: 'dialogs', item_id: 'neon', price: 300 },
  { kind: 'dialogs', item_id: 'fuego', price: 300 },
  { kind: 'dialogs', item_id: 'historieta', price: 300 },
  { kind: 'dialogs', item_id: 'fileteado', price: 300 },
  { kind: 'dialogs', item_id: 'pizarra', price: 300 },
  { kind: 'dialogs', item_id: 'trapo', price: 300 },
  { kind: 'consumables', item_id: 'envion', price: 75 },
  { kind: 'consumables', item_id: 'doble', price: 150 },
  { kind: 'consumables', item_id: 'racha', price: 200 },
]
const BOOSTS = { envion: [1.5, 5], doble: [2, 5], racha: [3, 3] }
export async function myConsumables() {
  return Object.entries(db().consumables ?? {}).map(([item_id, qty]) => ({ item_id, qty }))
}
export async function myBoost() {
  const b = db().boost
  return b?.wins_left > 0 ? b : null
}
export async function activateBoost(itemId) {
  const d = db()
  if (d.boost?.wins_left > 0) throw new Error('Ya tenés un multiplicador activo: terminalo antes de usar otro')
  if (!d.consumables?.[itemId]) throw new Error('No tenés ese consumible')
  d.consumables[itemId]--
  d.boost = { item_id: itemId, mult: BOOSTS[itemId][0], wins_left: BOOSTS[itemId][1] }
  save(d)
  return d.boost
}
export async function wallet() {
  return db().coins ?? 0
}
// Historial de prueba (uno solo, como el saldo)
function logCoins(d, { amount, base = amount, reason, ref = null }) {
  d.coinHistory = [...(d.coinHistory ?? []), { amount, base, reason, ref, created_at: new Date().toISOString() }].slice(-100)
}
export async function coinHistory(limit = 50) {
  return [...(db().coinHistory ?? [])].reverse().slice(0, limit)
}
export async function awardCoins({ mode, level, target, rival }) {
  const d = db()
  const amount = mode === 'libre' ? { facil: 1, normal: 3, dificil: 5 }[level] * (target >= 30 ? 2 : 1) : 10
  d.coins = (d.coins ?? 0) + amount
  logCoins(d, { amount, reason: mode, ref: mode === 'escalera' ? rival : null })
  save(d)
  return { amount, reason: mode, balance: d.coins, left_today: 50 }
}
export async function shopItems() {
  return SHOP
}
export async function dailyOffer() {
  const s = SHOP[new Date().getDate() % SHOP.length]
  const end = new Date()
  end.setHours(24, 0, 0, 0)
  const owned = (db().items ?? []).some((i) => i.kind === s.kind && i.item_id === s.item_id)
  return { ...s, offer_price: Math.round(s.price * 0.7), ends_at: end.toISOString(), owned }
}
export async function buyItem(kind, itemId) {
  const d = db()
  if (kind === 'consumables' && (await consumableBoughtToday())) throw new Error('Ya compraste un consumible hoy: mañana podés comprar otro')
  const item = SHOP.find((x) => x.kind === kind && x.item_id === itemId)
  const offer = await dailyOffer()
  const cost = offer.kind === kind && offer.item_id === itemId ? offer.offer_price : item.price
  if ((d.coins ?? 0) < cost) throw new Error('No te alcanzan las trucoins')
  d.coins -= cost
  logCoins(d, { amount: -cost, reason: 'compra', ref: `${kind}:${itemId}` })
  if (kind === 'consumables') d.consumables = { ...d.consumables, [itemId]: (d.consumables?.[itemId] ?? 0) + 1 }
  else d.items = [...(d.items ?? []), { kind, item_id: itemId, source: 'tienda' }]
  save(d)
  return { balance: d.coins }
}
export async function setMyCollection(id, collection) {
  const d = db()
  d.profiles[id] = { ...d.profiles[id], truco_collection: collection }
  save(d)
  return d.profiles[id]
}
export async function myItems() {
  return db().items ?? []
}
export async function setMyVoice(id, voice) {
  const d = db()
  d.profiles[id] = { ...d.profiles[id], truco_voice: voice }
  save(d)
  return d.profiles[id]
}
export async function updateMyProfile(id, { first_name, last_name }) {
  await net()
  const d = db()
  const clean = (x) => (x ?? '').trim() || null
  d.profiles[id] = { ...d.profiles[id], first_name: clean(first_name), last_name: clean(last_name) }
  save(d)
  return d.profiles[id]
}
export async function changePassword(username, current, next) {
  await net()
  if (next.length < 6) throw new Error('La contraseña nueva tiene que tener al menos 6 caracteres.')
  const d = db()
  const u = Object.values(d.users).find((x) => x.username === username)
  if (!u || u.password !== current) throw new Error('La contraseña actual no es correcta.')
  u.password = next
  save(d)
}
export const DEFAULT_SETTINGS = { country: null, private_profile: false, notify_invites: true, notify_friends: true, notify_turn: true, notify_news: true, notify_signups: true }
export async function getSettings(userId) {
  await net()
  return { ...DEFAULT_SETTINGS, ...db().settings?.[userId] }
}
export async function saveSettings(userId, patch) {
  await net()
  const d = db()
  d.settings ??= {}
  d.settings[userId] = { ...DEFAULT_SETTINGS, ...d.settings[userId], ...patch, user_id: userId }
  save(d)
  return d.settings[userId]
}
export async function pushSubscribe() {}
export async function pushUnsubscribe() {}
export async function pushUser() {
  return { ok: true, configured: false, sent: 0 }
}
export async function pushBroadcast() {
  return { ok: true, configured: false, sent: 0 }
}
export async function setAway() {}
export async function pushTest() {
  return { ok: true }
}
export async function uploadAvatar(id, file) {
  await net()
  const blob = await resizeImage(file)
  const url = await new Promise((res) => {
    const fr = new FileReader()
    fr.onload = () => res(fr.result)
    fr.readAsDataURL(blob)
  })
  const d = db()
  d.profiles[id].avatar_url = url
  save(d)
  return d.profiles[id]
}

// ---------- Amigos ----------
export async function searchUsers(query, myId) {
  await net()
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  return Object.values(db().profiles)
    .filter((p) => p.id !== myId && [p.username, p.first_name, p.last_name].some((x) => x?.toLowerCase().includes(q)))
    .slice(0, 20)
}
export async function friendsData(myId) {
  await net()
  const d = db()
  const out = { friends: [], incoming: [], outgoing: [] }
  for (const r of d.friendships) {
    if (r.requester !== myId && r.addressee !== myId) continue
    const item = { friendshipId: r.id, profile: d.profiles[r.requester === myId ? r.addressee : r.requester] }
    if (r.status === 'accepted') out.friends.push(item)
    else if (r.addressee === myId) out.incoming.push(item)
    else out.outgoing.push(item)
  }
  return out
}
export async function sendFriendRequest(myId, otherId) {
  await net()
  const d = db()
  if (d.friendships.some((f) => [f.requester, f.addressee].includes(myId) && [f.requester, f.addressee].includes(otherId)))
    throw new Error('Ya hay un pedido de amistad entre ustedes.')
  d.friendships.push({ id: d.seq++, requester: myId, addressee: otherId, status: 'pending' })
  save(d)
}
export async function acceptFriend(id) {
  await net()
  const d = db()
  d.friendships.find((f) => f.id === id).status = 'accepted'
  save(d)
}
export async function removeFriendship(id) {
  await net()
  const d = db()
  d.friendships = d.friendships.filter((f) => f.id !== id)
  save(d)
}

export function subscribeFriendships(myId, cb) {
  const onStorage = (e) => e.key === KEY && cb()
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

// ---------- Partidas online (el "servidor" corre acá mismo) ----------
function persist(d, room) {
  // Quien ya no está en la mesa pierde su vista (como el servidor): no le queda una invitación colgada
  const before = d.rooms[room.id]
  if (before && d.views[room.id]) {
    const still = new Set(rooms.invitedUserIds(room))
    for (const uid of rooms.invitedUserIds(before)) if (!still.has(uid)) delete d.views[room.id][uid]
  }
  d.rooms[room.id] = room
  // Ranking al terminar una mesa pública (una sola vez)
  d.ratings ??= {}
  d.ratingLog ??= {}
  if (room.status === 'finished' && room.visibility === 'public' && !d.ratingLog[room.id]) {
    d.ratingLog[room.id] = {}
    // Límite del día entre las mismas dos personas
    d.pairGames ??= {}
    const day = rankingDay()
    const pairs = rivalPairs(room)
    const games = Object.fromEntries(pairs.map(([a, b]) => [`${a}|${b}`, d.pairGames[`${day}|${a}|${b}`] ?? 0]))
    const skip = pairLimitSkip(pairs, games)
    const rows = rateRoom(room, d.ratings, { skip })
    for (const [a, b] of pairsToCount(pairs, skip, rows)) d.pairGames[`${day}|${a}|${b}`] = (d.pairGames[`${day}|${a}|${b}`] ?? 0) + 1
    for (const r of rows) {
      const { user_id, delta, level, ...rest } = r
      d.ratings[user_id] = { user_id, ...rest }
      // Nivel 14: la baraja Ancho de espada (como el servidor; en el modo de prueba los ítems son de esta pestaña)
      if (user_id === session() && r.points >= LEVEL_MIN[MAX_LEVEL - 1] && !(d.items ?? []).some((i) => i.kind === 'decks' && i.item_id === 'ancho'))
        d.items = [...(d.items ?? []), { kind: 'decks', item_id: 'ancho', source: 'nivel' }]
      d.ratingLog[room.id][user_id] = { room_id: room.id, user_id, delta, points_after: r.points, level_after: level, created_at: new Date().toISOString() }
    }
    // Trucoins como el servidor: 12 por ganar mano a mano, 10 de a cuatro, 3 por perder; los que abandonaron, nada
    d.coinLog ??= {}
    d.coinLog[room.id] = {}
    const winner = room.match?.winner
    if (winner !== null && winner !== undefined)
      room.seats.forEach((st, i) => {
        if (st.type !== 'user' || st.bot || st.left) return
        const won = i % 2 === winner
        d.coinLog[room.id][st.userId] = { amount: won ? (room.players === 4 ? 10 : 12) : 3, won, claimed: false }
      })
  }
  for (const uid of rooms.invitedUserIds(room)) {
    d.views[room.id] ??= {}
    if (d.views[room.id][uid] !== 'dismissed') d.views[room.id][uid] = rooms.viewForUser(room, uid)
  }
  save(d)
}
/** Una mesa a la vez: sale de las otras salas que no arrancaron (como el servidor). */
function leaveOtherWaiting(d, userIds, keepId) {
  for (const room of Object.values(d.rooms)) {
    if (room.id === keepId || room.status !== 'waiting') continue
    for (const uid of userIds) {
      const seat = rooms.seatOf(room, uid)
      if (seat === -1 || !room.seats[seat].joined) continue
      persist(d, rooms.leaveRoom(d.rooms[room.id], uid))
      if (d.views[room.id]) delete d.views[room.id][uid]
    }
  }
  save(d)
}
const startedIds = (prev, room) => (prev.status === 'waiting' && room.status === 'playing' ? rooms.humanUserIds(room) : [])
const me = () => {
  const id = session()
  if (!id) throw new Error('Iniciá sesión para jugar online.')
  return id
}

export async function createRoom({ players, flor, target, visibility, seats, partnerId }) {
  await net()
  const d = db()
  const uid = me()
  const room = rooms.createRoom({ id: crypto.randomUUID(), code: rooms.newCode(), hostId: uid, players, flor, target, visibility, seats, partnerId })
  persist(d, room)
  leaveOtherWaiting(d, [uid], room.id)
  return rooms.viewForUser(room, uid)
}
export async function joinRoom({ roomId, code, partnerId }) {
  await net()
  const d = db()
  const prev = roomId ? d.rooms[roomId] : Object.values(d.rooms).find((r) => r.code === String(code).toUpperCase())
  if (!prev) throw new Error('No encontramos esa partida.')
  const room = rooms.joinRoom(prev, me(), Date.now(), { partnerId })
  persist(d, room)
  leaveOtherWaiting(d, [me(), ...startedIds(prev, room)], room.id)
  return rooms.viewForUser(room, me())
}
export async function declineRoom(roomId) {
  await net()
  const d = db()
  const room = rooms.declineRoom(d.rooms[roomId], me())
  persist(d, room)
  delete d.views[roomId][me()]
  save(d)
}
export async function startRoom(roomId) {
  await net()
  const d = db()
  const prev = d.rooms[roomId]
  const room = rooms.startRoom(prev, me())
  persist(d, room)
  leaveOtherWaiting(d, startedIds(prev, room), room.id)
  return rooms.viewForUser(room, me())
}
export async function kickRoom(roomId, userId) {
  await net()
  const d = db()
  const room = rooms.kickRoom(d.rooms[roomId], me(), userId)
  persist(d, room)
  d.views[roomId] ??= {}
  if (d.views[roomId][userId] !== 'dismissed') d.views[roomId][userId] = rooms.kickedView(room, userId)
  save(d)
  return rooms.viewForUser(room, me())
}
export async function actRoom(roomId, action) {
  await net()
  const d = db()
  const room = rooms.actRoom(d.rooms[roomId], me(), action)
  persist(d, room)
  return rooms.viewForUser(room, me())
}
export async function timeoutRoom(roomId) {
  await net()
  const d = db()
  const room = rooms.timeoutRoom(d.rooms[roomId], me())
  persist(d, room)
  return rooms.viewForUser(room, me())
}
export async function leaveRoom(roomId) {
  await net()
  const d = db()
  const room = rooms.leaveRoom(d.rooms[roomId], me())
  persist(d, room)
  delete d.views[roomId][me()]
  save(d)
}
export async function backRoom(roomId) {
  await net()
  const d = db()
  const room = rooms.backRoom(d.rooms[roomId], me())
  persist(d, room)
  return rooms.viewForUser(room, me())
}
export async function openTables() {
  await net()
  return Object.values(db().rooms)
    .map(rooms.lobbyEntry)
    .filter(Boolean)
}
export function subscribeLobby(cb) {
  const onStorage = (e) => e.key === KEY && cb()
  window.addEventListener('storage', onStorage)
  const listener = { myId: null, fire: cb }
  roomListeners.add(listener)
  return () => {
    window.removeEventListener('storage', onStorage)
    roomListeners.delete(listener)
  }
}
export async function getRoomView(roomId, myId) {
  await net()
  const v = db().views[roomId]?.[myId]
  return v && v !== 'dismissed' ? v : null
}
export async function dismissRoom(roomId) {
  const d = db()
  if (d.views[roomId]) d.views[roomId][me()] = 'dismissed'
  save(d)
}
export async function myRooms(myId) {
  await net()
  const d = db()
  return Object.values(d.views)
    .map((byUser) => byUser[myId])
    .filter((v) => v && v !== 'dismissed')
    .sort((a, b) => b.version - a.version)
}
export function subscribeRooms(myId, cb) {
  const fire = () => myRooms(myId).then((list) => list.forEach(cb)).catch(() => {})
  const listener = { myId, fire }
  roomListeners.add(listener)
  const onStorage = (e) => e.key === KEY && fire()
  window.addEventListener('storage', onStorage)
  return () => {
    roomListeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}
function notifyRooms() {
  setTimeout(() => roomListeners.forEach((l) => l.fire()), 0)
}

// Jugadores de ejemplo para probar el buscador
export function seedDemo() {
  const d = db()
  if (Object.keys(d.users).length) return
  for (const [username, f, l] of [
    ['lucia.m', 'Lucía', 'Méndez'],
    ['tomi_r', 'Tomás', 'Ríos'],
    ['caro', 'Carolina', null],
  ]) {
    const id = crypto.randomUUID()
    d.users[id] = { id, username, password: '123456' }
    d.profiles[id] = { id, username, first_name: f, last_name: l, avatar_url: null }
  }
  save(d)
}

// ---------- Ranking ----------
// Mismas reglas de privacidad que las funciones de la base (truco_cards, truco_leaderboard)
const areFriends = (d, a, b) =>
  d.friendships.some((f) => f.status === 'accepted' && [f.requester, f.addressee].includes(a) && [f.requester, f.addressee].includes(b))
function card(d, id) {
  const r = d.ratings?.[id] ?? {}
  const s = d.settings?.[id] ?? {}
  const ok = id === session() || !s.private_profile || areFriends(d, session(), id)
  return {
    user_id: id,
    points: r.points ?? 0,
    games: ok ? r.games ?? 0 : null,
    wins: ok ? r.wins ?? 0 : null,
    streak: ok ? r.streak ?? 0 : null,
    country: ok ? s.country ?? null : null,
    private: Boolean(s.private_profile),
  }
}
export async function ratingsByIds(ids) {
  const d = db()
  return Object.fromEntries(ids.map((id) => [id, card(d, id)]))
}
const ranked = (d) => Object.values(d.ratings ?? {}).filter((r) => r.games > 0) // todos aparecen siempre
export async function leaderboard(limit = 50) {
  const d = db()
  return ranked(d)
    .sort((a, b) => b.points - a.points)
    .slice(0, limit)
    .map((r) => ({ user_id: r.user_id, points: r.points, country: card(d, r.user_id).country }))
}
export async function recentGames(userId, limit = 5) {
  const d = db()
  return Object.entries(d.ratingLog ?? {})
    .filter(([, byUser]) => byUser[userId])
    .map(([roomId, byUser]) => {
      const room = d.rooms[roomId]
      const seat = room?.seats.findIndex((st) => st.type === 'user' && st.userId === userId) ?? -1
      if (seat < 0) return null
      const team = seat % 2
      const others = room.seats.map((st, i) => ({ ...st, i })).filter((st) => st.type === 'user' && st.i !== seat)
      return {
        room_id: roomId,
        played_at: byUser[userId].created_at ?? new Date().toISOString(),
        won: room.match?.winner === team,
        delta: byUser[userId].delta,
        players: room.players,
        target: room.match?.config?.target ?? room.target,
        my_score: room.match?.score?.[team] ?? 0,
        their_score: room.match?.score?.[1 - team] ?? 0,
        rivals: others.filter((st) => st.i % 2 !== team).map((st) => st.userId),
        partner: others.find((st) => st.i % 2 === team)?.userId ?? null,
      }
    })
    .filter(Boolean)
    .sort((a, b) => b.played_at.localeCompare(a.played_at))
    .slice(0, limit)
}
export async function rankPosition(points) {
  return ranked(db()).filter((r) => r.points > points).length + 1
}
export async function ratingChange(roomId, myId) {
  return db().ratingLog?.[roomId]?.[myId] ?? null
}
export async function onlineCoins(roomId, myId) {
  // El saldo de prueba es uno solo (el de esta pestaña): se acredita cuando quien jugó mira el resultado
  const d = db()
  const c = d.coinLog?.[roomId]?.[myId]
  if (!c) return null
  if (!c.claimed && myId === session()) {
    c.mult = 1
    if (c.won && d.boost?.wins_left > 0) {
      c.mult = d.boost.mult
      d.boost.wins_left--
      c.amount = Math.round(c.amount * c.mult)
    }
    c.claimed = true
    d.coins = (d.coins ?? 0) + c.amount
    logCoins(d, { amount: c.amount, base: Math.round(c.amount / c.mult), reason: c.won ? 'online' : 'online-perdida', ref: roomId })
    save(d)
  }
  return { amount: c.amount, mult: c.mult ?? 1 }
}

// ---------- Visitas y administración (modo de prueba: datos inventados) ----------
export async function trackVisit() {}
export async function heartbeat() {}
export async function trackEvent() {}
export async function isAdmin() {
  return true
}
export async function adminUsers() {
  await net()
  const d = db()
  const now = Date.now()
  return Object.values(d.profiles).map((p, i) => {
    const r = d.ratings?.[p.id]
    const u = d.users[p.id] ?? {}
    return {
      ...p,
      email: u.email ?? null,
      email_verified: Boolean(u.emailVerified),
      providers: i % 3 === 1 ? ['google'] : ['email'],
      created_at: new Date(now - (i + 1) * 86400000 * 3).toISOString(),
      last_sign_in_at: new Date(now - i * 3600000 * 5).toISOString(),
      last_seen_at: new Date(now - i * 3600000 * 4).toISOString(),
      play_seconds: (7 - i) * 2300,
      points: r?.points ?? null,
      games: r?.games ?? null,
      wins: r?.wins ?? null,
      rank_pos: r ? Object.values(d.ratings).filter((x) => x.games > 0 && x.points > r.points).length + 1 : null,
      is_admin: p.id === session(),
    }
  })
}
export async function adminStats() {
  await net()
  const days = [...Array(30)].map((_, i) => {
    const day = new Date(Date.now() - (29 - i) * 86400000).toISOString().slice(0, 10)
    return { day, visits: Math.round(8 + 14 * Math.abs(Math.sin(i / 3)) + i / 2), signups: i % 4 === 0 ? 2 : i % 3 === 0 ? 1 : 0 }
  })
  return {
    users_total: Object.keys(db().profiles).length, users_today: 1, users_week: 4, users_month: 9,
    users_google: 3, users_with_email: 4, online_now: 3, online_users: 2, playing_now: 2,
    rooms_playing: 1, rooms_waiting: 1, online_games_total: 37, online_games_today: 4,
    visits_today: 21, visits_yesterday: 34, visits_month: 412, visits_total: 980,
    visitors_today: 12, visitors_month: 133, active_users_today: 8, active_users_month: 41,
    play_hours_month: 57.5, avg_minutes_visit: 11.3, installed_share: 38,
    by_day: days,
    sources: [
      { source: 'Directo', campaign: null, visits: 220, signed: 30 },
      { source: 'instagram', campaign: 'lanzamiento', visits: 120, signed: 14 },
      { source: 'google.com', campaign: null, visits: 50, signed: 5 },
      { source: 'wa.me', campaign: null, visits: 22, signed: 3 },
    ],
    devices: { android: 260, ios: 110, desktop: 42 },
    recent: [
      { at: new Date(Date.now() - 60000).toISOString(), seen: new Date().toISOString(), user: 'pato', name: 'Pato', source: null, device: 'android', minutes: 12 },
      { at: new Date(Date.now() - 900000).toISOString(), seen: new Date(Date.now() - 600000).toISOString(), user: null, name: null, source: 'instagram', device: 'ios', minutes: 3 },
      { at: new Date(Date.now() - 3600000).toISOString(), seen: new Date(Date.now() - 2400000).toISOString(), user: 'lucia', name: 'Lucía', source: 'wa.me', device: 'desktop', minutes: 25 },
    ],
  }
}
export async function adminList() {
  const me = db().profiles[session()]
  return me ? [me] : []
}
export async function adminDeleteUser(userId) {
  await net()
  if (userId === session()) throw new Error('No podés borrar tu propia cuenta desde acá.')
  const d = db()
  delete d.users[userId]
  delete d.profiles[userId]
  if (d.ratings) delete d.ratings[userId]
  save(d)
}
export async function listTasks() {
  return db().tasks ?? []
}
export async function saveTask(task) {
  await net()
  if (task.title !== undefined && !String(task.title).trim()) throw new Error('Ponele un título a la tarea.')
  const d = db()
  d.tasks = d.tasks ?? []
  const now = new Date().toISOString()
  let t = task.id ? d.tasks.find((x) => x.id === task.id) : null
  if (!t) {
    t = { id: (d.tasks.reduce((m, x) => Math.max(m, x.id), 0) || 0) + 1, kind: 'tarea', priority: 'media', status: 'pendiente', description: null, assigned_to: null, created_by: session(), created_at: now, closed_by: null, closed_at: null }
    d.tasks.unshift(t)
  }
  const wasDone = t.status === 'finalizado'
  Object.assign(t, task, { id: t.id, updated_at: now })
  if (t.status === 'finalizado' && !wasDone) Object.assign(t, { closed_by: session(), closed_at: now })
  if (t.status !== 'finalizado') Object.assign(t, { closed_by: null, closed_at: null })
  save(d)
  return t
}
export async function deleteTask(id) {
  const d = db()
  d.tasks = (d.tasks ?? []).filter((t) => t.id !== id)
  save(d)
}

// ---------- Reportes de errores (modo de prueba) ----------
export async function sendReport(message, context = {}) {
  await net()
  const d = db()
  d.reports = d.reports ?? []
  d.reports.unshift({ id: (d.reports[0]?.id ?? 0) + 1, user_id: session(), message: message.trim(), context, status: 'nuevo', created_at: new Date().toISOString() })
  save(d)
}
export async function listReports() {
  return db().reports ?? []
}
export async function setReportStatus(id, status) {
  const d = db()
  const r = (d.reports ?? []).find((x) => x.id === id)
  if (r) r.status = status
  save(d)
  return r
}
export async function replyReport(id, reply) {
  const d = db()
  const r = (d.reports ?? []).find((x) => x.id === id)
  if (!r) throw new Error('Ese reporte ya no existe.')
  if (!reply.trim()) throw new Error('Escribí la respuesta.')
  Object.assign(r, { reply: reply.trim(), replied_at: new Date().toISOString(), reply_seen_at: null, status: 'resuelto' })
  save(d)
  return { ...r }
}
export async function myReportReplies() {
  return (db().reports ?? []).filter((r) => r.user_id === session() && r.reply && !r.reply_seen_at)
}
export async function markReportRepliesSeen(ids) {
  const d = db()
  for (const r of d.reports ?? []) if (ids.includes(r.id)) r.reply_seen_at = new Date().toISOString()
  save(d)
}
export async function deleteReport(id) {
  const d = db()
  d.reports = (d.reports ?? []).filter((r) => r.id !== id)
  save(d)
}

// ---------- Contacto (modo de prueba) ----------
export async function sendContact({ firstName, lastName, email, message }) {
  await net()
  if (!firstName?.trim() || !lastName?.trim()) throw new Error('Escribí tu nombre y tu apellido.')
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email?.trim() ?? '')) throw new Error('Ese mail no parece válido.')
  if ((message?.trim() ?? '').length < 5) throw new Error('Escribí tu mensaje.')
  const d = db()
  d.contacts = d.contacts ?? []
  d.contacts.unshift({ id: (d.contacts[0]?.id ?? 0) + 1, user_id: session(), first_name: firstName.trim(), last_name: lastName.trim(), email: email.trim().toLowerCase(), message: message.trim(), status: 'nuevo', created_at: new Date().toISOString() })
  save(d)
}
export async function listContacts() {
  return db().contacts ?? []
}
export async function setContactStatus(id, status) {
  const d = db()
  const c = (d.contacts ?? []).find((x) => x.id === id)
  if (c) c.status = status
  save(d)
  return c
}
export async function deleteContact(id) {
  const d = db()
  d.contacts = (d.contacts ?? []).filter((c) => c.id !== id)
  save(d)
}

// ---------- Bandeja del administrador (modo de prueba) ----------
export async function adminInbox() {
  const d = db()
  return {
    reports: (d.reports ?? []).filter((r) => r.status === 'nuevo'),
    contacts: (d.contacts ?? []).filter((c) => c.status === 'nuevo'),
  }
}
export function subscribeAdminInbox(cb) {
  const onStorage = (e) => e.key === KEY && cb()
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

// ---------- Chat de la partida (modo de prueba) ----------
const chatListeners = new Map()
function pushChat(roomId, userId, text, team = null) {
  const d = db()
  d.chat = d.chat ?? []
  const msg = { id: (d.chat.at(-1)?.id ?? 0) + 1, room_id: roomId, user_id: userId, text, team, created_at: new Date().toISOString() }
  d.chat.push(msg)
  save(d)
  for (const cb of chatListeners.get(roomId) ?? []) cb(msg)
}
export async function chatMessages(roomId) {
  return (db().chat ?? []).filter((m) => m.room_id === roomId)
}
export async function sendChat(roomId, text, team = null) {
  const t = String(text ?? '').trim()
  if (!t) return
  if (t.length > 200) throw new Error('El mensaje es muy largo (hasta 200 letras).')
  pushChat(roomId, session(), t, team === 0 || team === 1 ? team : null)
}
export function subscribeChat(roomId, cb) {
  if (!chatListeners.has(roomId)) chatListeners.set(roomId, new Set())
  chatListeners.get(roomId).add(cb)
  return () => chatListeners.get(roomId)?.delete(cb)
}
// Para probar: simular que escribe otro jugador (window.__mockChat(roomId, userId, texto))
if (typeof window !== 'undefined') window.__mockChat = pushChat

export async function nudgeRoom() {
  return null
}
export async function adminBotIds() {
  return []
}

// ---------- Regalos (modo de prueba: el saldo y los ítems son uno solo, como en la tienda) ----------
export async function adminGift({ userId = null, coins = 0, kind = null, itemId = null, qty = 1, message = '' }) {
  await net()
  if (!coins && !kind) throw new Error('Elegí qué regalar: trucoins o un ítem.')
  const d = db()
  const targets = userId ? [userId] : Object.keys(d.profiles)
  const batch = `b${Date.now()}`
  const isCons = kind === 'consumables'
  const had = kind && !isCons && (d.items ?? []).some((i) => i.kind === kind && i.item_id === itemId)
  if (coins) {
    d.coins = (d.coins ?? 0) + coins
    logCoins(d, { amount: coins, reason: 'regalo' })
  }
  if (isCons) d.consumables = { ...d.consumables, [itemId]: (d.consumables?.[itemId] ?? 0) + qty }
  else if (kind && !had) d.items = [...(d.items ?? []), { kind, item_id: itemId, source: 'regalo' }]
  const gives = kind && (isCons || !had)
  if (!coins && !gives) return { sent: 0 }
  d.gifts = d.gifts ?? []
  for (const u of targets) {
    d.gifts.push({
      id: d.gifts.length + 1, batch, user_id: u, coins, kind: gives ? kind : null, item_id: gives ? itemId : null,
      qty: isCons ? qty : 1, message: message.trim() || null, to_all: !userId, created_at: new Date().toISOString(), seen_at: null,
    })
  }
  save(d)
  return { sent: targets.length }
}
export async function adminGiftHistory() {
  const d = db()
  const byBatch = new Map()
  for (const g of d.gifts ?? []) {
    const b = byBatch.get(g.batch) ?? { ...g, recipients: 0, seen: 0 }
    b.recipients++
    if (g.seen_at) b.seen++
    byBatch.set(g.batch, b)
  }
  return [...byBatch.values()].reverse().map((b) => {
    const p = b.recipients === 1 ? d.profiles[b.user_id] : null
    return { ...b, to_user: p?.id ?? null, to_username: p?.username ?? null, to_first_name: p?.first_name ?? null, to_last_name: p?.last_name ?? null }
  })
}
export async function myNewGifts() {
  return (db().gifts ?? []).filter((g) => g.user_id === session() && !g.seen_at)
}
export async function markGiftsSeen(ids) {
  const d = db()
  for (const g of d.gifts ?? []) if (ids.includes(g.id)) g.seen_at = new Date().toISOString()
  save(d)
}

export async function claimInvite(username) {
  const d = db()
  const inviter = Object.values(d.profiles ?? {}).find((p) => p.username === String(username).toLowerCase())
  if (!inviter || inviter.id === session()) return { ok: false, reason: 'no-existe' }
  d.invites = d.invites ?? []
  if (d.invites.some((i) => i.invitee === session())) return { ok: false, reason: 'ya-invitado' }
  d.invites.push({ invitee: session(), inviter: inviter.id, created_at: new Date().toISOString(), paid_at: null })
  save(d)
  return { ok: true, inviter }
}
export async function myInvites() {
  const d = db()
  return (d.invites ?? [])
    .filter((i) => i.inviter === session())
    .map((i) => ({ ...d.profiles?.[i.invitee], user_id: i.invitee, created_at: i.created_at, paid_at: i.paid_at }))
}
const todayAR = (iso) => new Date(iso ?? Date.now()).toLocaleDateString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires' })
export async function consumableBoughtToday() {
  return (db().coinHistory ?? []).some((l) => l.reason === 'compra' && String(l.ref).startsWith('consumables:') && todayAR(l.created_at) === todayAR())
}
