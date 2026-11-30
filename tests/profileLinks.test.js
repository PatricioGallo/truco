import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NETWORKS, cleanLink, profileLinks } from '../src/profileLinks.js'

const net = (id) => NETWORKS.find((n) => n.id === id)

test('redes: acepta @usuario o el link del perfil y guarda solo el usuario', () => {
  assert.deepEqual(cleanLink(net('instagram'), '@pato.gallo'), { value: 'pato.gallo' })
  assert.deepEqual(cleanLink(net('instagram'), 'https://www.instagram.com/pato.gallo/'), { value: 'pato.gallo' })
  assert.deepEqual(cleanLink(net('twitter'), 'twitter.com/pato_95'), { value: 'pato_95' })
  assert.deepEqual(cleanLink(net('twitter'), 'https://x.com/pato_95?s=20'), { value: 'pato_95' })
  assert.deepEqual(cleanLink(net('facebook'), 'https://m.facebook.com/pato.gallo'), { value: 'pato.gallo' })
  assert.deepEqual(cleanLink(net('instagram'), '   '), { value: '' })
})

test('redes: rechaza usuarios inválidos', () => {
  assert.ok(cleanLink(net('instagram'), 'pato gallo').error)
  assert.ok(cleanLink(net('twitter'), 'un_usuario_demasiado_largo').error)
  assert.ok(cleanLink(net('instagram'), '<script>').error)
})

test('link: agrega https y no acepta otros esquemas', () => {
  assert.deepEqual(cleanLink(net('web'), 'eltrucazo.com'), { value: 'https://eltrucazo.com/' })
  assert.ok(cleanLink(net('web'), 'javascript:alert(1)').error)
  assert.ok(cleanLink(net('web'), 'ftp://algo.com').error)
})

test('perfil: arma los links para mostrar', () => {
  const links = profileLinks({ truco_links: { instagram: 'pato', web: 'https://eltrucazo.com/' } })
  assert.deepEqual(
    links.map((l) => [l.id, l.href, l.text]),
    [
      ['instagram', 'https://instagram.com/pato', '@pato'],
      ['web', 'https://eltrucazo.com/', 'eltrucazo.com'],
    ]
  )
})
