// Servidor del truco online (Supabase Edge Function).
// Reparte, valida cada jugada con el mismo motor que la app y juega la compu.
// Guarda el estado completo en truco_rooms (privado) y a cada jugador
// le escribe solo su vista en truco_views (que le llega en tiempo real).
//
// Al desplegar se suben también: server/rooms.js, server/ranking.js, engine/game.js, engine/cards.js, engine/ai.js
//
// Jugadores de la casa: cuentas normales que juega el servidor (tabla truco_bots).
// Un trabajo programado llama a op 'bots_tick' cada 30 segundos: mantiene entre 10 y 15
// mesas en la lista, sienta a alguien de la casa con quien espera solo, y cierra partidas
// abandonadas. La marca de la casa nunca sale del servidor.
// La app la llama en la región us-west-2, la misma de la base, para que cada jugada sea rápida.

import { createClient } from 'npm:@supabase/supabase-js@2'
import {
  createRoom,
  joinRoom,
  declineRoom,
  startRoom,
  kickRoom,
  kickedView,
  hostStarts,
  houseHostDecide,
  actRoom,
  timeoutRoom,
  viewForUser,
  newCode,
  invitedUserIds,
  leaveRoom,
  backRoom,
  lobbyEntry,
  houseRoom,
  finishRoom,
  humanUserIds,
  seatOf,
  humansToAct,
} from './server/rooms.js'
import { rateRoom, levelOf, rankingDay, rivalPairs, pairLimitSkip, pairsToCount } from './server/ranking.js'
import { sendPush, broadcastPush } from './push.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const URL = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } })

class UserError extends Error {}

/** ¿Son amigos? (solo se puede invitar o ir de compañero con amigos) */
async function friendIds(userId: string) {
  const { data } = await admin
    .from('friendships')
    .select('requester, addressee')
    .eq('status', 'accepted')
    .or(`requester.eq.${userId},addressee.eq.${userId}`)
  return new Set((data ?? []).map((f: any) => (f.requester === userId ? f.addressee : f.requester)))
}

/** Nombre para mostrar en los avisos. */
async function nameOf(userId: string) {
  const { data } = await admin.from('profiles').select('first_name, username').eq('id', userId).maybeSingle()
  return data?.first_name || data?.username || 'Alguien'
}

/** Avisa a los demás de la mesa que la partida arrancó. */
async function notifyStarted(room: any, actorId: string) {
  const others = humanUserIds(room).filter((id: string) => id !== actorId)
  await sendPush(admin, others, 'invites', {
    title: '¡Arrancó la partida!',
    body: room.players === 2 ? 'Ya están los dos: a jugar el mano a mano.' : 'Se llenó la mesa de a cuatro: a jugar.',
    tag: room.id,
    url: `./?sala=${room.id}`,
  })
}

/** Avisa al anfitrión que alguien se sentó en su mesa pública (él decide si arranca o lo saca). */
async function notifyJoined(room: any, joinerId: string) {
  if (room.status !== 'waiting' || !hostStarts(room) || joinerId === room.hostId) return
  if (room.seats[0]?.bot) return // anfitrión de la casa: decide solo
  const full = room.seats.every((s: any) => s.type === 'cpu' || (s.type === 'user' && s.joined))
  await sendPush(admin, [room.hostId], 'invites', {
    title: full ? 'Tu mesa está llena' : 'Se sumó alguien a tu mesa',
    body: `${await nameOf(joinerId)} se sentó. Entrá a ver su nivel y arrancá la partida o sacalo.`,
    tag: room.id,
    url: `./?sala=${room.id}`,
  })
}

/**
 * "Te toca": avisa a quien tiene que jugar si tiene la app cerrada o en segundo plano
 * (la app lo anota en truco_away). Una sola vez por cada vez que se va: al volver se borra la marca.
 */
async function notifyTurn(room: any) {
  try {
    const ids = humansToAct(room)
    if (!ids.length) return
    const { data } = await admin.from('truco_away').update({ notified: true }).in('user_id', ids).eq('notified', false).select('user_id')
    const away = (data ?? []).map((r: any) => r.user_id)
    if (!away.length) return
    await sendPush(admin, away, 'turn', {
      title: '¡Te toca!',
      body: 'Tenés 30 segundos para jugar; si no, la compu juega por vos.',
      tag: `turn-${room.id}`,
      url: `./?sala=${room.id}`,
    })
  } catch (e) {
    console.error('aviso te toca', e)
  }
}

