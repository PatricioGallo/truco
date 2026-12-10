// Tienda: lo que se compra con trucoins, por secciones, con la oferta del día arriba.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import Icon from './Icon.jsx'
import { Preview } from './Collection.jsx'
import { CATEGORIES, setMyCollection } from '../collection.js'
import { CoinBalance, CoinIcon, useBalance, setBalance } from './Coins.jsx'
import { addNew } from '../newItems.js'
import { speak } from '../voices.js'

/** "Termina en 5 h 20 min" (se actualiza cada minuto). */
function useCountdown(endsAt) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(t)
  }, [])
  if (!endsAt) return ''
  const min = Math.max(0, Math.round((new Date(endsAt).getTime() - now) / 60000))
  const h = Math.floor(min / 60)
  return h ? `${h} h ${min % 60} min` : `${min} min`
}

/** El precio: tachado el normal si hay descuento. */
function Price({ price, offer }) {
  return (
    <span className="shop-price">
      {offer && offer < price && <s>{price}</s>}
      <CoinIcon size={16} />
      <b>{offer && offer < price ? offer : price}</b>
    </span>
  )
}

/** Confirmación de compra: qué comprás, cuánto cuesta y cómo te queda el saldo. Después, el "¡Listo!". */
function BuyDialog({ s, item, category, cost, balance, busy, error, done, onConfirm, onClose, onCollection }) {
  const after = balance === null ? null : balance - cost
  return createPortal(
    <div className="sheet-backdrop" onClick={busy ? undefined : onClose}>
      <div
        className="sheet buy-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="buy-title"
        onClick={(e) => e.stopPropagation()}
      >
        <span className={`buy-preview shop-${s.kind}`}>
          <Preview category={s.kind} id={s.item_id} />
        </span>
        {done ? (
          <>
            <h2 id="buy-title">¡Listo!</h2>
            <p className="buy-text">
              <b>{item.name}</b>{' '}
              {s.kind === 'consumables' ? 'ya está guardado: activalo desde tu colección, en Consumibles.' : 'ya está en tu colección.'}
            </p>
            <div className="sheet-actions">
              <button className="btn btn-ghost" onClick={onClose}>
                Seguir comprando
              </button>
              <button className="btn btn-primary" onClick={onCollection}>
                Ver mi colección
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="buy-title">¿Confirmás la compra?</h2>
            <p className="buy-text">
              Vas a comprar <b>{item.name}</b> ({category.name.toLowerCase()}).
            </p>
            <dl className="buy-summary">
              <div>
                <dt>Precio</dt>
                <dd>
                  {cost < s.price && <s>{s.price}</s>}
                  <CoinIcon size={16} /> <b>{cost}</b>
                </dd>
              </div>
              {balance !== null && (
                <div>
                  <dt>Tu saldo</dt>
                  <dd>
                    <CoinIcon size={16} /> {balance}
                  </dd>
                </div>
              )}
              {after !== null && (
                <div className="buy-after">
                  <dt>Te quedan</dt>
                  <dd>
                    <CoinIcon size={16} /> <b>{after}</b>
                  </dd>
                </div>
              )}
            </dl>
            {error && <p className="form-error">{error}</p>}
            <div className="sheet-actions">
              <button className="btn btn-ghost" onClick={onClose} disabled={busy}>
                Cancelar
              </button>
              <button className="btn btn-primary" onClick={onConfirm} disabled={busy}>
                {busy ? 'Comprando…' : `Comprar por ${cost}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  )
}

// Lo último que mostró la tienda: al volver aparece al instante y se actualiza por detrás
let shopCache = { userId: null }
const cacheFor = (userId) => (shopCache.userId === userId ? shopCache : null)
const remember = (userId, data) => {
  shopCache = { ...(shopCache.userId === userId ? shopCache : { userId }), ...data }
}

export default function Shop({ profile, onBack, onCollection }) {
  const cached = cacheFor(profile.id)
  const [shop, setShop] = useState(cached?.shop ?? null) // [{ kind, item_id, price, sale_price }]
  const [offer, setOffer] = useState(cached?.offer ?? null) // oferta del día
  const [items, setItems] = useState(cached?.items ?? []) // lo que ya tenés
  const [buying, setBuying] = useState(null) // el ítem de la tienda que se está por comprar (abre la confirmación)
  const [buyError, setBuyError] = useState('')
  const [bought, setBought] = useState(false) // la compra salió: el cartel muestra "¡Listo!"
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { ok, text }
  const balance = useBalance()
  const left = useCountdown(offer?.ends_at)

  const load = () =>
    Promise.all([api.shopItems(), api.dailyOffer().catch(() => null), api.myItems().catch(() => [])])
      .then(([s, o, mine]) => {
        remember(profile.id, { shop: s, offer: o, items: mine })
        setShop(s)
        setOffer(o)
        setItems(mine)
        setMyCollection(profile.truco_collection, mine)
      })
      .catch((e) => !cacheFor(profile.id)?.shop && setMsg({ ok: false, text: e.message }))
  useEffect(() => {
    load()
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const owns = (kind, id) => kind !== 'consumables' && items.some((i) => i.kind === kind && i.item_id === id)
  const [stock, setStock] = useState(cached?.stock ?? {}) // consumibles guardados
  const loadStock = () =>
    api
      .myConsumables()
      .then((rows) => {
        const st = Object.fromEntries(rows.map((r) => [r.item_id, r.qty]))
        remember(profile.id, { stock: st })
        setStock(st)
      })
      .catch(() => {})
  const [boughtToday, setBoughtToday] = useState(cached?.boughtToday ?? false) // un consumible por día
  useEffect(() => {
    api
      .consumableBoughtToday?.()
      .then((v) => {
        remember(profile.id, { boughtToday: v })
        setBoughtToday(v)
      })
      .catch(() => {})
  }, [])
  useEffect(() => {
    loadStock()
  }, [])
  const itemOf = (kind, id) => CATEGORIES.find((c) => c.id === kind)?.items.find((it) => it.id === id)
  const isOffer = (kind, id) => offer && offer.kind === kind && offer.item_id === id
  /** Lo que se paga: oferta del día, oferta puesta a mano o el precio normal. */
  const costOf = (s) => (isOffer(s.kind, s.item_id) ? offer.offer_price : (s.sale_price ?? s.price))

  const openBuy = (s) => {
    setBuying(s)
    setBuyError('')
    setBought(false)
    setMsg(null)
  }
  const closeBuy = () => {
    if (busy) return
    setBuying(null)
    setBought(false)
  }
  const buy = async (s) => {
    setBusy(true)
    setBuyError('')
    try {
      const r = await api.buyItem(s.kind, s.item_id)
      setBalance(r.balance)
      addNew(profile.id, s.kind, s.item_id) // aparece como "Nuevo" en tu colección
      if (s.kind === 'consumables') {
        remember(profile.id, { boughtToday: true })
        setBoughtToday(true)
      }
      setBought(true)
      await Promise.all([load(), loadStock()])
    } catch (e) {
      setBuyError(e.message)
    } finally {
      setBusy(false)
    }
  }

  /** El botón de compra: abre el cartel de confirmación. */
  const BuyButton = ({ s }) => {
    const cost = costOf(s)
    const short = balance !== null && balance < cost
    if (owns(s.kind, s.item_id)) return <span className="shop-owned">Ya lo tenés</span>
    if (s.kind === 'consumables' && boughtToday) return <span className="shop-owned">Mañana podés comprar otro</span>
    return (
      <>
        <button className="btn btn-small shop-buy" disabled={busy || short} onClick={() => openBuy(s)}>
          Comprar
        </button>
        {short && <span className="muted small">Te faltan {cost - balance}</span>}
      </>
    )
  }

  const offerRow = offer && shop?.find((s) => s.kind === offer.kind && s.item_id === offer.item_id)
  const offerItem = offer && itemOf(offer.kind, offer.item_id)
  const pct = offer ? Math.round((1 - offer.offer_price / offer.price) * 100) : 0

  return (
    <main className="settings shop">
      <button className="back" onClick={onBack}>
        ‹ Volver
      </button>
      <div className="col-title-row">
        <h2 className="page-title">Tienda</h2>
        <CoinBalance />
      </div>
      <p className="muted small shop-intro">
        Las trucoins se ganan jugando: contra la máquina (más difícil, más monedas) y en las mesas públicas online. Lo que compres queda en
        tu{' '}
        <button className="link-btn" onClick={onCollection}>
          colección
        </button>
        .
      </p>
      {msg && <p className={msg.ok ? 'col-bought' : 'form-error'}>{msg.text}</p>}

      {!shop ? (
        <p className="muted">Cargando la tienda…</p>
      ) : (
        <>
          {/* Oferta del día */}
          {offerRow && offerItem && (
            <section className="shop-offer">
              <div className="shop-offer-head">
                <span className="shop-offer-tag">
                  <Icon name="flame" size={16} strokeWidth={2.2} /> Oferta del día
                </span>
                <span className="muted small">Termina en {left}</span>
              </div>
              <div className="shop-offer-body">
                <span className={`shop-offer-preview shop-${offer.kind}`}>
                  <Preview category={offer.kind} id={offer.item_id} />
                  <span className="shop-discount">-{pct}%</span>
                </span>
                <span className="shop-offer-info">
                  <span className="muted small">{CATEGORIES.find((c) => c.id === offer.kind)?.name}</span>
                  <b>{offerItem.name}</b>
                  {offerItem.hint && <span className="muted small">{offerItem.hint}</span>}
                  <Price price={offer.price} offer={offer.offer_price} />
                  <BuyButton s={offerRow} />
                </span>
              </div>
            </section>
          )}

          {/* Secciones */}
          {CATEGORIES.map((cat) => {
            const list = shop.filter((s) => s.kind === cat.id && itemOf(s.kind, s.item_id))
            return (
              <section key={cat.id} className="settings-block shop-section">
                <div className="col-head">
                  <h3>
                    <Icon name={cat.icon} size={20} strokeWidth={1.9} /> {cat.name}
                  </h3>
                  {list.length > 0 && <span className="muted small">{list.length} a la venta</span>}
                </div>
                {cat.id === 'consumables' && list.length > 0 && (
                  <p className="muted small">{boughtToday ? 'Ya compraste el consumible de hoy: mañana podés comprar otro.' : 'Podés comprar uno por día.'}</p>
                )}
                {list.length === 0 ? (
                  <p className="col-soon">
                    <Icon name="flame" size={18} strokeWidth={2} /> Todavía no hay {cat.name.toLowerCase()} a la venta. ¡Muy pronto!
                  </p>
                ) : (
                  <div className={`col-grid col-${cat.id}`}>
                    {list.map((s) => {
                      const it = itemOf(s.kind, s.item_id)
                      const sale = costOf(s) < s.price
                      return (
                        <div key={s.item_id} className={`col-item is-shop ${owns(s.kind, s.item_id) ? 'is-owned' : ''}`}>
                          {sale && !owns(s.kind, s.item_id) && <span className="shop-sale-tag">Oferta</span>}
                          <Preview category={cat.id} id={s.item_id} />
                          {cat.id === 'voices' && (
                            <button className="link-btn shop-listen" onClick={() => speak(s.item_id, { type: 'call', call: 'truco' })}>
                              Escuchar
                            </button>
                          )}
                          <b>{it.name}</b>
                          {it.hint && <span className="muted small">{it.hint}</span>}
                          {!owns(s.kind, s.item_id) && <Price price={s.price} offer={costOf(s)} />}
                          <BuyButton s={s} />
                          {s.kind === 'consumables' && stock[s.item_id] > 0 && (
                            <span className="muted small">Tenés {stock[s.item_id]}</span>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </>
      )}
      {buying && (
        <BuyDialog
          s={buying}
          item={itemOf(buying.kind, buying.item_id)}
          category={CATEGORIES.find((c) => c.id === buying.kind)}
          cost={costOf(buying)}
          balance={bought ? null : balance}
          busy={busy}
          error={buyError}
          done={bought}
          onConfirm={() => buy(buying)}
          onClose={closeBuy}
          onCollection={() => (setBuying(null), onCollection())}
        />
      )}
    </main>
  )
}
