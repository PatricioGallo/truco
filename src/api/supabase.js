// Backend real: Supabase. Mismo proyecto y mismas cuentas que el Sudoku.
import { createClient, FunctionRegion } from '@supabase/supabase-js'
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js'
import {
  normalizeUsername,
  normalizeEmail,
  looksLikeEmail,
  validateSignUp,
  validateEmail,
  resizeImage,
} from './shared.js'

export const configured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)
const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null

// Igual que en el Sudoku: así una cuenta sirve para los dos juegos
const EMAIL_DOMAIN = 'jugadores.sudoku-pato.app'
const toEmail = (username) => `${username}@${EMAIL_DOMAIN}`

function explain(error) {
  const msg = error?.message || ''
  if (/invalid login credentials/i.test(msg)) return 'Usuario o contraseña incorrectos.'
  if (/already registered|already exists/i.test(msg)) return 'Ese usuario ya existe. Elegí otro.'
  if (/database error saving new user/i.test(msg)) return 'No se pudo crear la cuenta. Puede que ese mail ya esté en uso.'
  if (/password should be at least/i.test(msg)) return 'La contraseña tiene que tener al menos 6 caracteres.'
  if (/already linked|identity.*exists|identity_already_exists/i.test(msg))
    return 'Esa cuenta de Google ya está usada en otra cuenta del Trucazo.'
  if (/manual linking/i.test(msg)) return 'Todavía no se puede vincular Google. Probá más tarde.'
  if (/fetch|network|load failed/i.test(msg)) return 'Sin conexión. Revisá internet y probá de nuevo.'
  return msg || 'Algo salió mal. Probá de nuevo.'
}
const check = ({ data, error }) => {
  if (error) throw new Error(explain(error))
  return data
}

// ---------- Cuenta ----------
export async function getSessionUser() {
  const { data } = await sb.auth.getSession()
  return data.session?.user ?? null
}
export function onAuthChange(cb) {
  const { data } = sb.auth.onAuthStateChange((_e, session) => cb(session?.user ?? null))
  return () => data.subscription.unsubscribe()
}
// Se puede entrar con el usuario o con el mail que la persona cargó
export async function signIn(raw, password) {
  let username = normalizeUsername(raw)
  if (looksLikeEmail(username)) {
    username = check(await sb.rpc('username_for_email', { p_email: normalizeEmail(raw) }))
    if (!username) throw new Error('Usuario o contraseña incorrectos.')
  }
  return check(await sb.auth.signInWithPassword({ email: toEmail(username), password })).user
}
/** Revisa los datos del registro: el mail es obligatorio. */
function checkSignUp({ username: raw, password, firstName = '', lastName = '', email: rawEmail = '' }) {
  const username = normalizeUsername(raw)
  const email = normalizeEmail(rawEmail)
  if (!email) throw new Error('Falta el mail: lo vas a necesitar si te olvidás la contraseña.')
  const invalid = validateSignUp({ username, password, firstName, lastName }) || validateEmail(email)
  if (invalid) throw new Error(invalid)
  return { username, email, password, firstName: firstName.trim(), lastName: lastName.trim() }
}
/** Paso 1 del registro: manda un código al mail. */
export async function sendSignupCode(form) {
  const f = checkSignUp(form)
  await server('signup_code', { username: f.username, email: f.email, firstName: f.firstName }, 'cuenta')
  return f.email
}
/** Paso 2 del registro: con el código, crea la cuenta y entra. */
export async function signUpWithCode(form, code) {
  const f = checkSignUp(form)
  await server('signup', { ...f, code }, 'cuenta')
  return signIn(f.username, f.password)
}

// ---------- Olvidé mi contraseña ----------
/** Manda un código al mail confirmado de la cuenta (usuario o mail). */
export const sendRecoveryCode = (ident) => server('recover_code', { ident: normalizeEmail(ident) }, 'cuenta')
/** Con el código, cambia la contraseña y entra. */
export async function recoverPassword(ident, code, password) {
  if (password.length < 6) throw new Error('La contraseña tiene que tener al menos 6 caracteres.')
  const { username } = await server('recover', { ident: normalizeEmail(ident), code, password }, 'cuenta')
  return signIn(username, password)
}
export const signOut = () => sb.auth.signOut()