/** El token ya lo validó Supabase antes de llegar acá (verify_jwt): solo leemos el usuario. */
function userIdFrom(req: Request): string | null {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'authenticated' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}

async function load(where: { id?: string; code?: string }) {
  let q = admin.from('truco_rooms').select('state')
  q = where.id ? q.eq('id', where.id) : q.eq('code', String(where.code).toUpperCase())
  const { data, error } = await q.maybeSingle()
  if (error) throw error
  if (!data) throw new UserError('No encontramos esa partida.')
  return data.state
}

/** Guarda la sala y la vista de cada invitado en una sola llamada. `prev` evita pisar jugadas simultáneas. */
async function save(room: any, prev: number | null, extraViews: { user_id: string; view: any }[] = [], before: any = null) {
  // Solo las personas tienen vista (los de la casa no la necesitan)
  const views = [...humanUserIds(room).map((uid: string) => ({ user_id: uid, view: viewForUser(room, uid) })), ...extraViews]
  const { data, error } = await admin.rpc('truco_save', {
    p_id: room.id,
    p_code: room.code,
    p_host: room.hostId,
    p_status: room.status,
    p_state: room,
    p_version: room.version,
    p_prev: prev,
    p_views: views,
  })
  if (error) throw error
  if (data === false) throw new UserError('Alguien jugó al mismo tiempo. Probá de nuevo.')
  // Quien ya no está en la mesa (ej.: el compañero invitado de alguien que se fue) pierde su vista:
  // si no, le queda una invitación colgada a una sala donde ya no tiene lugar
  if (before) {
    const still = new Set([...humanUserIds(room), ...extraViews.map((v) => v.user_id)])
    const gone = humanUserIds(before).filter((id: string) => !still.has(id))
    if (gone.length) await admin.from('truco_views').delete().eq('room_id', room.id).in('user_id', gone)
  }
  await syncLobby(room)
  if (room.status === 'playing') await notifyTurn(room)
  if (room.status === 'finished' && room.visibility === 'public') await applyRanking(room)
  if (room.status === 'finished' && room.visibility === 'public') await awardOnline(room) // las privadas no dan trucoins
  if (room.status === 'finished' && room.visibility !== 'public') await payInvites(room)
}

/**
 * Invitar amigos: la primera partida privada terminada también paga la invitación
 * (las públicas y las de la compu ya la pagan al dar trucoins).
 */
async function payInvites(room: any) {
  try {
    if (room.fake || room.match?.winner === null || room.match?.winner === undefined) return
    const ids = room.seats.filter((s: any) => s.type === 'user' && !s.bot && !s.left).map((s: any) => s.userId)
    if (!ids.length) return
    const { data } = await admin.from('truco_invites').select('invitee').in('invitee', ids).is('paid_at', null)
    for (const row of data ?? []) {
      const { error } = await admin.rpc('truco_invite_pay', { p_user: row.invitee })
      if (error) console.error('invitación', error)
    }
  } catch (e) {
    console.error('invitación', e)
  }
}

/**
 * Trucoins al terminar una partida online pública (las calcula la base, una sola vez por sala):
 * ganan los del equipo ganador, y algo menos los que perdieron. Los que abandonaron, nada.
 */
async function awardOnline(room: any) {
  try {
    const winner = room.match?.winner
    if (room.fake || room.visibility !== 'public' || winner === null || winner === undefined) return
    const rows = room.seats
      .map((s: any, i: number) => (s.type === 'user' && !s.bot && !s.left ? { user_id: s.userId, won: i % 2 === winner } : null))
      .filter(Boolean)
    if (!rows.length) return
    const { error } = await admin.rpc('truco_award_online', {
      p_room: room.id,
      p_rows: rows,
      p_public: room.visibility === 'public',
      p_players: room.players,
    })
    if (error) console.error('trucoins', error)
  } catch (e) {
    console.error('trucoins', e)
  }
}

/**
 * Una mesa a la vez: saca a estas personas de las otras salas que todavía no arrancaron
 * (si eran el anfitrión, esa mesa se cierra). Las invitaciones sin aceptar no se tocan.
 */
