// Música de fondo (folclore) para el inicio y las salas de espera. En la partida no suena.
// Temas de RedPanal con licencia CC BY-SA 4.0 (ver créditos en el inicio y public/musica/LICENCIA.txt).
import { useEffect, useState } from 'react'

const BASE = `${import.meta.env.BASE_URL}musica/`
export const TRACKS = [
  { file: 'chacarera.mp3', title: 'Chacarera', author: 'juanchopp', url: 'https://redpanal.org/a/chacarera/' },
  { file: 'la-del-recuerdo.mp3', title: 'La del recuerdo', author: 'chazafolk', url: 'https://redpanal.org/a/la-del-recuerdo/' },
]
const KEY = 'truco.music'
const VOLUME = 0.35
const FADE_MS = 900

let audio = null
let index = Math.floor(Math.random() * TRACKS.length)
let wanted = false // la pantalla actual quiere música
let enabled = readEnabled() // la persona la tiene prendida
let fade = null
let waitingGesture = false
const listeners = new Set()

function readEnabled() {
  try {
    return localStorage.getItem(KEY) !== 'off'
  } catch {
    return true
  }
}

function getAudio() {
  if (audio) return audio
  audio = new Audio()
  audio.preload = 'none'
  audio.volume = 0
  // Al terminar un tema pasa al otro
  audio.addEventListener('ended', () => {
    index = (index + 1) % TRACKS.length
    audio.src = BASE + TRACKS[index].file
    audio.play().catch(() => {})
  })
  return audio
}

function fadeTo(target, then) {
  clearInterval(fade)
  const a = getAudio()
  const step = (target - a.volume) / (FADE_MS / 50)
  if (!step) return then?.()
  fade = setInterval(() => {
    const v = a.volume + step
    if ((step > 0 && v >= target) || (step < 0 && v <= target)) {
      a.volume = target
      clearInterval(fade)
      then?.()
    } else a.volume = Math.max(0, Math.min(1, v))
  }, 50)
}

/** Los navegadores no dejan sonar nada hasta que la persona toca la pantalla: se reintenta con el primer toque. */
function afterGesture() {
  if (waitingGesture) return
  waitingGesture = true
  const go = () => {
    waitingGesture = false
    window.removeEventListener('pointerdown', go)
    window.removeEventListener('keydown', go)
    sync()
  }
  window.addEventListener('pointerdown', go)
  window.addEventListener('keydown', go)
}

function sync() {
  const should = wanted && enabled && document.visibilityState === 'visible'
  const a = getAudio()
  if (should) {
    if (!a.src) a.src = BASE + TRACKS[index].file
    if (a.paused) {
      a.play()
        .then(() => fadeTo(VOLUME))
        .catch(() => afterGesture())
    } else fadeTo(VOLUME)
  } else if (!a.paused) {
    fadeTo(0, () => a.pause())
  }
}

if (typeof document !== 'undefined') document.addEventListener('visibilitychange', sync)

export function setMusicWanted(on) {
  if (wanted === on) return
  wanted = on
  sync()
}

export function setMusicEnabled(on) {
  enabled = on
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off')
  } catch {
    /* sin storage */
  }
  listeners.forEach((cb) => cb(on))
  sync()
}

/** Para el interruptor de la configuración. */
export function useMusicEnabled() {
  const [on, setOn] = useState(enabled)
  useEffect(() => {
    listeners.add(setOn)
    return () => listeners.delete(setOn)
  }, [])
  return [on, setMusicEnabled]
}