// ---------- Google ----------
// Vuelve a la misma página de la app (sirve igual en eltrucazo.com que en pruebas locales)
const backHere = () => window.location.origin + window.location.pathname

/** Entrar (o crear la cuenta) con Google: lleva a la pantalla de Google y vuelve logueado. */
export async function signInWithGoogle() {
  check(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: backHere() } }))
}

/** Suma Google a la cuenta actual, para después poder entrar con cualquiera de los dos. */
export async function linkGoogle() {
  check(await sb.auth.linkIdentity({ provider: 'google', options: { redirectTo: backHere() } }))
}

/** Cómo entra esta cuenta: con contraseña, con Google o con los dos. */
export async function authInfo() {
  const { data } = await sb.auth.getUser()
  const ids = data.user?.identities ?? []
  const google = ids.find((i) => i.provider === 'google')
  return {
    password: ids.some((i) => i.provider === 'email'),
    google: Boolean(google),
    googleEmail: google?.identity_data?.email ?? null,
  }
}

/** Mi mail (solo lo ve el dueño) y si está confirmado. email '' si no cargó ninguno. */
export async function getMyEmail(userId) {
  const row = check(await sb.from('account_emails').select('email, verified').eq('user_id', userId).maybeSingle())
  return { email: row?.email ?? '', verified: Boolean(row?.verified) }
}
/** Manda un código para cargar o cambiar el mail de mi cuenta. */
export async function sendEmailCode(rawEmail) {
  const email = normalizeEmail(rawEmail)
  if (!email) throw new Error('Escribí tu mail.')
  const invalid = validateEmail(email)
  if (invalid) throw new Error(invalid)
  await server('email_code', { email }, 'cuenta')
  return email
}
/** Con el código, el mail queda guardado y confirmado. */
export async function confirmEmail(email, code) {
  await server('email_verify', { email: normalizeEmail(email), code }, 'cuenta')
  return { email: normalizeEmail(email), verified: true }
}

export async function getProfile(id) {
  return check(await sb.from('profiles').select('*').eq('id', id).single())
}
export async function profilesByIds(ids) {
  if (!ids.length) return []
  return check(await sb.from('profiles').select('id, username, first_name, last_name, avatar_url, truco_voice, truco_collection').in('id', ids))
}
/** Biografía y redes de tu perfil (las ve todo el mundo). */
export async function updateMyBio(userId, { bio, links }) {
  return check(
    await sb.from('profiles').update({ truco_bio: bio || null, truco_links: links }).eq('id', userId).select().single()
  )
}
/** Cuántos amigos tiene un jugador. */
export async function friendCount(userId) {
  return check(await sb.rpc('truco_friend_count', { p_user: userId })) ?? 0
}
/** Tu voz en la mesa: una de VOICE_IDS (voices.js). */
export async function setMyVoice(userId, voice) {
  return check(await sb.from('profiles').update({ truco_voice: voice }).eq('id', userId).select().single())
}
/** Lo que elegiste en la colección (voz aleatoria, baraja, mesa…). Lo ven todos. */
export async function setMyCollection(userId, collection) {
  return check(await sb.from('profiles').update({ truco_collection: collection }).eq('id', userId).select().single())
}
/** Los ítems que ganaste o te regalaron (los de todos vienen con la app). */
export async function myItems() {
  // Solo los tuyos: un administrador puede ver los de todos, y no tienen que aparecer en su colección
  const { data } = await sb.auth.getSession()
  const uid = data.session?.user?.id
  if (!uid) return []
  return check(await sb.from('truco_items').select('kind, item_id, source, created_at').eq('user_id', uid))
}
// ---------- Trucoins ----------
/** Tu saldo de trucoins. */
export async function wallet() {
  const rows = check(await sb.from('truco_wallets').select('balance'))
  return rows[0]?.balance ?? 0
}
/**
 * Ganaste contra la máquina: la base decide cuánto suma (y aplica el tope diario).
 * { mode: 'libre', level, target } o { mode: 'escalera', rival } → { amount, reason, balance, left_today }
 */