async function leaveOtherWaiting(userIds: string[], keepId: string) {
  if (!userIds.length) return
  const { data } = await admin
    .from('truco_views')
    .select('room_id, user_id, view')
    .in('user_id', userIds)
    .neq('room_id', keepId)
    .eq('view->>status', 'waiting')
  for (const row of data ?? []) {
    const mine = row.view?.seats?.[row.view?.mySeat]
    if (!mine?.joined) continue
    try {
      const prev = await load({ id: row.room_id })
      if (prev.status !== 'waiting') continue
      await save(leaveRoom(prev, row.user_id), prev.version, [], prev)
      await admin.from('truco_views').delete().eq('room_id', row.room_id).eq('user_id', row.user_id)
    } catch (e) {
      console.error('salir de otra sala', row.room_id, e)
    }
  }
}

/**
 * El anfitrión de la casa decide si arranca o saca a alguien (si ya le toca).
 * Saca más seguido cuanto más lejos está el nivel de quien entró: como haría una persona.
 */
async function decideHouseHost(prev: any, now = Date.now()) {
  if (prev.status !== 'waiting' || !prev.seats[0]?.bot || prev.houseDecideAt == null || now < prev.houseDecideAt) return null
  const humans = humanUserIds(prev)
  const { data } = await admin.from('truco_ratings').select('user_id, points').in('user_id', [prev.hostId, ...humans])
  const points = new Map((data ?? []).map((r: any) => [r.user_id, r.points]))
  const lv = (id: string) => levelOf(points.get(id) ?? 0).level
  let kickId: string | null = null
  let gap = -1
  for (const id of humans) {
    const g = Math.abs(lv(id) - lv(prev.hostId))
    if (g > gap) (gap = g), (kickId = id)
  }
  const kickChance = Math.min(0.45, 0.08 + 0.08 * Math.max(0, gap - 2))
  const out = houseHostDecide(prev, now, { kickChance, kickId })
  if (!out) return null
  await save(out.room, prev.version, out.kicked ? [{ user_id: out.kicked, view: kickedView(out.room, out.kicked) }] : [], prev)
  if (out.room.status === 'playing') {
    await notifyStarted(out.room, prev.hostId)
    await leaveOtherWaiting(humanUserIds(out.room), out.room.id)
  }
  return out
}

/** Al terminar una mesa pública, actualiza el ranking de quienes jugaron (una sola vez por partida). */
async function applyRanking(room: any) {
  try {
    const ids = invitedUserIds(room)
    const { data: already } = await admin.from('truco_rating_log').select('user_id').eq('room_id', room.id).limit(1)
    if (already?.length) return
    const { data } = await admin.from('truco_ratings').select('*').in('user_id', ids)
    const ratings = Object.fromEntries((data ?? []).map((r: any) => [r.user_id, r]))
    // Límite del día entre las mismas dos personas (contra segundas cuentas)
    const day = rankingDay()
    const pairs = rivalPairs(room)
    const games: Record<string, number> = {}
    if (pairs.length) {
      const people = [...new Set(pairs.flat())]
      const { data: seen } = await admin
        .from('truco_pair_games')
        .select('user_a, user_b, games')
        .eq('day', day)
        .in('user_a', people)
        .in('user_b', people)
      for (const g of seen ?? []) games[`${g.user_a}|${g.user_b}`] = g.games
    }
    const skip = pairLimitSkip(pairs, games)
    const rows = rateRoom(room, ratings, { skip })
    if (!rows.length) return
    const { error } = await admin.rpc('truco_apply_ratings', { p_room: room.id, p_rows: rows })
    if (error) throw error
    const counted = pairsToCount(pairs, skip, rows)
    if (counted.length) {
      const { error: e2 } = await admin.rpc('truco_pair_count', { p_day: day, p_pairs: counted })
      if (e2) console.error('parejas', e2)
    }
  } catch (e) {
    console.error('ranking', e)
  }
}

/** Mantiene la lista de mesas abiertas: aparece mientras la mesa pública espera gente. */
async function syncLobby(room: any) {
  const entry = room.fake && room.status === 'playing'
    ? {
        room_id: room.id,
        code: room.code,
        host_id: room.hostId,
        players: room.players,
        target: room.target,
        flor: room.flor,
        taken: room.players,
        pair_open: false,
        busy: true,
      }
    : lobbyEntry(room)
  const { error } = entry
    ? await admin.from('truco_lobby').upsert({ ...entry, updated_at: new Date().toISOString() })
    : await admin.from('truco_lobby').delete().eq('room_id', room.id)
  if (error) console.error('lobby', error)
}

