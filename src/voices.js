// Voces de la mesa: cada jugador canta con la voz que eligió (ver VOICES).
// Se usa Web Audio: una vez que la persona tocó la pantalla, puede sonar en cualquier momento
// (por ejemplo, cuando el rival canta truco), también en iPhone.
import { useEffect, useState } from 'react'

export const VOICES = [
  ['tomas', 'Tomás'],
  ['martin', 'Martín'],
  ['denis', 'Denis'],
  ['julieta', 'Julieta'],
  ['melani', 'Melani'],
]
export const VOICE_IDS = VOICES.map(([id]) => id)
const isVoice = (v) => VOICE_IDS.includes(v)
const MALE = ['tomas', 'martin', 'denis']
const FEMALE = ['julieta', 'melani']
const pick = (list) => list[Math.floor(Math.random() * list.length)]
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

/**
 * Voz de un jugador: la que eligió o le tocó al registrarse. Si no tiene (entró con Google),
 * una fija según su id, así todos lo escuchan igual.
 */
export function voiceOf(profile, fallbackId = profile?.id) {
  const v = profile?.truco_voice
  if (isVoice(v)) return v
  if (!fallbackId) return 'tomas'
  let h = 0
  for (const ch of String(fallbackId)) h = (h * 31 + ch.charCodeAt(0)) | 0
  return VOICE_IDS[Math.abs(h) % VOICE_IDS.length]
}

/** Voces para la compu, en orden al azar (se guarda en la partida para que no cambien). */
export const shuffledVoices = () => [...VOICE_IDS].sort(() => Math.random() - 0.5)

/** Voz de un asiento de la compu: las de `order` menos la tuya, una distinta por asiento. */
export function botVoice(seat, mine, order = VOICE_IDS) {
  const rest = order.filter((v) => v !== mine && isVoice(v))
  return rest[(seat - 1) % rest.length]
}

// ---------- Voz por defecto ----------
// Al registrarse (o la primera vez, si entró con Google) se pregunta el sexo solo para elegir
// la voz inicial: mujer → Julieta o Melani, hombre → Tomás, Martín o Denis, otro → cualquiera. El sexo no se guarda:
// queda solo la voz, que se puede cambiar en Configuración.
export const SEX_OPTIONS = [
  ['mujer', 'Mujer'],
  ['hombre', 'Hombre'],
  ['otro', 'Otro'],
]
export const voiceForSex = (sex) => pick(sex === 'mujer' ? FEMALE : sex === 'hombre' ? MALE : VOICE_IDS)

// Entre que se crea la cuenta y se carga el perfil, la voz elegida espera acá
const PENDING_KEY = 'truco.pendingVoice'
export function setPendingVoice(voice) {
  try {
    localStorage.setItem(PENDING_KEY, voice)
  } catch {
    /* sin storage */
  }
}
export function takePendingVoice() {
  try {
    const v = localStorage.getItem(PENDING_KEY)
    localStorage.removeItem(PENDING_KEY)
    return isVoice(v) ? v : null
  } catch {
    return null
  }
}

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

// ---------- iPhone: que se escuche aunque el celular esté en silencio ----------
// En iPhone, Web Audio es sonido "de ambiente": el modo silencio lo apaga. La música del inicio
// (un <audio>) no, y una vez que sonaba, arrastraba a las voces: por eso los cantos solo se
// escuchaban si antes habías prendido la música. Con las voces prendidas le avisamos al navegador
// que es sonido de juego ("playback"), como la música, y se escuchan igual.
let silentLoop = null
function setAudible(on) {
  try {
    if (navigator.audioSession) {
      navigator.audioSession.type = on ? 'playback' : 'auto'
      return
    }
  } catch {
    /* navegador sin esta opción */
  }
  // iPhone viejo (sin audioSession): un audio mudo en loop hace lo mismo
  if (!/iPhone|iPad|iPod/.test(navigator.userAgent)) return
  if (on) {
    if (!silentLoop) {
      silentLoop = new Audio(silentWavUrl())
      silentLoop.loop = true
      silentLoop.setAttribute('playsinline', '')
    }
    if (silentLoop.paused) silentLoop.play().catch(() => {})
  } else silentLoop?.pause()
}

/** Un WAV de 0,1 s de silencio, armado en el momento (sin bajar nada). */
function silentWavUrl() {
  const n = 800
  const b = new DataView(new ArrayBuffer(44 + n))
  const str = (o, s) => [...s].forEach((ch, i) => b.setUint8(o + i, ch.charCodeAt(0)))
  str(0, 'RIFF'); b.setUint32(4, 36 + n, true); str(8, 'WAVE'); str(12, 'fmt ')
  b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true)
  b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true)
  str(36, 'data'); b.setUint32(40, n, true)
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128)
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))
}

// Con un toque se despierta el audio (después ya puede sonar solo, cuando canta el rival).
// En iPhone el toque que cuenta es al soltar (touchend / click), no al apoyar el dedo.
if (typeof window !== 'undefined') {
  const wake = () => {
    if (!enabled) return
    setAudible(true)
    const c = getCtx()
    if (!c) return
    if (c.state !== 'running') c.resume().catch(() => {})
    // Un sonido mudo dentro del toque termina de destrabar el audio en Safari
    try {
      const src = c.createBufferSource()
      src.buffer = c.createBuffer(1, 1, 22050)
      src.connect(c.destination)
      src.start(0)
    } catch {
      /* nada */
    }
  }
  for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, wake, { passive: true })
  // Al volver a la app, el audio vuelve a quedar listo
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') silentLoop?.pause()
    else if (enabled && silentLoop) silentLoop.play().catch(() => {})
  })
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
  setAudible(on) // se llama desde el toque en el botón: vale como permiso para sonar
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
