// Invitar amigos: cada jugador tiene su link (eltrucazo.com/?amigo=usuario).
// Quien entra por ese link y crea su cuenta queda anotado como invitado; cuando termina su primera
// partida, los dos ganan trucoins (lo paga la base).
import * as api from '@api'

const KEY = 'truco.amigo'
export const INVITE_PRIZE = 200

// Se guarda apenas carga la página (antes de iniciar sesión) y se saca de la dirección
try {
  const params = new URLSearchParams(window.location.search)
  const amigo = params.get('amigo')?.trim().toLowerCase()
  if (amigo && /^[a-z0-9_.]{2,30}$/.test(amigo)) localStorage.setItem(KEY, amigo)
  if (params.has('amigo')) {
    params.delete('amigo')
    const q = params.toString()
    window.history.replaceState(null, '', window.location.pathname + (q ? `?${q}` : '') + window.location.hash)
  }
} catch {
  /* sin storage */
}

/** Usuario de quien me invitó (si entré por un link y todavía no se anotó). */
export function pendingInvite() {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/** Ya con sesión: me anota como invitado. Devuelve quién me invitó, o null. */
export async function claimPendingInvite(profile) {
  const amigo = pendingInvite()
  if (!amigo || !profile) return null
  let res
  try {
    res = await api.claimInvite(amigo)
  } catch {
    return null // sin conexión: se prueba la próxima vez
  }
  try {
    localStorage.removeItem(KEY)
  } catch {
    /* nada */
  }
  return res?.ok ? res.inviter : null
}

/** Mi link para invitar. */
export const inviteLink = (profile) => `https://eltrucazo.com/?amigo=${encodeURIComponent(profile.username)}`

export const inviteText = () =>
  `¿Un truquito? Jugá conmigo al Trucazo, el truco argentino online gratis. Si entrás con este link y jugás tu primera partida, los dos ganamos ${INVITE_PRIZE} trucoins 🃏`

/** Compartir el link: el menú del celular si hay, si no WhatsApp. Devuelve 'shared' | 'whatsapp' | null. */
export async function shareInvite(profile) {
  const url = inviteLink(profile)
  const text = inviteText()
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Trucazo', text, url })
      return 'shared'
    } catch (e) {
      if (e?.name === 'AbortError') return null
    }
  }
  window.open(whatsappLink(profile), '_blank', 'noopener')
  return 'whatsapp'
}

export const whatsappLink = (profile) => `https://wa.me/?text=${encodeURIComponent(`${inviteText()}\n${inviteLink(profile)}`)}`