// ================= Jugadores de la casa =================
const hashNum = (str: string) => {
  let h = 2166136261
  for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return h >>> 0
}
const shuffle = <T,>(a: T[]) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
const MIN_TABLES = 10
const MAX_TABLES = 15

async function botsTick() {
  const now = Date.now()
  const [botsRes, roomsRes, ratingsRes] = await Promise.all([
    admin.from('truco_bots').select('user_id, ai'),
    admin.from('truco_rooms').select('id, status, state, created_at, updated_at').in('status', ['waiting', 'playing']),
    admin.from('truco_ratings').select('user_id, points'),
  ])
  const ai = new Map((botsRes.data ?? []).map((b: any) => [b.user_id, b.ai]))
  if (!ai.size) return { skipped: 'sin jugadores de la casa' }
  const points = new Map((ratingsRes.data ?? []).map((r: any) => [r.user_id, r.points]))
  const rooms = (roomsRes.data ?? []).filter((r: any) => r.state?.seats)
  const log: string[] = []

  // Quién de la casa está libre
  const busy = new Set<string>()
  for (const r of rooms) for (const st of r.state.seats) if (st.userId && ai.has(st.userId)) busy.add(st.userId)
  const free = shuffle([...ai.keys()].filter((id) => !busy.has(id)))
  const levelOfId = (id: string) => levelOf(points.get(id) ?? 0).level
  const take = (nearLevel?: number) => {
    if (!free.length) return null
    let i = 0
    if (nearLevel !== undefined) {
      // El más parecido en nivel (con un poco de azar, para que no sea siempre el mismo)
      let best = Infinity
      free.forEach((id, k) => {
        const d = Math.abs(levelOfId(id) - nearLevel) + Math.random() * 1.5
        if (d < best) (best = d), (i = k)
      })
    }
    return free.splice(i, 1)[0]
  }
  const isHouseId = (id?: string) => Boolean(id && ai.has(id))
  const hasHumans = (st: any) => st.seats.some((x: any) => x.type === 'user' && x.joined && !isHouseId(x.userId))
  const idleMs = (r: any) => now - (r.state.turnAt ?? Date.parse(r.updated_at))
  const trySave = async (room: any, prev: number | null, what: string) => {
    try {
      await save(room, prev)
      log.push(what)
      return true
    } catch (e) {
      console.error('casa', what, e)
      return false
    }
  }

  // 1. Partidas con la casa que quedaron trabadas (la persona cerró la app): se terminan y cuentan
  for (const r of rooms) {
    if (r.status !== 'playing' || r.state.fake || !r.state.seats.some((x: any) => x.bot)) continue
    if (idleMs(r) > 4 * 60_000) await trySave(finishRoom(r.state, now), r.state.version, `terminada ${r.id}`)
  }

  // 2. Mesas "en juego" de la casa que ya terminaron: resultado según el nivel (mueve su ranking)
  for (const r of rooms) {
    if (!r.state.fake || r.status !== 'playing' || now < r.state.endsAt) continue
    const st = r.state
    const team = (t: number) => st.seats.filter((_: any, i: number) => i % 2 === t)
    const lv = (t: number) => team(t).reduce((n: number, x: any) => n + levelOfId(x.userId), 0) / team(t).length
    const p0 = 1 / (1 + 10 ** ((lv(1) - lv(0)) / 4))
    const winner = Math.random() < p0 ? 0 : 1
    const done = { ...st, status: 'finished', match: { winner, config: { target: st.target } }, version: st.version + 1 }
    await trySave(done, st.version, `fin de mesa en juego ${r.id}`)
  }

  // 2b. Mesas de la casa llenas: el anfitrión decide (por si nadie está mirando la sala)
  for (const r of rooms) {
    if (r.status !== 'waiting' || !r.state.seats?.[0]?.bot || r.state.houseDecideAt == null || now < r.state.houseDecideAt) continue
    try {
      const out = await decideHouseHost(r.state, now)
      if (out) log.push(`${out.kicked ? 'saca a alguien en' : 'arranca'} ${r.id}`)
    } catch (e) {
      console.error('casa decide', e)
    }
  }

  // 3. Alguien espera solo en una mesa pública: se sienta alguien de la casa (entre 30 y 60 s)
  const waiting = rooms.filter((r: any) => r.status === 'waiting' && r.state.visibility === 'public')
  for (const r of waiting) {
    const st = r.state
    if (!hasHumans(st) || !st.seats.some((x: any) => x.type === 'open')) continue
    if (idleMs(r) < 30_000 + (hashNum(r.id + st.version) % 30_000)) continue
    const human = st.seats.find((x: any) => x.type === 'user' && !isHouseId(x.userId))
    const bot = take(levelOfId(human.userId))
    if (!bot) break
    try {
      const next = joinRoom(st, bot, now, { bot: ai.get(bot) })
      if (await trySave(next, st.version, `se sienta en ${r.id}`)) {
        if (next.status === 'playing') await notifyStarted(next, bot)
        else await notifyJoined(next, bot)
      }
    } catch (e) {
      console.error('casa sentar', e)
    }
  }

  // 4. La lista: entre 10 y 15 mesas. Si hay gente de verdad suficiente, la casa no abre mesas.
  const realOpen = waiting.filter((r: any) => !isHouseId(r.state.hostId)).length
  let houseOpen = waiting.filter((r: any) => isHouseId(r.state.hostId) && !hasHumans(r.state))
  const fakes = rooms.filter((r: any) => r.state.fake && r.status === 'playing' && now < r.state.endsAt)
  const cancel = async (r: any, why: string) => {
    const st = { ...r.state, status: 'cancelled', leftBy: r.state.hostId, version: r.state.version + 1 }
    await trySave(st, r.state.version, `${why} ${r.id}`)
  }
  // Las mesas de la casa sin nadie se van renovando (como gente que se cansa de esperar): 7 a 16 minutos
  for (const r of houseOpen) {
    const life = 7 * 60_000 + (hashNum(r.id) % (9 * 60_000))
    if (now - Date.parse(r.created_at) > life) await cancel(r, 'se fue')
  }
  houseOpen = houseOpen.filter((r: any) => now - Date.parse(r.created_at) <= 7 * 60_000 + (hashNum(r.id) % (9 * 60_000)))
  const goal = MIN_TABLES + (hashNum(String(Math.floor(now / 600_000))) % (MAX_TABLES - MIN_TABLES + 1))
  let total = realOpen + houseOpen.length + fakes.length
  if (realOpen >= MIN_TABLES) {
    // Hay movimiento de verdad: la casa se va retirando de a poco
    for (const r of houseOpen.slice(0, 2)) await cancel(r, 'hay gente')
  } else if (total > MAX_TABLES) {
    for (const r of houseOpen.slice(0, Math.min(2, total - MAX_TABLES))) await cancel(r, 'sobran')
  } else {
    let toOpen = Math.min(3, Math.max(0, goal - total))
    while (toOpen-- > 0) {
      const asBusy = fakes.length < 4 && Math.random() < 0.35
      const players = Math.random() < 0.65 ? 2 : 4
      const target = Math.random() < 0.6 ? 30 : 15
      const flor = Math.random() < 0.7
      const host = take()
      if (!host) break
      const id = crypto.randomUUID()
      if (asBusy) {
        const seats = [host]
        for (let k = 1; k < players; k++) {
          const b = take(levelOfId(host))
          if (!b) break
          seats.push(b)
        }
        if (seats.length < players) break
        const room = {
          id,
          code: newCode(),
          hostId: host,
          players,
          flor,
          target,
          visibility: 'public',
          status: 'playing',
          fake: true,
          seats: seats.map((u) => ({ type: 'user', userId: u, joined: true, bot: ai.get(u) })),
          match: null,
          version: 0,
          turnAt: now,
          endsAt: now + (target === 30 ? 9 : 5) * 60_000 + Math.random() * 8 * 60_000,
        }
        if (await trySave(room, null, `mesa en juego ${id}`)) fakes.push({ state: room })
      } else {
        let room = createRoom({ id, code: newCode(), hostId: host, players, flor, target, visibility: 'public', hostBot: ai.get(host), now })
        // En las de a cuatro, a veces ya hay otro sentado
        if (players === 4 && Math.random() < 0.5) {
          const b = take(levelOfId(host))
          if (b) room = joinRoom(room, b, now, { bot: ai.get(b) })
        }
        await trySave(room, null, `mesa abierta ${id}`)
      }
      total++
    }
  }
  return { goal, realOpen, houseOpen: houseOpen.length, fakes: fakes.length, log }
}

