// Voces de la mesa: cada jugador canta con la voz que eligió (Tomás o Julieta).
// Se usa Web Audio: una vez que la persona tocó la pantalla, puede sonar en cualquier momento
// (por ejemplo, cuando el rival canta truco), también en iPhone.
import { useEffect, useState } from 'react'

export const VOICES = [
  ['tomas', 'Tomás'],
  ['julieta', 'Julieta'],
]
const BASE = `${import.meta.env.BASE_URL}voces/`
const KEY = 'truco.voices'

/** Archivo de cada cosa que se dice. */
const CALL_FILE = {
  truco: 'truco',
  retruco: 'retruco',
  vale4: 'valecuatro',
  envido: 'envido',
  real: 'realenvido',
  falta: 'faltaenvido',
  flor: 'flor',
  contraflor: 'contraflor',
  contraflor_resto: 'contrafloralresto',
}
const TYPE_FILE = {
  accept: 'quiero',
  reject: 'noquiero',
  achico: 'conflormeachico',
  mazo: 'mevoyalmazo',
  buenas: 'sonbuenas',
  timeout: 'semeacaboeltiempo',
}
/** Nombre del audio para una acción ({ type, call }) o una entrada del registro ({ t, call }). */
export function voiceFile(a) {
  const type = a.type ?? a.t
  if (type === 'call') return CALL_FILE[a.call] ?? null
  return TYPE_FILE[type] ?? null
}

/** Voz de un jugador: la que eligió o, si no eligió, una fija según su cuenta. */
export function voiceOf(profile, fallbackId) {
  const v = profile?.truco_voice
  if (v === 'tomas' || v === 'julieta') return v
  const id = String(profile?.id ?? fallbackId ?? '')
  let h = 0
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return h % 2 ? 'julieta' : 'tomas'
}
export const otherVoice = (v) => (v === 'tomas' ? 'julieta' : 'tomas')

// ---------- Reproducción ----------
let enabled = readEnabled()
let ctx = null
const buffers = new Map() // 'tomas/truco' -> Promise<AudioBuffer>
const listeners = new Set()

function readEnabled() {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

function getCtx() {
  if (ctx) return ctx
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    ctx = new Ctx()
  } catch {
    ctx = null
  }
  return ctx
}

// Con el primer toque se despierta el audio (después ya puede sonar solo)
if (typeof window !== 'undefined') {
  const wake = () => {
    const c = getCtx()
    if (c && c.state !== 'running') c.resume().catch(() => {})
  }
  window.addEventListener('pointerdown', wake, { passive: true })
  window.addEventListener('keydown', wake)
}

function load(name) {
  if (!buffers.has(name)) {
    const c = getCtx()
    const p = fetch(`${BASE}${name}.mp3`)
      .then((r) => {
        if (!r.ok) throw new Error('sin audio')
        return r.arrayBuffer()
      })
      .then((data) => new Promise((ok, fail) => c.decodeAudioData(data, ok, fail)))
    p.catch(() => buffers.delete(name)) // si falló, se reintenta la próxima vez
    buffers.set(name, p)
  }
  return buffers.get(name)
}

/** Dice algo con una voz. `what`: una acción o una entrada del registro. */
export function speak(voice, what) {
  if (!enabled) return
  const file = voiceFile(what)
  const c = getCtx()
  if (!file || !c || !voice) return
  if (c.state !== 'running') c.resume().catch(() => {})
  load(`${voice}/${file}`)
    .then((buffer) => {
      if (c.state !== 'running') return
      const src = c.createBufferSource()
      src.buffer = buffer
      src.connect(c.destination)
      src.start()
    })
    .catch(() => {})
}

/** Deja listos los audios de estas voces (para que la primera vez no tarde). */
export function preloadVoices(voices) {
  if (!getCtx()) return
  for (const v of new Set(voices))
    for (const f of [...Object.values(CALL_FILE), ...Object.values(TYPE_FILE)]) load(`${v}/${f}`).catch(() => {})
}

export function setVoicesEnabled(on) {
  enabled = on
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* sin storage */
  }
  listeners.forEach((cb) => cb(on))
}

/** Para el interruptor de la configuración. */
export function useVoicesEnabled() {
  const [on, setOn] = useState(enabled)
  useEffect(() => {
    listeners.add(setOn)
    return () => listeners.delete(setOn)
  }, [])
  return [on, setVoicesEnabled]
}
