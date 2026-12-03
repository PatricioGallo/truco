// Compartir el resultado de una partida: arma una imagen para historias (1080×1920) con el marcador,
// el rival y el link para invitar, y la manda al menú de compartir del celular (o la descarga).
import { inviteLink, INVITE_PRIZE } from './invite.js'

const W = 1080
const H = 1920
const BRASS = '#e3c478'
const CREAM = '#f3e6c8'

function myProfile() {
  try {
    return JSON.parse(localStorage.getItem('truco.profile'))
  } catch {
    return null
  }
}

const loadImage = (src) =>
  new Promise((resolve) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = src
  })

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** Achica la letra hasta que el texto entre en `max` px de ancho. */
function fitText(ctx, text, size, max, family) {
  let s = size
  ctx.font = `${family.replace('$', s)}`
  while (ctx.measureText(text).width > max && s > 20) {
    s -= 4
    ctx.font = `${family.replace('$', s)}`
  }
}

/**
 * Dibuja la imagen. `won`: si ganó mi equipo · `mine`/`theirs`: puntos · `rivals`: nombres de los rivales
 * · `players`: 2 o 4.
 */
export async function resultImage({ won, mine, theirs, rivals = [], players = 2 }) {
  await Promise.all([
    document.fonts?.load('120px "Alfa Slab One"'),
    document.fonts?.load('800 60px "Bricolage Grotesque"'),
  ]).catch(() => {})
  const base = import.meta.env?.BASE_URL ?? '/'
  const cards = await Promise.all(['1e', '1b', '7e'].map((id) => loadImage(`${base}naipes/${id}.webp`)))

  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')

  // Fondo: madera oscura
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, '#3a2519')
  bg.addColorStop(1, '#1a100b')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  // Paño de la mesa
  const felt = ctx.createRadialGradient(W / 2, 760, 80, W / 2, 900, 900)
  felt.addColorStop(0, won ? '#2f7a4c' : '#5b3a2a')
  felt.addColorStop(1, won ? '#143d27' : '#2c1a12')
  roundRect(ctx, 70, 250, W - 140, 1320, 64)
  ctx.fillStyle = felt
  ctx.fill()
  ctx.lineWidth = 14
  ctx.strokeStyle = BRASS
  ctx.stroke()
  roundRect(ctx, 100, 280, W - 200, 1260, 48)
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgb(227 196 120 / 0.45)'
  ctx.stroke()

  ctx.textAlign = 'center'
  ctx.textBaseline = 'alphabetic'

  // Marca arriba
  ctx.fillStyle = BRASS
  ctx.font = '120px "Alfa Slab One", serif'
  ctx.fillText('TRUCAZO', W / 2, 190)

  // Abanico de cartas
  const cw = 230
  const ch = Math.round(cw * 1.54)
  cards.forEach((img, i) => {
    if (!img) return
    ctx.save()
    ctx.translate(W / 2 + (i - 1) * 150, 720)
    ctx.rotate(((i - 1) * 14 * Math.PI) / 180)
    ctx.shadowColor = 'rgb(0 0 0 / 0.45)'
    ctx.shadowBlur = 30
    ctx.shadowOffsetY = 12
    roundRect(ctx, -cw / 2, -ch, cw, ch, 18)
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.shadowColor = 'transparent'
    ctx.clip()
    ctx.drawImage(img, -cw / 2, -ch, cw, ch)
    ctx.restore()
  })

  // Resultado
  const word = players === 4 ? (won ? '¡GANAMOS!' : 'PERDIMOS') : won ? '¡GANÉ!' : 'PERDÍ'
  ctx.fillStyle = won ? BRASS : CREAM
  fitText(ctx, word, 190, W - 260, '$px "Alfa Slab One", serif')
  ctx.shadowColor = 'rgb(0 0 0 / 0.4)'
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 8
  ctx.fillText(word, W / 2, 960)
  ctx.shadowColor = 'transparent'

  ctx.fillStyle = CREAM
  ctx.font = '230px "Alfa Slab One", serif'
  ctx.fillText(`${mine}`, W / 2 - 230, 1230)
  ctx.fillText(`${theirs}`, W / 2 + 230, 1230)
  ctx.font = '800 64px "Bricolage Grotesque", sans-serif'
  ctx.fillStyle = 'rgb(243 230 200 / 0.7)'
  ctx.fillText('a', W / 2, 1180)

  const vs = rivals.filter(Boolean)
  if (vs.length) {
    const text = `contra ${vs.join(' y ')}`
    ctx.fillStyle = CREAM
    fitText(ctx, text, 66, W - 300, '800 $px "Bricolage Grotesque", sans-serif')
    ctx.fillText(text, W / 2, 1360)
  }

  // Al pie: la invitación
  ctx.fillStyle = CREAM
  ctx.font = '800 62px "Bricolage Grotesque", sans-serif'
  ctx.fillText('¿Te animás a una mano?', W / 2, 1700)
  ctx.fillStyle = BRASS
  ctx.font = '86px "Alfa Slab One", serif'
  ctx.fillText('eltrucazo.com', W / 2, 1810)

  return new Promise((resolve) => c.toBlob(resolve, 'image/png'))
}

/**
 * Comparte el resultado: el menú del celular con la imagen y el link, o se descarga la imagen.
 * Devuelve 'shared' | 'downloaded' | null (si canceló).
 */
export async function shareResult(result) {
  const blob = await resultImage(result)
  const me = myProfile()
  const url = me?.username ? inviteLink(me) : 'https://eltrucazo.com/'
  const word = result.won ? (result.players === 4 ? 'Ganamos' : 'Gané') : result.players === 4 ? 'Perdimos' : 'Perdí'
  const text = `${word} ${result.mine} a ${result.theirs} en el Trucazo 🃏 ¿Te animás? Entrá con mi link y los dos ganamos ${INVITE_PRIZE} trucoins:`
  const file = blob && new File([blob], 'trucazo.png', { type: 'image/png' })
  if (file && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: `${text} ${url}` })
      return 'shared'
    } catch (e) {
      if (e?.name === 'AbortError') return null
    }
  }
  if (!blob) return null
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'trucazo.png'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
  return 'downloaded'
}