/** Aviso a los administradores: se registró alguien nuevo (los de la casa no cuentan). */
async function notifySignup(newId: string) {
  if (!newId) return { ok: false }
  const [{ data: p }, { data: bot }, { data: admins }, { count }] = await Promise.all([
    admin.from('profiles').select('first_name, last_name, username').eq('id', newId).maybeSingle(),
    admin.from('truco_bots').select('user_id').eq('user_id', newId).maybeSingle(),
    admin.from('truco_admins').select('user_id'),
    admin.from('profiles').select('id', { count: 'exact', head: true }),
  ])
  if (!p || bot) return { ok: true, skipped: true }
  const name = [p.first_name, p.last_name].filter(Boolean).join(' ')
  const who = name ? `${name} (@${p.username})` : `@${p.username}`
  const sent = await sendPush(
    admin,
    (admins ?? []).map((a: any) => a.user_id).filter((id: string) => id !== newId),
    'signups',
    { title: 'Nuevo jugador', body: `${who} se registró.${count ? ` Ya son ${count}.` : ''}`, tag: `signup-${newId}` }
  )
  return { ok: true, sent }
}

/** "Tu amigo se sumó": quien invitó cobra las trucoins (ya acreditadas por la base). */
async function notifyInvitePaid(inviter: string, invitee: string, coins: number) {
  if (!inviter || !invitee) return { ok: false }
  const { data: p } = await admin.from('profiles').select('first_name, username').eq('id', invitee).maybeSingle()
  if (!p) return { ok: false }
  const sent = await sendPush(admin, [inviter], 'friends', {
    title: '¡Tu amigo se sumó!',
    body: `${p.first_name || `@${p.username}`} jugó su primera partida. Ganaste ${coins} trucoins.`,
    tag: `invite-${invitee}`,
  })
  return { ok: true, sent }
}