export async function awardCoins({ mode, level = null, target = null, rival = null }) {
  return check(await sb.rpc('truco_award', { p_mode: mode, p_level: level, p_target: target, p_rival: rival }))
}
/** Tus últimos movimientos de trucoins, del más nuevo al más viejo: [{ amount, base, reason, ref, created_at }]. */
export async function coinHistory(limit = 50) {
  return check(
    await sb
      .from('truco_coin_log')
      .select('amount, base, reason, ref, created_at')
      .order('created_at', { ascending: false })
      .limit(limit)
  )
}
/** Lo que hay en la tienda: [{ kind, item_id, price, sale_price }]. */
export async function shopItems() {
  return check(await sb.from('truco_shop').select('kind, item_id, price, sale_price').eq('active', true))
}
/** Tu oferta del día (o null si ya tenés todo): { kind, item_id, price, offer_price, ends_at, owned }. */
export async function dailyOffer() {
  return check(await sb.rpc('truco_daily_offer'))
}
/** Tus consumibles guardados: [{ item_id, qty }]. */
export async function myConsumables() {
  return check(await sb.from('truco_consumables').select('item_id, qty'))
}
/** El multiplicador activo (o null): { item_id, mult, wins_left }. */
export async function myBoost() {
  const rows = check(await sb.from('truco_boosts').select('item_id, mult, wins_left'))
  return rows[0]?.wins_left > 0 ? { ...rows[0], mult: Number(rows[0].mult) } : null
}
/** Activa un consumible (uno a la vez). */
export async function activateBoost(itemId) {
  return check(await sb.rpc('truco_activate_boost', { p_item: itemId }))
}
/** Compra un ítem: descuenta las trucoins y lo suma a tu colección. → { balance } */
export async function buyItem(kind, itemId) {
  return check(await sb.rpc('truco_buy', { p_kind: kind, p_item: itemId }))
}
export async function uploadAvatar(userId, file) {
  const blob = await resizeImage(file)
  const path = `${userId}/avatar.jpg`
  check(await sb.storage.from('avatars').upload(path, blob, { upsert: true, contentType: 'image/jpeg' }))
  const url = `${sb.storage.from('avatars').getPublicUrl(path).data.publicUrl}?v=${Date.now()}`
  return check(await sb.from('profiles').update({ avatar_url: url }).eq('id', userId).select().single())
}

/** Edita mi nombre y apellido (son los mismos del Sudoku). */
export async function updateMyProfile(userId, { first_name, last_name }) {
  const clean = (x) => (x ?? '').trim() || null
  if ((first_name ?? '').length > 40 || (last_name ?? '').length > 40) throw new Error('Nombre y apellido: hasta 40 caracteres cada uno.')
  return check(
    await sb.from('profiles').update({ first_name: clean(first_name), last_name: clean(last_name) }).eq('id', userId).select().single()
  )
}

/** Cambia la contraseña: primero comprueba la actual. */
export async function changePassword(username, current, next) {
  if (next.length < 6) throw new Error('La contraseña nueva tiene que tener al menos 6 caracteres.')
  // El servidor comprueba la actual, la cambia y avisa por mail
  await server('password_change', { current, next }, 'cuenta')
}

// ---------- Configuración ----------
export const DEFAULT_SETTINGS = { country: null, private_profile: false, notify_invites: true, notify_friends: true, notify_turn: true, notify_news: true, notify_signups: true }

/** Mi configuración del truco (privacidad, país y avisos). */
export async function getSettings(userId) {
  const row = check(await sb.from('truco_settings').select('*').eq('user_id', userId).maybeSingle())
  return { ...DEFAULT_SETTINGS, ...row }
}
export async function saveSettings(userId, patch) {
  return check(
    await sb
      .from('truco_settings')
      .upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() })
      .select()
      .single()
  )
}

