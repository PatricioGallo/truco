// Colección: todo lo que tenés (lo que viene de regalo y lo que ganes) y qué usás en las partidas.
import { useEffect, useState } from 'react'
import * as api from '@api'
import Icon from './Icon.jsx'
import Card from './Card.jsx'
import MesaDecor from './MesaDecor.jsx'
import { MESAS_CLARAS } from '../mesas.js'
import { speak, voiceOf } from '../voices.js'
import { CATEGORIES, RANDOM, ownedItems, choiceOf, setMyCollection } from '../collection.js'
import { CoinBalance } from './Coins.jsx'
import { takeNew, useNewItems } from '../newItems.js'

const TAB_KEY = 'truco.collectionTab'

/** Consumibles: el multiplicador activo y los que tenés guardados para activar. */
function Consumables({ cat, fresh = [] }) {
  const [stock, setStock] = useState(null) // { item_id: qty }
  const [boost, setBoost] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const load = () =>
    Promise.all([api.myConsumables(), api.myBoost()])
      .then(([rows, b]) => {
        setStock(Object.fromEntries(rows.map((r) => [r.item_id, r.qty])))
        setBoost(b)
      })
      .catch((e) => setError(e.message))
  useEffect(() => {
    load()
  }, [])
  const activate = async (id) => {
    setBusy(true)
    setError('')
    try {
      await api.activateBoost(id)
      await load()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const owned = cat.items.filter((it) => stock?.[it.id] > 0).sort((a, b) => fresh.includes(b.id) - fresh.includes(a.id))
  const active = boost && cat.items.find((it) => it.id === boost.item_id)
  return (
    <section className="settings-block">
      <h3>{cat.name}</h3>
      <p className="muted small">{cat.hint}</p>
      {error && <p className="form-error">{error}</p>}
      {active && (
        <div className="boost-active">
          <Preview category="consumables" id={active.id} />
          <span>
            <b>{active.name} activo</b>
            <span className="muted small">
              Te quedan {boost.wins_left} {boost.wins_left === 1 ? 'partida ganada' : 'partidas ganadas'} con x{boost.mult}
            </span>
          </span>
        </div>
      )}
      {stock === null ? (
        <p className="muted small">Cargando…</p>
      ) : owned.length === 0 ? (
        <p className="col-soon">
          <Icon name="bolt" size={18} strokeWidth={2} /> No tenés consumibles guardados. Se compran en la tienda.
        </p>
      ) : (
        <div className="col-grid col-consumables">
          {owned.map((it) => (
            <div key={it.id} className="col-item is-shop">
              <span className="col-qty">x{stock[it.id]}</span>
              {fresh.includes(it.id) && <span className="col-new">Nuevo</span>}
              <Preview category="consumables" id={it.id} />
              <b>{it.name}</b>
              <span className="muted small">{it.hint}</span>
              <button className="btn btn-small shop-buy" disabled={busy || Boolean(boost)} onClick={() => activate(it.id)}>
                Activar
              </button>
            </div>
          ))}
        </div>
      )}
      {boost && owned.length > 0 && <p className="muted small">Cuando se termine el activo, vas a poder activar otro.</p>}
    </section>
  )
}

/** Cómo se ve cada ítem en su tarjeta. */
export function Preview({ category, id }) {
  if (category === 'decks')
    return (
      <span className="col-deck">
        <Card id="1e" size="sm" deck={id} />
        <Card id="7o" size="sm" deck={id} />
        <Card id={null} size="sm" deck={id} />
      </span>
    )
  if (category === 'mesas')
    return (
      <span className={`felt mesa-${id} col-mesa ${MESAS_CLARAS.includes(id) ? 'is-light' : ''}`}>
        <MesaDecor mesa={id} />
      </span>
    )
  if (category === 'consumables') {
    const it = CATEGORIES.find((c) => c.id === 'consumables').items.find((x) => x.id === id)
    return (
      <span className={`col-boost boost-${id}`} aria-hidden="true">
        x{it?.mult}
      </span>
    )
  }
  if (category === 'dialogs')
    return (
      <span className="col-dialog" aria-hidden="true">
        <span className={`bubble is-preview dlg dlg-${id}`}>
          <span>¡Truco!</span>
        </span>
      </span>
    )
  if (category === 'voices')
    return (
      <span className="col-voice" aria-hidden="true">
        <Icon name="voice" size={30} strokeWidth={1.7} />
      </span>
    )
  return null
}

/** Tarjeta de "Aleatoria": una distinta en cada partida. */
function RandomPreview() {
  return (
    <span className="col-random" aria-hidden="true">
      ?
    </span>
  )
}

export default function Collection({ profile, onProfile, onBack, onShop }) {
  const [tab, setTabState] = useState(() => {
    try {
      const t = localStorage.getItem(TAB_KEY)
      return CATEGORIES.some((c) => c.id === t) ? t : 'voices'
    } catch {
      return 'voices'
    }
  })
  const setTab = (t) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      /* sin storage */
    }
  }
  const [items, setItems] = useState([]) // lo que ganaste o te regalaron
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    api
      .myItems()
      .then((rows) => {
        setItems(rows)
        setMyCollection(profile.truco_collection, rows)
      })
      .catch(() => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // Lo recién comprado: se marca como visto al abrir su pestaña, pero la etiqueta "Nuevo" queda mientras estés acá
  const unseen = useNewItems(profile.id)
  const [fresh, setFresh] = useState({}) // categoría -> ids nuevos
  useEffect(() => {
    const ids = takeNew(profile.id, tab)
    if (ids.length) setFresh((f) => ({ ...f, [tab]: [...new Set([...(f[tab] ?? []), ...ids])] }))
  }, [tab])
  const freshHere = fresh[tab] ?? []

  const cat = CATEGORIES.find((c) => c.id === tab)
  const owned = ownedItems(cat.id, items).sort((a, b) => freshHere.includes(b.id) - freshHere.includes(a.id))
  const total = cat.items.length
  // Qué está elegido: la voz sale de truco_voice (salvo "aleatoria"); lo demás, de truco_collection
  const chosen = (() => {
    const c = choiceOf(profile, cat.id)
    if (cat.id === 'voices') return c === RANDOM ? RANDOM : voiceOf(profile)
    const has = (id) => owned.some((o) => o.id === id) // lo elegido puede haber vencido (regalo de temporada)
    if (cat.id === 'mesas') return c && c !== RANDOM && !has(c) ? RANDOM : (c ?? RANDOM) // nunca eligió: como siempre, una al azar
    if (cat.random) return c === RANDOM || has(c) ? c : owned[0]?.id
    return c ?? null
  })()

  const choose = async (value) => {
    if (busy || value === chosen) return
    setBusy(true)
    setError('')
    try {
      const collection = { ...(profile.truco_collection ?? {}), [cat.id]: value }
      let p = await api.setMyCollection(profile.id, collection)
      if (cat.id === 'voices' && value !== RANDOM) {
        p = await api.setMyVoice(profile.id, value)
        speak(value, { type: 'call', call: 'truco' })
      }
      setMyCollection(p.truco_collection, items)
      onProfile(p)
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const changeTab = (t) => {
    setTab(t)
    setError('')
  }
  return (
    <main className="settings collection">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <div className="col-title-row">
        <h2 className="page-title">Colección</h2>
        <CoinBalance />
      </div>
      <nav className="settings-tabs" role="tablist" aria-label="Categorías de la colección">
        {CATEGORIES.map((c) => (
          <button key={c.id} role="tab" aria-selected={tab === c.id} onClick={() => changeTab(c.id)}>
            <Icon name={c.icon} size={22} strokeWidth={1.9} />
            {c.name}
            {unseen.some((x) => x.kind === c.id) && <span className="tab-dot" aria-label="Hay algo nuevo" />}
          </button>
        ))}
      </nav>

      <div className="settings-panel" role="tabpanel" key={tab}>
        {cat.consumable ? (
          <Consumables cat={cat} fresh={freshHere} />
        ) : (
          <section className="settings-block">
            <div className="col-head">
              <h3>{cat.name}</h3>
              {total > 0 && (
                <span className="muted small">
                  Tenés {owned.length} de {total}
                </span>
              )}
            </div>
            <p className="muted small">{cat.hint}</p>
            {error && <p className="form-error">{error}</p>}

            <div className={`col-grid col-${cat.id}`} role="radiogroup" aria-label={cat.name}>
              {cat.none && (
                <button className="col-item" role="radio" aria-checked={chosen === null} disabled={busy} onClick={() => choose(null)}>
                  <span className="col-random" aria-hidden="true">
                    —
                  </span>
                  <b>{cat.none}</b>
                </button>
              )}
              {cat.random && owned.length > 1 && (
                <button className="col-item" role="radio" aria-checked={chosen === RANDOM} disabled={busy} onClick={() => choose(RANDOM)}>
                  <RandomPreview />
                  <b>Aleatoria</b>
                  <span className="muted small">Una distinta en cada partida</span>
                </button>
              )}
              {owned.map((it) => (
                <button
                  key={it.id}
                  className="col-item"
                  role="radio"
                  aria-checked={chosen === it.id}
                  disabled={busy}
                  onClick={() => (cat.id === 'voices' && chosen === it.id ? speak(it.id, { type: 'call', call: 'truco' }) : choose(it.id))}
                >
                  <Preview category={cat.id} id={it.id} />
                  <b>{it.name}</b>
                  {it.hint && <span className="muted small">{it.hint}</span>}
                  {chosen === it.id && <span className="col-check">En uso</span>}
                  {it.gift && <span className="col-gift">{it.gift.label} · hasta el 8/1</span>}
                  {freshHere.includes(it.id) && <span className="col-new">Nuevo</span>}
                </button>
              ))}
              {cat.items
                .filter((it) => it.unlock && !owned.some((o) => o.id === it.id))
                .map((it) => (
                  <div key={it.id} className="col-item is-locked" aria-disabled="true">
                    <Preview category={cat.id} id={it.id} />
                    <b>{it.name}</b>
                    <span className="col-lock">
                      <Icon name="lock" size={13} strokeWidth={2.4} /> {it.unlock}
                    </span>
                  </div>
                ))}
            </div>

            {cat.id === 'voices' && <p className="muted small">Tocá una voz para elegirla y escucharla.</p>}
          </section>
        )}
        {onShop && (
          <button className="btn btn-ghost col-to-shop" onClick={onShop}>
            <Icon name="shop" size={20} strokeWidth={1.9} /> ¿Querés más? Andá a la tienda
          </button>
        )}

        {!cat.items.length && (
          <p className="col-soon">
            <Icon name="flame" size={18} strokeWidth={2} /> Todavía no hay {cat.name.toLowerCase()} para ganar. ¡Muy pronto!
          </p>
        )}
      </div>
    </main>
  )
}