/** La clave del trabajo programado (la guarda la base; solo la ve el servidor). */
async function cronKeyOk(req: Request) {
  const given = req.headers.get('x-cron-key') ?? ''
  if (!given) return false
  const { data } = await admin.from('truco_config').select('value').eq('key', 'cron_key').maybeSingle()
  return Boolean(data?.value) && data.value === given
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })

  try {
    const body = await req.json()
    if (body?.op === 'bots_tick') {
      if (!(await cronKeyOk(req))) return json({ error: 'No autorizado' }, 403)
      return json(await botsTick())
    }
    if (body?.op === 'new_user') {
      // Lo llama la base cuando se crea una cuenta: aviso a los administradores
      if (!(await cronKeyOk(req))) return json({ error: 'No autorizado' }, 403)
      return json(await notifySignup(String(body.userId ?? '')))
    }
    if (body?.op === 'invite_paid') {
      // Lo llama la base cuando un invitado terminó su primera partida: aviso a quien lo invitó
      if (!(await cronKeyOk(req))) return json({ error: 'No autorizado' }, 403)
      return json(await notifyInvitePaid(String(body.inviter ?? ''), String(body.invitee ?? ''), Number(body.coins) || 0))
    }
    const userId = userIdFrom(req)
    if (!userId) return json({ error: 'Iniciá sesión para jugar online.' }, 401)

    const update = async (fn: (prev: any) => any, where: { id?: string; code?: string }) => {
      const prev = await load(where)
      const room = fn(prev)
      await save(room, prev.version, [], prev)
      if (prev.status === 'waiting' && room.status === 'playing') {
        await notifyStarted(room, userId)
        await leaveOtherWaiting(humanUserIds(room), room.id)
      }
      return json({ view: viewForUser(room, userId) })
    }

    switch (body.op) {
      case 'create': {
        const players = body.players === 4 ? 4 : 2
        const target = body.target === 15 ? 15 : 30
        const visibility = body.visibility === 'public' ? 'public' : 'private'
        const seats = visibility === 'private' && Array.isArray(body.seats) ? body.seats.slice(0, players) : []
        const partnerId = visibility === 'public' && players === 4 && body.partnerId ? String(body.partnerId) : null
        // Solo se puede invitar a amigos
        const invited = [...seats.filter((s: any) => s?.userId).map((s: any) => s.userId), ...(partnerId ? [partnerId] : [])]
        if (invited.length) {
          const ok = await friendIds(userId)
          if (!invited.every((id: string) => ok.has(id))) throw new UserError('Solo podés invitar a tus amigos.')
        }
        for (let attempt = 0; attempt < 5; attempt++) {
          const room = createRoom({ id: crypto.randomUUID(), code: newCode(), hostId: userId, players, flor: body.flor !== false, target, visibility, seats, partnerId })
          try {
            await save(room, null)
            await leaveOtherWaiting([userId], room.id)
            if (invited.length) {
              const who = await nameOf(userId)
              await sendPush(admin, invited, 'invites', {
                title: 'Te invitaron a jugar',
                body:
                  visibility === 'public'
                    ? `${who} te eligió de compañero en una mesa de a cuatro`
                    : `${who} te invitó a ${players === 2 ? 'un mano a mano' : 'jugar de a cuatro'}`,
                tag: room.id,
                url: `./?sala=${room.id}`,
              })
            }
            return json({ view: viewForUser(room, userId) })
          } catch (e: any) {
            if (!String(e?.message).includes('duplicate')) throw e
          }
        }
        throw new UserError('No se pudo crear la sala. Probá de nuevo.')
      }

      case 'join': {
        const partnerId = body.partnerId ? String(body.partnerId) : null
        if (partnerId && !(await friendIds(userId)).has(partnerId)) throw new UserError('Solo podés ir de compañero con un amigo.')
        let joined: any = null
        const res = await update((prev) => (joined = joinRoom(prev, userId, Date.now(), { partnerId })), { id: body.roomId, code: body.code })
        if (joined) {
          await notifyJoined(joined, userId)
          await leaveOtherWaiting([userId], joined.id)
        }
        if (partnerId) {
          await sendPush(admin, [partnerId], 'invites', {
            title: 'Te invitaron a jugar',
            body: `${await nameOf(userId)} te eligió de compañero en una mesa de a cuatro`,
            tag: body.roomId,
            url: `./?sala=${body.roomId}`,
          })
        }
        return res
      }

      case 'decline': {
        const prev = await load({ id: body.roomId })
        const next = declineRoom(prev, userId)
        await save(next, prev.version, [], prev)
        if (next.status === 'playing') await leaveOtherWaiting(humanUserIds(next), next.id)
        await admin.from('truco_views').delete().eq('room_id', body.roomId).eq('user_id', userId)
        return json({ ok: true })
      }

      case 'start':
        return await update((prev) => startRoom(prev, userId), { id: body.roomId })

      case 'kick': {
        // El anfitrión saca a alguien de la sala antes de arrancar; al sacado le queda el aviso
        const prev = await load({ id: body.roomId })
        const target = String(body.userId ?? '')
        const room = kickRoom(prev, userId, target)
        const isPerson = humanUserIds(prev).includes(target)
        await save(room, prev.version, isPerson ? [{ user_id: target, view: kickedView(room, target) }] : [], prev)
        return json({ view: viewForUser(room, userId) })
      }

      case 'act':
        return await update((prev) => actRoom(prev, userId, body.action), { id: body.roomId })

      case 'timeout':
        return await update((prev) => timeoutRoom(prev, userId), { id: body.roomId })

      case 'leave': {
        // Salir de una mesa que todavía no arrancó
        const prev = await load({ id: body.roomId })
        await save(leaveRoom(prev, userId), prev.version, [], prev)
        await admin.from('truco_views').delete().eq('room_id', body.roomId).eq('user_id', userId)
        return json({ ok: true })
      }

      case 'back':
        return await update((prev) => backRoom(prev, userId), { id: body.roomId })

      case 'house': {
        // La app de quien espera pregunta si ya jugó el otro (no avisa nada si todavía no)
        const prev = await load({ id: body.roomId })
        if (seatOf(prev, userId) === -1) throw new UserError('No estás en esta partida')
        if (prev.status === 'waiting') {
          // En la sala: el anfitrión de la casa decide si arranca o saca a alguien
          const out = await decideHouseHost(prev)
          if (!out) return json({ view: null })
          return json({ view: out.kicked === userId ? kickedView(out.room, userId) : viewForUser(out.room, userId) })
        }
        const next = houseRoom(prev, Date.now())
        if (!next) return json({ view: null })
        await save(next, prev.version)
        return json({ view: viewForUser(next, userId) })
      }

      case 'friend_request': {
        // Aviso de solicitud de amistad (la solicitud ya la creó la app)
        const to = String(body.to ?? '')
        const { data } = await admin
          .from('friendships')
          .select('id')
          .eq('requester', userId)
          .eq('addressee', to)
          .eq('status', 'pending')
          .maybeSingle()
        if (data) {
          await sendPush(admin, [to], 'friends', {
            title: 'Solicitud de amistad',
            body: `${await nameOf(userId)} te quiere agregar de amigo`,
            tag: `friend-${userId}`,
          })
        }
        return json({ ok: true })
      }

      case 'push_subscribe': {
        const sub = body.subscription
        if (!sub?.endpoint || !/^https:\/\//.test(sub.endpoint) || !sub.keys?.p256dh || !sub.keys?.auth)
          throw new UserError('Suscripción inválida.')
        const { error } = await admin
          .from('truco_push_subs')
          .upsert({ endpoint: sub.endpoint, user_id: userId, subscription: sub })
        if (error) throw error
        return json({ ok: true })
      }

      case 'push_unsubscribe':
        await admin.from('truco_push_subs').delete().eq('endpoint', String(body.endpoint ?? '')).eq('user_id', userId)
        return json({ ok: true })

      case 'push_test':
        await sendPush(admin, [userId], 'test', { title: 'Trucazo', body: '¡Listo! Las notificaciones funcionan en este celular.' })
        return json({ ok: true, configured: Boolean(Deno.env.get('VAPID_PRIVATE_KEY')) })

      case 'push_broadcast': {
        // Avisos generales: solo administradores. Con onlyMe, una prueba a uno mismo.
        const { data: isAdmin } = await admin.from('truco_admins').select('user_id').eq('user_id', userId).maybeSingle()
        if (!isAdmin) return json({ error: 'Solo para administradores' }, 403)
        const title = String(body.title ?? '').trim().slice(0, 60)
        const text = String(body.body ?? '').trim().slice(0, 200)
        if (!title || !text) throw new UserError('Faltan el título o el mensaje del aviso.')
        // A dónde lleva al tocarla: solo pantallas conocidas (nada de links de afuera)
        const go = ['coleccion', 'tienda'].includes(body.go) ? body.go : null
        const payload = { title, body: text, tag: `news-${Date.now()}`, ...(go ? { url: `./?ir=${go}` } : {}) }
        if (body.onlyMe) {
          const sent = await sendPush(admin, [userId], 'test', payload)
          return json({ ok: true, configured: Boolean(Deno.env.get('VAPID_PRIVATE_KEY')), sent })
        }
        return json({ ok: true, ...(await broadcastPush(admin, payload)) })
      }

      case 'push_user': {
        // Aviso a un solo jugador (ej.: le llegó un regalo): solo administradores
        const { data: isAdmin } = await admin.from('truco_admins').select('user_id').eq('user_id', userId).maybeSingle()
        if (!isAdmin) return json({ error: 'Solo para administradores' }, 403)
        const to = String(body.to ?? '')
        const title = String(body.title ?? '').trim().slice(0, 60)
        const text = String(body.body ?? '').trim().slice(0, 200)
        if (!to || !title || !text) throw new UserError('Faltan el jugador, el título o el mensaje del aviso.')
        const go = ['coleccion', 'tienda'].includes(body.go) ? body.go : null
        const payload = { title, body: text, tag: `gift-${Date.now()}`, ...(go ? { url: `./?ir=${go}` } : {}) }
        const sent = await sendPush(admin, [to], 'news', payload)
        return json({ ok: true, configured: Boolean(Deno.env.get('VAPID_PRIVATE_KEY')), sent })
      }

      case 'dismiss':
        await admin.from('truco_views').delete().eq('room_id', body.roomId).eq('user_id', userId)
        return json({ ok: true })

      default:
        throw new UserError('Operación desconocida')
    }
  } catch (e: any) {
    const isUser =
      e instanceof UserError ||
      /inválida|empezó|completa|anfitrión|invitación|no estás|no está en juego|no terminó|todavía hay tiempo|ninguna jugada|solo con personas|se juega a|compañero|dupla|dos lugares|ya estás|suscripción|te sacó|faltan jugadores|no está en la mesa/i.test(
        e?.message ?? ''
      )
    if (!isUser) console.error(e)
    return json({ error: isUser ? e.message : 'Algo salió mal en el servidor. Probá de nuevo.' }, isUser ? 400 : 500)
  }
})
