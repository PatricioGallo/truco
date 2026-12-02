// Escalera de rivales contra la compu: cada uno juega a su manera y habla en la mesa.
// Son tres categorías (Barrio, Club y Torneo). Se le gana a uno y se desbloquea el siguiente.
// El progreso queda guardado en este dispositivo.

/**
 * level: 'facil' | 'normal' | 'dificil' (la fuerza de la compu)
 * style (ver chooseAction en engine/ai.js):
 *   bluff: cuánto miente (1 normal) · envido: puntos de más con que se anima · truco: cuánto se anima de más
 * handicap (solo en el Torneo): ventajas del rival
 *   start: puntos con los que arranca · target: a cuántos puntos es la partida · turnMs: tu tiempo por jugada
 * voice: con qué voz canta · lines: lo que dice en la mesa
 */
export const TIERS = [
  { id: 'barrio', name: 'Barrio', hint: 'Para entrar en calor' },
  { id: 'club', name: 'Club', hint: 'Acá ya se juega en serio' },
  { id: 'torneo', name: 'Torneo', hint: 'Los rivales arrancan con ventaja' },
]

export const RIVALS = [
  // ---------- Barrio ----------
  {
    id: 'pibe',
    tier: 'barrio',
    name: 'El Pibe',
    voice: 'denis',
    level: 'facil',
    style: { bluff: 0.5, envido: -2, truco: -0.05 },
    tagline: 'Recién aprende. Se le notan las cartas en la cara.',
    lines: {
      hello: ['Hola… ¿Arrancamos? Tenme paciencia.', 'Me enseñó mi abuelo, pero poco.'],
      truco: ['Truco… ¿Así se canta, no?', 'Creo que tengo para el truco.'],
      envido: ['¡Tengo un montón de puntos! Bueno, algunos.', 'Envido… a ver qué pasa.'],
      accept: ['Dale, quiero. Que sea lo que Dios quiera.', 'Bueno, bueno, quiero.'],
      reject: ['Mejor no… me da miedo.', 'No, no, paso.'],
      win: ['¡Te gané! ¿Viste? ¡Aprendo rápido!'],
      lose: ['Uh, me ganaste. ¿Me enseñás?'],
    },
  },
  {
    id: 'rosa',
    tier: 'barrio',
    name: 'Doña Rosa',
    voice: 'melani',
    level: 'facil',
    style: { bluff: 1.5, envido: 2, truco: 0 },
    tagline: 'La del almacén. Juega entre cliente y cliente.',
    lines: {
      hello: ['Pasá, pasá. Juguemos una mientras no viene nadie.', 'Una manito rápida, que tengo el pan en el horno.'],
      truco: ['Truco, y apurate que cierro a las ocho.', 'Truco, querido.'],
      envido: ['Envido, que hoy estoy con suerte.', 'Envido. Anotá, anotá.'],
      accept: ['Quiero, total…', 'Dale, quiero.'],
      reject: ['Ay, no, no quiero.', 'Esta no, nene.'],
      win: ['¡Mirá vos! Te gané entre cliente y cliente.'],
      lose: ['Bien, bien. Llevate un caramelo de premio.'],
    },
  },
  {
    id: 'cacho',
    tier: 'barrio',
    name: 'Don Cacho',
    voice: 'martin',
    level: 'normal',
    style: { bluff: 4, envido: 1, truco: 0.1 },
    tagline: 'El chanta del barrio. Canta truco con cualquier cosa.',
    lines: {
      hello: ['¿Vos sos el que juega bien? Mirá cómo tiemblo.', 'Sentate, que hoy estoy con suerte.'],
      truco: ['¡Truco! Y no te hagás el vivo.', '¡Truco, che! Tengo el ancho… o no.', 'Truco, y mirame a los ojos.'],
      envido: ['Envido, y de los buenos.', 'Envido, ¿te la bancás?'],
      accept: ['¡Quiero! ¿Qué te pensás?', 'Quiero, y ojo que te conozco.'],
      reject: ['Nah, no quiero. Hoy te perdono.', 'No quiero… pero la próxima te mato.'],
      win: ['¡Jajá! Te comiste todas, pibe.'],
      lose: ['Bueno, bueno… era para que te agrandes.'],
    },
  },
  {
    id: 'tia',
    tier: 'barrio',
    name: 'La Tía Marta',
    voice: 'julieta',
    level: 'normal',
    style: { bluff: 1.2, envido: 2, truco: -0.03 },
    tagline: 'Fanática del envido. Si tiene dos del mismo palo, canta.',
    lines: {
      hello: ['Vení, sentate, querido. Yo reparto.', 'Hace cuarenta años que juego en el club, eh.'],
      truco: ['Truco, nene. A ver esas cartas.', 'Truco, y no me mires así.'],
      envido: ['¡Envido! El envido es lo más lindo que hay.', 'Envido, corazón. Tengo de sobra.', 'Las de un palo me llaman, ¡envido!'],
      accept: ['Quiero, a mí no me asustás.', 'Uy, quiero, obvio.'],
      reject: ['No, querido, guardate eso.', 'Esta te la dejo pasar.'],
      win: ['¡Ganó la tía! Andá a practicar y volvé.'],
      lose: ['Muy bien, nene. Ya podés jugar en el club.'],
    },
  },

  // ---------- Club ----------
  {
    id: 'abuelo',
    tier: 'club',
    name: 'El Abuelo Tito',
    voice: 'tomas',
    level: 'dificil',
    style: { bluff: 0.5, envido: 0, truco: 0 },
    tagline: 'Juega derecho y no regala nada. Cuando canta, tiene.',
    lines: {
      hello: ['Juguemos tranquilos. Despacito y sin mentir.', 'Como en el almacén de antes, ¿eh?'],
      truco: ['Truco. Y yo no miento, m’hijo.', 'Truco. Ya sabés lo que significa.'],
      envido: ['Envido. Tengo, no te voy a engañar.', 'Envido, sin vueltas.'],
      accept: ['Quiero. Veamos.', 'Quiero, m’hijo.'],
      reject: ['No quiero. No hay que regalar nada.', 'Así no, no quiero.'],
      win: ['La paciencia gana partidas, m’hijo.'],
      lose: ['Bien jugado. Ya sabés más que yo.'],
    },
  },
  {
    id: 'mudo',
    tier: 'club',
    name: 'El Mudo',
    voice: 'denis',
    level: 'dificil',
    style: { bluff: 0.3, envido: -1, truco: 0.02 },
    tagline: 'No habla, no se le mueve un pelo. Imposible de leer.',
    lines: {
      hello: ['…', '(Te saluda con la cabeza.)'],
      truco: ['…Truco.', '(Golpea la mesa.) Truco.'],
      envido: ['Envido.', '…Envido.'],
      accept: ['Quiero.', '(Asiente.)'],
      reject: ['No.', '(Niega con la cabeza.)'],
      win: ['(Junta las cartas y se va sin decir nada.)'],
      lose: ['…Bien.'],
    },
  },
  {
    id: 'gallego',
    tier: 'club',
    name: 'El Gallego',
    voice: 'martin',
    level: 'dificil',
    style: { bluff: 1, envido: 1, truco: 0 },
    tagline: 'El dueño del bar. Cuenta los porotos y no pierde la cuenta.',
    lines: {
      hello: ['¡Hombre! Siéntate, que la casa invita la primera.', 'A ver, a ver, ¿quién reparte?'],
      truco: ['¡Truco, hombre!', 'Truco, y no me vengas con cuentos.'],
      envido: ['Envido, que tengo buena mano hoy.', '¡Envido, coño!'],
      accept: ['¡Quiero, faltaba más!', 'Quiero, hombre.'],
      reject: ['No quiero, que no estoy para regalar.', 'Esta paso.'],
      win: ['¡La casa siempre gana, hombre!'],
      lose: ['¡Me has ganado! La próxima vuelta la pago yo.'],
    },
  },
  {
    id: 'colorada',
    tier: 'club',
    name: 'La Colorada',
    voice: 'melani',
    level: 'dificil',
    style: { bluff: 2.5, envido: 2, truco: 0.08 },
    tagline: 'Agresiva y rápida. Retruca todo lo que le cantás.',
    lines: {
      hello: ['Dale, que no tengo toda la noche.', 'A ver cuánto durás.'],
      truco: ['¡Truco! Vamos, vamos.', 'Truco. ¿Qué, te asustaste?', '¡Truco y no lo pienses!'],
      envido: ['¡Envido! Siguiente.', 'Envido, y apurate.'],
      accept: ['¡Quiero! Obvio.', 'Quiero, ¿qué esperabas?'],
      reject: ['Paso, esta no vale la pena.', 'No quiero. Ya vas a ver la próxima.'],
      win: ['Rápido y sin dolor. ¿Otra?'],
      lose: ['Ok… me ganaste. No te acostumbres.'],
    },
  },

  // ---------- Torneo (con ventaja) ----------
  {
    id: 'profe',
    tier: 'torneo',
    name: 'El Profe',
    voice: 'tomas',
    level: 'dificil',
    style: { bluff: 1, envido: 1, truco: 0.04 },
    handicap: { start: 3 },
    tagline: 'Escribió un libro sobre el truco. Te explica por qué perdiste.',
    lines: {
      hello: ['Bienvenido al torneo. Lección uno: la paciencia.', 'Vamos a ver cuánto aprendiste.'],
      truco: ['Truco. Estadísticamente, me conviene.', 'Truco. Tomá nota.'],
      envido: ['Envido. Hice la cuenta.', 'Envido, como dice el manual.'],
      accept: ['Quiero. Es lo correcto.', 'Quiero, era de libro.'],
      reject: ['No quiero. No da la cuenta.', 'Paso. Hay que saber retirarse.'],
      win: ['Aprobado no, pero vas por buen camino.'],
      lose: ['Diez felicitado. Pasás de año.'],
    },
  },
  {
    id: 'viuda',
    tier: 'torneo',
    name: 'La Viuda',
    voice: 'julieta',
    level: 'dificil',
    style: { bluff: 2, envido: 2, truco: 0.06 },
    handicap: { start: 5, target: 30 },
    tagline: 'Elegante y paciente. Te deja confiarte y te liquida al final.',
    lines: {
      hello: ['Qué gusto. Tomate tu tiempo, la partida es larga.', 'Sentate, querido. No muerdo… todavía.'],
      truco: ['Truco, tesoro.', 'Truco. ¿Te tiembla el pulso?'],
      envido: ['Envido, con todo el cariño.', 'Envido. No te ofendas.'],
      accept: ['Quiero, encantada.', 'Quiero, claro que sí.'],
      reject: ['No, gracias. Esta te la regalo.', 'Paso, por ahora.'],
      win: ['Fue un placer, tesoro. Volvé cuando quieras.'],
      lose: ['Te subestimé. No va a volver a pasar.'],
    },
  },
  {
    id: 'turco',
    tier: 'torneo',
    name: 'El Turco',
    voice: 'martin',
    level: 'dificil',
    style: { bluff: 3, envido: 1, truco: 0.1 },
    handicap: { start: 3, turnMs: 15000 },
    tagline: 'Juega rapidísimo y te apura. Tenés la mitad del tiempo.',
    lines: {
      hello: ['¡Vamos, vamos, que se enfría el café!', 'Rápido, que tengo otra mesa esperando.'],
      truco: ['¡Truco! ¡Dale, dale!', '¡Truco, y no te duermas!'],
      envido: ['¡Envido! ¡Rápido!', 'Envido, ¿qué esperás?'],
      accept: ['¡Quiero, quiero!', '¡Quiero, vamos!'],
      reject: ['¡No quiero! ¡Seguí, seguí!', 'Nah, paso.'],
      win: ['¡Muy lento, amigo, muy lento!'],
      lose: ['¡Uh! Rápido sos, eh. Me ganaste.'],
    },
  },
  {
    id: 'campeon',
    tier: 'torneo',
    name: 'El Campeón',
    voice: 'tomas',
    level: 'dificil',
    style: { bluff: 2.5, envido: 3, truco: 0.08 },
    handicap: { start: 7, target: 30, turnMs: 15000 },
    tagline: 'El mejor del país. Arranca 7 arriba y no te da respiro.',
    lines: {
      hello: ['Así que llegaste hasta acá. Veamos qué traés.', 'Les gané a todos. Vos sos el último.'],
      truco: ['Truco.', 'Truco. Pensalo bien.', 'Truco. Ya sé lo que tenés.'],
      envido: ['Envido.', 'Envido. Contá bien tus puntos.'],
      accept: ['Quiero.', 'Quiero. Era lo que esperaba.'],
      reject: ['No quiero. Esta mano es tuya.', 'No. Elijo mis peleas.'],
      win: ['Estuviste cerca. Volvé cuando quieras.'],
      lose: ['Me ganaste. Sos el nuevo campeón del truco.'],
    },
  },
]