// ---------- Amigos ----------
/** Busca jugadores por usuario, nombre o apellido. */
export async function searchUsers(query, myId) {
  const q = query.trim().replace(/[%,()]/g, '')
  if (q.length < 2) return []
  const rows = check(
    await sb
      .from('profiles')
      .select('id, username, first_name, last_name, avatar_url')
      .or(`username.ilike.%${q}%,first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
      .neq('id', myId)
      .order('username')
      .limit(20)
  )
  return rows
}

/** Amigos, pedidos recibidos y enviados. */
export async function friendsData(myId) {
  const rows = check(
    await sb
      .from('friendships')
      .select('id, requester, addressee, status')
      .or(`requester.eq.${myId},addressee.eq.${myId}`)
  )
  const otherOf = (r) => (r.requester === myId ? r.addressee : r.requester)
  const profiles = await profilesByIds([...new Set(rows.map(otherOf))])
  const byId = Object.fromEntries(profiles.map((p) => [p.id, p]))
  const out = { friends: [], incoming: [], outgoing: [] }
  for (const r of rows) {
    const item = { friendshipId: r.id, profile: byId[otherOf(r)] }
    if (!item.profile) continue
    if (r.status === 'accepted') out.friends.push(item)
    else if (r.addressee === myId) out.incoming.push(item)
    else out.outgoing.push(item)
  }
  return out
}

export async function sendFriendRequest(myId, otherId) {
  check(await sb.from('friendships').insert({ requester: myId, addressee: otherId }))
  server('friend_request', { to: otherId }).catch(() => {}) // aviso al celular (si lo tiene activado)
}
export async function acceptFriend(friendshipId) {
  check(await sb.from('friendships').update({ status: 'accepted' }).eq('id', friendshipId))
}
export async function removeFriendship(friendshipId) {
  check(await sb.from('friendships').delete().eq('id', friendshipId))
}

/** Avisa cuando cambia algún pedido de amistad mío (recibido o enviado). */
export function subscribeFriendships(myId, cb) {
  const channel = sb
    .channel(`friendships-${myId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `addressee=eq.${myId}` }, cb)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships', filter: `requester=eq.${myId}` }, cb)
    .subscribe()
  return () => sb.removeChannel(channel)
}

// ---------- Partidas online ----------
async function server(op, payload = {}, fn = 'truco') {
  // Se ejecuta en la misma región que la base de datos: cada jugada hace menos viajes largos
  const { data, error } = await sb.functions.invoke(fn, { body: { op, ...payload }, region: FunctionRegion.UsWest2 })
  if (error) {
    let msg = error.message
    try {
      msg = (await error.context.json()).error ?? msg
    } catch {
      /* respuesta sin JSON */
    }
    throw new Error(explain({ message: msg }))
  }
  return data
}

export const createRoom = (opts) => server('create', opts).then((d) => d.view)
export const joinRoom = (where) => server('join', where).then((d) => d.view)
export const declineRoom = (roomId) => server('decline', { roomId })
export const startRoom = (roomId) => server('start', { roomId }).then((d) => d.view)
/** El anfitrión saca a alguien de la sala (antes de arrancar). */
export const kickRoom = (roomId, userId) => server('kick', { roomId, userId }).then((d) => d.view)
export const actRoom = (roomId, action) => server('act', { roomId, action }).then((d) => d.view)
export const dismissRoom = (roomId) => server('dismiss', { roomId })
export const timeoutRoom = (roomId) => server('timeout', { roomId }).then((d) => d.view)
export const leaveRoom = (roomId) => server('leave', { roomId })
export const backRoom = (roomId) => server('back', { roomId }).then((d) => d.view)
/** Mientras espero, pregunto si el otro ya jugó (devuelve la vista nueva o null). */
export const nudgeRoom = (roomId) => server('house', { roomId }).then((d) => d.view ?? null)

// ---------- Notificaciones push ----------
export const pushSubscribe = (subscription) => server('push_subscribe', { subscription })
export const pushUnsubscribe = (endpoint) => server('push_unsubscribe', { endpoint })
export const pushTest = () => server('push_test')
/** Avisos generales a todos (solo administradores). Con onlyMe, una prueba a uno mismo. */
/** Aviso a todos. `go`: pantalla que abre al tocarlo ('coleccion' | 'tienda'), o nada para el inicio. */
export const pushBroadcast = (title, body, onlyMe = false, go = null) => server('push_broadcast', { title, body, onlyMe, go })
/** Aviso a un solo jugador (solo administradores). */
export const pushUser = (to, title, body, go = null) => server('push_user', { to, title, body, go })
/** La app quedó cerrada o en segundo plano (true) o volvió (false): para el aviso de "te toca". */
export async function setAway(userId, away) {
  if (away) await sb.from('truco_away').upsert({ user_id: userId, since: new Date().toISOString(), notified: false })
  else await sb.from('truco_away').delete().eq('user_id', userId)
}

/** Mesas públicas esperando gente (las de la última media hora). */
export async function openTables() {
  const since = new Date(Date.now() - 30 * 60 * 1000).toISOString()
  return check(
    await sb.from('truco_lobby').select('*').gt('updated_at', since).order('created_at', { ascending: false }).limit(50)
  )
}

/** Avisa cuando cambia la lista de mesas abiertas. */
export function subscribeLobby(cb) {
  const channel = sb
    .channel('truco-lobby')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'truco_lobby' }, () => cb())
    .subscribe()
  return () => sb.removeChannel(channel)
}

