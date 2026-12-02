// Notificaciones push (Web Push con claves VAPID).
// La clave privada vive en el secreto VAPID_PRIVATE_KEY de las Edge Functions.
// Si falta, los avisos simplemente no se mandan: el juego sigue andando igual.

export const VAPID_PUBLIC_KEY = 'BMEYTUOVqG7dyI29aYZ0YlyYn2-v1Ci9gk7l_0SAyBorwVrAAPqTDVM7K12Z6978b1wOsuceMxcWc8C9ROCv5CE'

type Kind = 'invites' | 'friends' | 'turn' | 'news' | 'signups' | 'test'

// Qué opción de la configuración apaga cada tipo de aviso
const SETTING: Record<string, string> = {
  invites: 'notify_invites',
  friends: 'notify_friends',
  turn: 'notify_turn',
  news: 'notify_news',
  signups: 'notify_signups',
}
type Payload = { title: string; body: string; tag?: string; url?: string }

let webpush: any = null
async function client() {
  if (webpush) return webpush
  const secret = Deno.env.get('VAPID_PRIVATE_KEY')
  if (!secret) return null
  // Se carga recién cuando hace falta, así un problema con la librería no afecta al juego
  const mod: any = await import('npm:web-push@3.6.7')
  const wp = mod.default ?? mod
  wp.setVapidDetails(Deno.env.get('SUPABASE_URL')!, VAPID_PUBLIC_KEY, secret)
  webpush = wp
  return wp
}

/** Manda el aviso a esas suscripciones, de a tandas. Devuelve a cuántos celulares llegó. */
async function deliver(admin: any, wp: any, subs: any[], payload: Payload, ttl: number) {
  let sent = 0
  for (let i = 0; i < subs.length; i += 50) {
    await Promise.all(
      subs.slice(i, i + 50).map(async (s: any) => {
        try {
          await wp.sendNotification(s.subscription, JSON.stringify({ url: './', ...payload }), { TTL: ttl })
          sent++
        } catch (e: any) {
          // El celular ya no acepta avisos (desinstaló o revocó el permiso): se borra
          if (e?.statusCode === 404 || e?.statusCode === 410) await admin.from('truco_push_subs').delete().eq('endpoint', s.endpoint)
          else console.error('push', e?.statusCode, e?.body ?? String(e))
        }
      })
    )
  }
  return sent
}

/** Saca a quienes apagaron ese tipo de aviso en la configuración. */
async function allowed(admin: any, ids: string[], kind: Kind) {
  const col = SETTING[kind]
  if (!col || !ids.length) return ids
  const { data } = await admin.from('truco_settings').select(`user_id, ${col}`).in('user_id', ids)
  const off = new Set((data ?? []).filter((s: any) => s[col] === false).map((s: any) => s.user_id))
  return ids.filter((id) => !off.has(id))
}

/** Manda un aviso a los celulares de esas personas (respetando lo que eligió cada una). */
export async function sendPush(admin: any, userIds: string[], kind: Kind, payload: Payload) {
  try {
    const ids = [...new Set(userIds.filter(Boolean))]
    if (!ids.length) return 0
    const wp = await client()
    if (!wp) return 0
    const targets = await allowed(admin, ids, kind)
    if (!targets.length) return 0
    const { data: subs } = await admin.from('truco_push_subs').select('endpoint, subscription').in('user_id', targets)
    // "Te toca" no sirve tarde: si el celular está apagado, que no llegue después
    return await deliver(admin, wp, subs ?? [], payload, kind === 'turn' ? 60 : 3600)
  } catch (e) {
    console.error('push', e)
    return 0
  }
}

/** Avisos generales (novedades): a todos los celulares con avisos, menos a quien los apagó. */
export async function broadcastPush(admin: any, payload: Payload) {
  const wp = await client()
  if (!wp) return { configured: false, sent: 0 }
  const subs: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('truco_push_subs').select('endpoint, user_id, subscription').range(from, from + 999)
    if (error) throw error
    subs.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const ok = new Set(await allowed(admin, [...new Set(subs.map((s) => s.user_id))], 'news'))
  const sent = await deliver(admin, wp, subs.filter((s) => ok.has(s.user_id)), payload, 24 * 3600)
  return { configured: true, sent }
}