export const LEVEL_TEXT = { facil: 'Fácil', normal: 'Normal', dificil: 'Difícil' }
export const LADDER_TARGET = 15 // las partidas de la escalera son a 15 puntos (salvo que el rival diga otra cosa)

export const rivalById = (id) => RIVALS.find((r) => r.id === id) ?? null
export const tierById = (id) => TIERS.find((t) => t.id === id) ?? null
export const pickLine = (rival, kind) => {
  const list = rival?.lines?.[kind]
  return list?.length ? list[Math.floor(Math.random() * list.length)] : null
}

/** Las ventajas del rival, en texto corto: ["Arranca 5 arriba", "A 30", "15 s por jugada"]. */
export function handicapText(rival) {
  const h = rival?.handicap ?? {}
  const out = []
  if (h.start) out.push(`Arranca ${h.start} arriba`)
  if (h.target && h.target !== LADDER_TARGET) out.push(`A ${h.target}`)
  if (h.turnMs) out.push(`${Math.round(h.turnMs / 1000)} s por jugada`)
  return out
}

// ---------- Progreso ----------
const KEY = 'truco.ladder'
export function ladderProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(KEY))
    return Array.isArray(p?.beaten) ? p : { beaten: [] }
  } catch {
    return { beaten: [] }
  }
}
export function markBeaten(id) {
  const p = ladderProgress()
  if (p.beaten.includes(id)) return p
  const next = { beaten: [...p.beaten, id] }
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* sin storage */
  }
  return next
}
/** Se puede jugar contra un rival si es el primero o si le ganaste al anterior. */
export const isUnlocked = (id, progress = ladderProgress()) => {
  const i = RIVALS.findIndex((r) => r.id === id)
  return i === 0 || (i > 0 && progress.beaten.includes(RIVALS[i - 1].id))
}
/** El próximo rival de la escalera (después de `id`), o null si era el último. */
export const nextRival = (id) => RIVALS[RIVALS.findIndex((r) => r.id === id) + 1] ?? null

/** Opciones de partida contra un rival de la escalera. */
export const rivalMatchOptions = (rival) => ({
  players: 2,
  target: rival.handicap?.target ?? LADDER_TARGET,
  flor: true,
  level: rival.level,
  rival: rival.id,
})

/** "Perfil" del rival para la mesa: inicial en la foto y voz (para el "Él"/"Ella"). */
export const rivalProfile = (rival) => ({
  // Sin "El", "La", "Don" ni "Doña": así la foto muestra la inicial del nombre (P de Pibe, T de Tía Marta…)
  first_name: rival.name.replace(/^(El|La|Don|Doña)\s+/, ''),
  truco_voice: rival.voice,
})
