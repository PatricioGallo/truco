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
/** Las voces de regalo (las demás se compran en la tienda): una de hombre y una de mujer. */
export const DEFAULT_VOICES = ['tomas', 'julieta']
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
export function voiceOf(profile, fallbackId = profile?.id, salt = null) {
  const v = profile?.truco_voice
  // Eligió "aleatoria" en la colección: una por partida (`salt` = id de la sala), la misma para todos
  if (salt && profile?.truco_collection?.voices === 'random') return hashVoice(`${fallbackId}:${salt}`)
  if (isVoice(v)) return v
  if (!fallbackId) return 'tomas'
  return hashVoice(fallbackId)
}
function hashVoice(key) {
  let h = 0
  for (const ch of String(key)) h = (h * 31 + ch.charCodeAt(0)) | 0
  return DEFAULT_VOICES[Math.abs(h) % DEFAULT_VOICES.length] // sin elegir o "aleatoria": entre las de regalo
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
/** Si eligió (o le tocó al registrarse como mujer) una voz de mujer: para decirle "Ella" en la mesa. */
export const hasFemaleVoice = (profile) => FEMALE.includes(profile?.truco_voice)
export const voiceForSex = (sex) => (sex === 'mujer' ? 'julieta' : sex === 'hombre' ? 'tomas' : pick(DEFAULT_VOICES)) // al registrarse, una de regalo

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

// ---------- Ruido de carta ----------
// Una carta que cae sobre el paño: un roce corto de papel (ruido filtrado) y un golpecito
// grave y muy suave. Se arma en el momento, sin archivos; varía apenas para que no suene a copia.
let noiseBuffer = null
export function playCardSound() {
  if (!enabled) return
  const c = getCtx()
  if (!c || c.state !== 'running') return
  try {
    const t = c.currentTime + 0.005
    const vary = 0.9 + Math.random() * 0.2
    if (!noiseBuffer) {
      const len = Math.floor(c.sampleRate * 0.12)
      noiseBuffer = c.createBuffer(1, len, c.sampleRate)
      const d = noiseBuffer.getChannelData(0)
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    }
    const out = c.createGain()
    out.gain.value = 0.35
    out.connect(c.destination)

    // Roce del papel
    const noise = c.createBufferSource()
    noise.buffer = noiseBuffer
    const band = c.createBiquadFilter()
    band.type = 'bandpass'
    band.frequency.value = 2400 * vary
    band.Q.value = 0.8
    const nGain = c.createGain()
    nGain.gain.setValueAtTime(0.0001, t)
    nGain.gain.exponentialRampToValueAtTime(0.5, t + 0.004)
    nGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.09)
    noise.connect(band).connect(nGain).connect(out)
    noise.start(t)
    noise.stop(t + 0.12)

    // Golpecito sobre el paño
    const thump = c.createOscillator()
    thump.type = 'sine'
    thump.frequency.setValueAtTime(170 * vary, t)
    thump.frequency.exponentialRampToValueAtTime(80, t + 0.06)
    const tGain = c.createGain()
    tGain.gain.setValueAtTime(0.0001, t)
    tGain.gain.exponentialRampToValueAtTime(0.35, t + 0.003)
    tGain.gain.exponentialRampToValueAtTime(0.0001, t + 0.07)
    thump.connect(tGain).connect(out)
    thump.start(t)
    thump.stop(t + 0.08)
  } catch {
    /* sin audio */
  }
}
