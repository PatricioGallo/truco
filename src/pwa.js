// La app instalada en el celular (PWA): instalación y notificaciones push.
import * as api from '@api'
import { VAPID_PUBLIC_KEY } from './config.js'

const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''

/** 'ios' | 'android' | 'desktop' */
export function platform() {
  const iPadOS = /Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return 'desktop'
}

/** En iPhone, ¿es Safari? (en otros navegadores el botón Compartir está en otro lado) */
export const isIosSafari = () => platform() === 'ios' && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(ua)

/** ¿Se está usando como app instalada (pantalla completa, desde el ícono)? */
export function isStandalone() {
  return (
    (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)').matches) ||
    (typeof navigator !== 'undefined' && navigator.standalone === true)
  )
}

/**
 * En la app instalada no se puede hacer zoom: ni pellizcando, ni con doble toque,
 * ni al tocar un campo de texto (en el iPhone hace zoom solo), ni con Ctrl en la compu.
 */
export function lockZoomWhenInstalled() {
  if (typeof window === 'undefined' || !isStandalone()) return
  document.documentElement.classList.add('is-installed')
  const meta = document.querySelector('meta[name="viewport"]')
  if (meta && !/user-scalable/.test(meta.content)) meta.content += ', maximum-scale=1, user-scalable=no'
  const stop = (e) => e.preventDefault()
  // iPhone: Safari ignora user-scalable=no, así que el pellizco se frena a mano
  document.addEventListener('gesturestart', stop, { passive: false })
  document.addEventListener('gesturechange', stop, { passive: false })
  document.addEventListener('gestureend', stop, { passive: false })
  document.addEventListener('touchmove', (e) => (e.touches.length > 1 || (e.scale ?? 1) !== 1) && e.preventDefault(), { passive: false })
  // Compu: Ctrl + rueda y Ctrl + / − / 0
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), { passive: false })
  window.addEventListener('keydown', (e) => (e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key) && e.preventDefault())
}

// ---------- Instalar (Android / Chrome) ----------
// El navegador avisa una sola vez que se puede instalar; guardamos ese aviso para usarlo con un botón.
let deferredPrompt = null
const listeners = new Set()
export function captureInstallPrompt() {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault()
    deferredPrompt = e
    listeners.forEach((cb) => cb(true))
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    listeners.forEach((cb) => cb(false))
  })
}
export const canPromptInstall = () => Boolean(deferredPrompt)
export function onInstallAvailable(cb) {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
/** Muestra el cartel de instalación del navegador. Devuelve true si la instaló. */
export async function promptInstall() {
  if (!deferredPrompt) return false
  deferredPrompt.prompt()
  const { outcome } = await deferredPrompt.userChoice
  deferredPrompt = null
  return outcome === 'accepted'
}

// ---------- Notificaciones push ----------
export const pushSupported = () =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

/** El service worker de la app (no existe en modo desarrollo). */
async function registration() {
  if (!('serviceWorker' in navigator)) return null
  return (await navigator.serviceWorker.getRegistration()) ?? null
}

function keyBytes(base64) {
  const pad = '='.repeat((4 - (base64.length % 4)) % 4)
  const raw = atob((base64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

/** Estado de las notificaciones en este celular: 'unsupported' | 'need-install' | 'no-sw' | 'denied' | 'on' | 'off' */
export async function pushStatus() {
  if (platform() === 'ios' && !isStandalone()) return 'need-install'
  if (!pushSupported()) return 'unsupported'
  if (Notification.permission === 'denied') return 'denied'
  const reg = await registration()
  if (!reg) return 'no-sw'
  const sub = await reg.pushManager.getSubscription()
  return sub && Notification.permission === 'granted' ? 'on' : 'off'
}

/** ¿La suscripción se hizo con la clave actual del servidor? */
function sameKey(sub) {
  const key = sub?.options?.applicationServerKey
  if (!key) return true // el navegador no la informa: se asume que sí
  const a = new Uint8Array(key)
  const b = keyBytes(VAPID_PUBLIC_KEY)
  return a.length === b.length && a.every((x, i) => x === b[i])
}

/** Suscripción de este celular con la clave actual (si había una con otra clave, se rehace). */
async function subscribe(reg) {
  let sub = await reg.pushManager.getSubscription()
  if (sub && !sameKey(sub)) {
    await api.pushUnsubscribe(sub.endpoint).catch(() => {})
    await sub.unsubscribe().catch(() => {})
    sub = null
  }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC_KEY) })
  await api.pushSubscribe(sub.toJSON())
}

/** Activa las notificaciones en este celular. */
export async function enablePush() {
  const reg = await registration()
  if (!reg) throw new Error('Las notificaciones funcionan en la app publicada, no en la versión de prueba.')
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') throw new Error('No diste permiso para las notificaciones.')
  await subscribe(reg)
}

/**
 * Al abrir la app: si los avisos ya estaban activados, renueva la suscripción en el servidor
 * (y la rehace si cambió la clave). Así nadie tiene que volver a activarlos a mano.
 */
export async function refreshPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return
    const reg = await registration()
    if (!reg || !(await reg.pushManager.getSubscription())) return
    await subscribe(reg)
  } catch {
    /* sin conexión o sin permiso: queda como estaba */
  }
}

/** Las desactiva en este celular. */
export async function disablePush() {
  const reg = await registration()
  const sub = await reg?.pushManager.getSubscription()
  if (!sub) return
  await api.pushUnsubscribe(sub.endpoint).catch(() => {})
  await sub.unsubscribe()
}
