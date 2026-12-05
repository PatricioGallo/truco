import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { MESAS_TIENDA } from '../src/mesas.js'

const sql = readFileSync(new URL('../supabase/schema.sql', import.meta.url), 'utf8')
const mock = readFileSync(new URL('../src/api/mock.js', import.meta.url), 'utf8')
const decor = readFileSync(new URL('../src/components/MesaDecor.jsx', import.meta.url), 'utf8')
// collection.js usa import.meta.env (Vite): las barajas se leen del código
const col = readFileSync(new URL('../src/collection.js', import.meta.url), 'utf8')
const decksSrc = col.slice(col.indexOf('export const DECKS'), col.indexOf('export const DIALOGS'))
const DECKS = [...decksSrc.matchAll(/id: '([^']+)'[\s\S]*?(?=\{\s*id: '|\]\s*$|$)/g)].map(([block, id]) => ({
  id,
  path: block.match(/path: '([^']+)'/)?.[1],
  back: block.match(/back: '([^']+)'/)?.[1],
  default: /default: true/.test(block),
  gift: /gift:/.test(block),
  unlock: /unlock:/.test(block),
}))
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8')

test('cada mesa de la tienda tiene precio, paño y adornos', () => {
  for (const id of MESAS_TIENDA) {
    assert.match(sql, new RegExp(`\\('mesas', '${id}', \\d+\\)`), `precio de ${id} en la base`)
    assert.match(mock, new RegExp(`item_id: '${id}'`), `precio de ${id} en el modo de prueba`)
    assert.ok(css.includes(`.felt.mesa-${id} `), `paño de ${id}`)
    assert.ok(decor.includes(`case '${id}':`), `adornos de ${id}`)
  }
})

test('cada baraja tiene su dorso y, si se compra, su precio', () => {
  assert.ok(DECKS.length >= 12)
  for (const d of DECKS) {
    if (d.back) assert.ok(existsSync(new URL(`../public/${d.path}/${d.back}`, import.meta.url)), `dorso de ${d.id}`)
    if (d.default || d.gift || d.unlock) continue
    assert.match(sql, new RegExp(`\\('decks', '${d.id}', \\d+\\)`), `precio de ${d.id} en la base`)
    assert.match(mock, new RegExp(`kind: 'decks', item_id: '${d.id}'`), `precio de ${d.id} en el modo de prueba`)
  }
})

test('cada diálogo tiene su estilo y, si se compra, su precio', () => {
  const dlgSrc = col.slice(col.indexOf('export const DIALOGS'))
  const ids = [...dlgSrc.slice(0, dlgSrc.indexOf('\n]')).matchAll(/id: '([^']+)'/g)].map((m) => m[1])
  assert.ok(ids.length >= 7)
  for (const id of ids) {
    assert.ok(css.includes(`.bubble.dlg-${id}`), `globito de ${id}`)
    assert.ok(css.includes(`.chat-bubble.dlg-${id}`), `chat de ${id}`)
    if (id === 'navidad') continue
    assert.match(sql, new RegExp(`\\('dialogs', '${id}', \\d+\\)`), `precio de ${id} en la base`)
    assert.match(mock, new RegExp(`kind: 'dialogs', item_id: '${id}'`), `precio de ${id} en el modo de prueba`)
  }
})