/** Mi vista de una partida (por si se perdió algún aviso en tiempo real). */
export async function getRoomView(roomId, myId) {
  const row = check(await sb.from('truco_views').select('view').eq('room_id', roomId).eq('user_id', myId).maybeSingle())
  return row?.view ?? null
}

/** Mis partidas (invitaciones, en juego y terminadas). */
export async function myRooms(myId) {
  const rows = check(
    await sb.from('truco_views').select('view').eq('user_id', myId).order('updated_at', { ascending: false }).limit(30)
  )
  return rows.map((r) => r.view)
}

/** Avisa cada vez que cambia alguna de mis partidas. */
export function subscribeRooms(myId, cb) {
  const channel = sb
    .channel(`truco-views-${myId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'truco_views', filter: `user_id=eq.${myId}` }, (p) => {
      if (p.new?.view) cb(p.new.view)
    })
    .subscribe()
  return () => sb.removeChannel(channel)
}

// ---------- Ranking ----------
/**
 * Ranking y datos públicos de varios jugadores:
 * { [userId]: { points, games, wins, streak, country, private } }.
 * Si el perfil es privado (y no son amigos), games/wins/streak/country vienen en null.
 */
export async function ratingsByIds(ids) {
  if (!ids.length) return {}
  const rows = check(await sb.rpc('truco_cards', { p_ids: ids }))
  return Object.fromEntries(rows.map((r) => [r.user_id, r]))
}

/** Los mejores del ranking (aparecen todos los que jugaron). */
export async function leaderboard(limit = 50) {
  return check(await sb.rpc('truco_leaderboard', { lim: limit }))
}

/**
 * Últimas partidas públicas online de un jugador (si su perfil es privado, solo para amigos):
 * [{ room_id, played_at, won, delta, players, target, my_score, their_score, rivals, partner }]
 */
export async function recentGames(userId, limit = 5) {
  return check(await sb.rpc('truco_recent_games', { p_user: userId, p_limit: limit }))
}

/** Puesto en el ranking según los puntos (1 = el primero). */
export async function rankPosition(points) {
  return check(await sb.rpc('truco_rank_position', { p_points: points }))
}

/** Cuánto cambió mi ranking en una partida (null si todavía no se anotó o no rankeaba). */
export async function ratingChange(roomId, myId) {
  return check(
    await sb.from('truco_rating_log').select('*').eq('room_id', roomId).eq('user_id', myId).maybeSingle()
  )
}

/** Trucoins que me dio una partida online (null si todavía no se anotaron o no correspondían): { amount, mult }. */
export async function onlineCoins(roomId, myId) {
  const row = check(
    await sb
      .from('truco_coin_log')
      .select('amount, base')
      .eq('ref', roomId)
      .eq('user_id', myId)
      .in('reason', ['online', 'online-perdida'])
      .maybeSingle()
  )
  return row ? { amount: row.amount, mult: row.base ? row.amount / row.base : 1 } : null
}

// ---------- Visitas (estadísticas de la administración) ----------
/** Avisa que se abrió la app (una vez por pestaña). No corta nada si falla. */
export async function trackVisit(v) {
  await sb.rpc('truco_track_visit', {
    p_session: v.session,
    p_referrer: v.referrer,
    p_utm_source: v.utmSource,
    p_utm_medium: v.utmMedium,
    p_utm_campaign: v.utmCampaign,
    p_device: v.device,
    p_installed: v.installed,
  })
}
/** Anota algo de la visita: 'landing' | 'demo_start' | 'demo_end' | 'demo_signup'. */
export async function trackEvent(session, event) {
  await sb.rpc('truco_track_event', { p_session: session, p_event: event })
}
/** Latido mientras la app está abierta: suma tiempo en la app y tiempo jugando. */
export async function heartbeat(session, playing) {
  await sb.rpc('truco_heartbeat', { p_session: session, p_playing: playing })
}

// ---------- Administración (solo administradores: lo controla la base) ----------
export async function isAdmin() {
  const { data, error } = await sb.rpc('truco_is_admin')
  return !error && data === true
}
export const adminUsers = async () => check(await sb.rpc('truco_admin_users'))
export const adminStats = async () => check(await sb.rpc('truco_admin_stats'))
export const adminList = async () => check(await sb.rpc('truco_admin_list'))
/** Borra la cuenta de un jugador (lo hace el servidor). */
export const adminDeleteUser = (userId) => server('admin_delete_user', { userId }, 'cuenta')

const TASK_FIELDS = ['title', 'description', 'kind', 'priority', 'status', 'assigned_to']
const taskRow = (t) => Object.fromEntries(TASK_FIELDS.filter((k) => k in t).map((k) => [k, t[k] === '' ? null : t[k]]))
export async function listTasks() {
  return check(await sb.from('truco_tasks').select('*').order('updated_at', { ascending: false }))
}
/** Crea (sin id) o actualiza (con id) una tarea. Quién la creó y quién la cerró lo anota la base. */
export async function saveTask(task) {
  const row = taskRow(task)
  if (row.title !== undefined && !String(row.title).trim()) throw new Error('Ponele un título a la tarea.')
  const q = task.id ? sb.from('truco_tasks').update(row).eq('id', task.id) : sb.from('truco_tasks').insert(row)
  return check(await q.select().single())
}
export async function deleteTask(id) {
  check(await sb.from('truco_tasks').delete().eq('id', id))
}

// ---------- Reportes de errores ----------
/** Manda un reporte. Quién lo manda lo anota la base; solo lo leen los administradores. */
export async function sendReport(message, context = {}) {
  const user = (await sb.auth.getUser()).data.user
  check(await sb.from('truco_reports').insert({ user_id: user?.id, message: message.trim(), context }))
}
export async function listReports() {
  return check(await sb.from('truco_reports').select('*').order('created_at', { ascending: false }).limit(500))
}
export async function setReportStatus(id, status) {
  return check(await sb.from('truco_reports').update({ status }).eq('id', id).select().single())
}
/** Responder un reporte: al jugador le aparece la respuesta cuando entra. Queda como resuelto. */
export async function replyReport(id, reply) {
  return check(await sb.rpc('truco_admin_reply_report', { p_id: id, p_reply: reply.trim() }))
}
/** Las respuestas a mis reportes que todavía no vi. */
export async function myReportReplies() {
  return check(await sb.rpc('truco_my_report_replies')) ?? []
}
export async function markReportRepliesSeen(ids) {
  if (ids.length) check(await sb.rpc('truco_report_replies_seen', { p_ids: ids }))
}
export async function deleteReport(id) {
  check(await sb.from('truco_reports').delete().eq('id', id))
}

// ---------- Contacto (se puede mandar sin cuenta; solo lo leen los administradores) ----------
export async function sendContact({ firstName, lastName, email, message }) {
  check(await sb.rpc('truco_send_contact', { p_first: firstName, p_last: lastName, p_email: email, p_message: message }))
}
export async function listContacts() {
  return check(await sb.from('truco_contact').select('*').order('created_at', { ascending: false }).limit(500))
}
export async function setContactStatus(id, status) {
  return check(await sb.from('truco_contact').update({ status }).eq('id', id).select().single())
}
export async function deleteContact(id) {
  check(await sb.from('truco_contact').delete().eq('id', id))
}

// ---------- Bandeja del administrador: reportes y mensajes de contacto sin resolver ----------
export async function adminInbox() {
  const [reports, contacts] = await Promise.all([
    sb.from('truco_reports').select('id, user_id, message, created_at').eq('status', 'nuevo').order('created_at', { ascending: false }).limit(100),
    sb.from('truco_contact').select('id, first_name, last_name, message, created_at').eq('status', 'nuevo').order('created_at', { ascending: false }).limit(100),
  ])
  return { reports: check(reports), contacts: check(contacts) }
}
/** Avisa cuando llega, cambia o se borra un reporte o un mensaje (la base solo se los manda a los administradores). */
export function subscribeAdminInbox(cb) {
  const channel = sb
    .channel('admin-inbox')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'truco_reports' }, cb)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'truco_contact' }, cb)
    .subscribe()
  return () => sb.removeChannel(channel)
}

// ---------- Chat de la partida (solo lo ven los de la mesa: lo controla la base) ----------
export async function chatMessages(roomId) {
  return check(
    await sb.from('truco_chat').select('id, user_id, text, team, created_at').eq('room_id', roomId).order('id').limit(200)
  )
}
/** `team` (0 o 1): mensaje solo para tu compañero; los rivales no lo reciben (lo controla la base). */
export async function sendChat(roomId, text, team = null) {
  const t = String(text ?? '').trim()
  if (!t) return
  if (t.length > 200) throw new Error('El mensaje es muy largo (hasta 200 letras).')
  check(await sb.from('truco_chat').insert({ room_id: roomId, text: t, ...(team === 0 || team === 1 ? { team } : {}) }))
}
export function subscribeChat(roomId, cb) {
  const channel = sb
    .channel(`truco-chat-${roomId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'truco_chat', filter: `room_id=eq.${roomId}` }, (p) =>
      cb(p.new)
    )
    .subscribe()
  return () => sb.removeChannel(channel)
}

