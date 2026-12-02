// Tu mano: las cartas se arrastran. Soltarla en la mesa la juega; soltarla entre
// las otras cartas cambia el orden (el orden es solo tuyo, dura lo que dura la mano).
import { useEffect, useRef, useState } from 'react'
import Card, { launchCard } from './Card.jsx'

const HINT_KEY = 'truco.dragHint'
const MOVE_PX = 6 // menos que esto es un toque, no un arrastre

const hintSeen = () => {
  try {
    return localStorage.getItem(HINT_KEY) === '1'
  } catch {
    return false
  }
}

const HINT_TEXT = { gana: 'Gana', parda: 'Parda', pierde: 'No alcanza' }

export default function MyHand({ cards, playable, hints = {}, onPlay }) {
  const [order, setOrder] = useState(cards)
  const [drag, setDrag] = useState(null) // { id, x0, y0, dx, dy, moved, over }
  const [showHint, setShowHint] = useState(() => !hintSeen())
  const handRef = useRef(null)
  const slots = useRef({})

  // Las cartas que llegan del juego mandan; el orden propio se mantiene para las que siguen en la mano
  const key = [...cards].sort().join()
  useEffect(() => {
    setOrder((o) => {
      const kept = o.filter((c) => cards.includes(c))
      return [...kept, ...cards.filter((c) => !kept.includes(c))]
    })
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = [...order.filter((c) => cards.includes(c)), ...cards.filter((c) => !order.includes(c))]

  // Arriba de la mano está la mesa: soltar ahí es jugar
  const overTable = (y) => {
    const top = handRef.current?.getBoundingClientRect().top ?? 0
    return y < top - 4
  }

  const down = (id) => (e) => {
    if (e.button !== undefined && e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDrag({ id, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, over: false })
  }
  const move = (e) =>
    setDrag((d) => {
      if (!d) return d
      const dx = e.clientX - d.x0
      const dy = e.clientY - d.y0
      return { ...d, dx, dy, moved: d.moved || Math.hypot(dx, dy) > MOVE_PX, over: overTable(e.clientY) }
    })
  const up = (e) => {
    const d = drag
    setDrag(null)
    if (!d?.moved) return
    if (overTable(e.clientY)) {
      if (playable.includes(d.id)) {
        play(d.id)
        if (showHint) {
          setShowHint(false)
          try {
            localStorage.setItem(HINT_KEY, '1')
          } catch {
            /* sin storage */
          }
        }
      }
      return
    }
    // Reordenar: queda antes de la primera carta cuyo centro está a la derecha de donde se soltó
    const others = shown.filter((c) => c !== d.id)
    const centers = others.map((c) => {
      const r = slots.current[c]?.getBoundingClientRect()
      return r ? r.left + r.width / 2 : 0
    })
    const at = centers.filter((x) => x < e.clientX).length
    setOrder([...others.slice(0, at), d.id, ...others.slice(at)])
  }
  const cancel = () => setDrag(null)
  // Juega la carta y anota desde dónde sale (la mesa la hace volar desde ahí)
  const play = (id) => {
    launchCard(id, slots.current[id]?.querySelector('.card')?.getBoundingClientRect())
    onPlay(id)
  }

  const myTurn = playable.length > 0
  return (
    <section className="my-hand" ref={handRef}>
      {showHint && myTurn && <p className="drag-hint">Arrastrá una carta a la mesa para jugarla</p>}
      {shown.map((id) => {
        const canPlay = playable.includes(id)
        const d = drag?.id === id ? drag : null
        return (
          <div
            key={id}
            ref={(el) => (slots.current[id] = el)}
            className={`hand-slot ${canPlay ? 'is-playable' : ''} ${d?.moved ? 'is-dragging' : ''} ${d?.moved && d.over && canPlay ? 'is-over' : ''}`}
            style={d?.moved ? { transform: `translate(${d.dx}px, ${d.dy}px) scale(1.06)` } : undefined}
            role="button"
            tabIndex={0}
            aria-label={canPlay ? 'Jugar esta carta (arrastrala a la mesa)' : 'Carta de tu mano'}
            onPointerDown={down(id)}
            onPointerMove={d ? move : undefined}
            onPointerUp={d ? up : undefined}
            onPointerCancel={cancel}
            onKeyDown={(e) => {
              // Con teclado, Enter juega la carta
              if ((e.key === 'Enter' || e.key === ' ') && canPlay) {
                e.preventDefault()
                play(id)
              }
            }}
          >
            <Card id={id} size="lg" />
            {hints[id] && !d?.moved && <span className={`card-hint hint-${hints[id]}`}>{HINT_TEXT[hints[id]]}</span>}
          </div>
        )
      })}
    </section>
  )
}
