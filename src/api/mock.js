// Backend simulado para probar sin Supabase: `npm run dev:mock`.
// Todo vive en localStorage; la sesión es por pestaña (sessionStorage), así se
// pueden abrir dos pestañas con dos usuarios y jugar entre ellos.
import { normalizeUsername, normalizeEmail, looksLikeEmail, validateSignUp, validateEmail, resizeImage } from './shared.js'
import * as rooms from '../server/rooms.js'
import { rateRoom } from '../server/ranking.js'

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
export const DEFAULT_SETTINGS = { country: null, private_profile: false, notify_invites: true, notify_friends: true }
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
  d.rooms[room.id] = room
  // Ranking al terminar una mesa pública (una sola vez)
  d.ratings ??= {}
  d.ratingLog ??= {}
  if (room.status === 'finished' && room.visibility === 'public' && !d.ratingLog[room.id]) {
    d.ratingLog[room.id] = {}
    for (const r of rateRoom(room, d.ratings)) {
      const { user_id, delta, level, ...rest } = r
      d.ratings[user_id] = { user_id, ...rest }
      d.ratingLog[room.id][user_id] = { room_id: room.id, user_id, delta, points_after: r.points, level_after: level }
    }
  }
  for (const uid of rooms.invitedUserIds(room)) {
    d.views[room.id] ??= {}
    if (d.views[room.id][uid] !== 'dismissed') d.views[room.id][uid] = rooms.viewForUser(room, uid)
  }
  save(d)
}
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
  return rooms.viewForUser(room, uid)
}
export async function joinRoom({ roomId, code, partnerId }) {
  await net()
  const d = db()
  const prev = roomId ? d.rooms[roomId] : Object.values(d.rooms).find((r) => r.code === String(code).toUpperCase())
  if (!prev) throw new Error('No encontramos esa partida.')
  const room = rooms.joinRoom(prev, me(), Date.now(), { partnerId })
  persist(d, room)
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
  const room = rooms.startWithCpu(d.rooms[roomId], me())
  persist(d, room)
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
export async function rankPosition(points) {
  return ranked(db()).filter((r) => r.points > points).length + 1
}
export async function ratingChange(roomId, myId) {
  return db().ratingLog?.[roomId]?.[myId] ?? null
}