// ---------- Regalos ----------
/**
 * Administración: regala a un jugador (userId) o a todos (userId null).
 * { coins, kind, itemId, qty, message } → { sent } (a cuántos les llegó)
 */
export async function adminGift({ userId = null, coins = 0, kind = null, itemId = null, qty = 1, message = '' }) {
  return check(
    await sb.rpc('truco_admin_gift', {
      p_user: userId,
      p_coins: coins,
      p_kind: kind,
      p_item: itemId,
      p_qty: qty,
      p_message: message,
    })
  )
}
/** Administración: los últimos envíos de regalos. */
export const adminGiftHistory = async (limit = 30) => check(await sb.rpc('truco_admin_gift_history', { p_limit: limit })) ?? []
/** Mis regalos sin ver: [{ id, coins, kind, item_id, qty, message, created_at }]. */
export async function myNewGifts() {
  return check(
    await sb
      .from('truco_gifts')
      .select('id, coins, kind, item_id, qty, message, created_at')
      .is('seen_at', null)
      .order('created_at')
  )
}
export async function markGiftsSeen(ids) {
  if (ids.length) check(await sb.rpc('truco_gifts_seen', { p_ids: ids }))
}

/** Administración: cuáles cuentas son jugadores de la casa. */
export async function adminBotIds() {
  return check(await sb.rpc('truco_admin_bot_ids')) ?? []
}

/** Invitar amigos: me anoto como invitado de este usuario (solo cuentas nuevas). → { ok, reason?, inviter? } */
export const claimInvite = async (username) => check(await sb.rpc('truco_invite_claim', { p_username: username }))
/** Los amigos que se sumaron con mi link: [{ user_id, username, first_name, last_name, avatar_url, created_at, paid_at }]. */
export const myInvites = async () => check(await sb.rpc('truco_my_invites')) ?? []
/** ¿Ya compré un consumible hoy? (uno por día, hora de Argentina) */
export const consumableBoughtToday = async () => Boolean(check(await sb.rpc('truco_consumable_bought_today')))
