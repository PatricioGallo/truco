// Reglamento del truco, con los naipes dibujados. Los números coinciden con el motor del juego.
import Card from './Card.jsx'

/** Las cartas de la más alta a la más baja; las del mismo grupo valen lo mismo (empatan: "parda"). */
const RANKING = [
  ['Ancho de espada', ['1e']],
  ['Ancho de basto', ['1b']],
  ['7 de espada', ['7e']],
  ['7 de oro', ['7o']],
  ['Los 3', ['3e', '3b', '3o', '3c']],
  ['Los 2', ['2e', '2b', '2o', '2c']],
  ['Anchos falsos', ['1o', '1c']],
  ['Los 12 (reyes)', ['12e', '12b', '12o', '12c']],
  ['Los 11 (caballos)', ['11e', '11b', '11o', '11c']],
  ['Los 10 (sotas)', ['10e', '10b', '10o', '10c']],
  ['7 falsos', ['7b', '7c']],
  ['Los 6', ['6e', '6b', '6o', '6c']],
  ['Los 5', ['5e', '5b', '5o', '5c']],
  ['Los 4', ['4e', '4b', '4o', '4c']],
]

const ENVIDO_EXAMPLES = [
  [['7e', '6e', '4o'], '7 + 6 + 20 = 33', 'Dos del mismo palo: se suman y se agregan 20.'],
  [['12o', '5o', '3c'], '0 + 5 + 20 = 25', 'Las figuras (10, 11 y 12) valen 0.'],
  [['4c', '6b', '1e'], '6', 'Sin dos del mismo palo: vale la carta más alta.'],
]

function Cards({ ids }) {
  return (
    <span className="rules-cards">
      {ids.map((id) => (
        <Card key={id} id={id} size="sm" />
      ))}
    </span>
  )
}

export default function Rules() {
  return (
    <section className="panel rules">
      <h3>Reglamento</h3>

      <details open>
        <summary>Para qué sirve cada carta</summary>
        <p className="muted small">De la más alta a la más baja. Si se juegan dos del mismo grupo, es parda (empate).</p>
        <ol className="rules-ranking">
          {RANKING.map(([name, ids]) => (
            <li key={name}>
              <span>{name}</span>
              <Cards ids={ids} />
            </li>
          ))}
        </ol>
      </details>

      <details>
        <summary>Cómo se gana una mano</summary>
        <ul>
          <li>Cada uno recibe 3 cartas. Se juegan hasta 3 bazas: en cada una, cada jugador tira una carta y gana la más alta.</li>
          <li>Gana la mano quien gana 2 bazas.</li>
          <li>
            <b>Parda</b> (empate): si la primera es parda, gana quien gane la segunda. Si se gana la primera y otra sale parda, gana el que
            ganó la primera. Si son todas pardas, gana el <b>mano</b>.
          </li>
          <li>
            El <b>mano</b> es el que juega primero. Va rotando en cada mano, y además gana los empates del envido.
          </li>
          <li>
            Una mano sin truco vale <b>1 punto</b>. Si te vas al mazo, el rival se lleva lo que valía la mano.
          </li>
        </ul>
      </details>

      <details>
        <summary>El truco</summary>
        <table className="rules-table">
          <tbody>
            <tr>
              <td>Truco</td>
              <td>2 puntos</td>
            </tr>
            <tr>
              <td>Retruco</td>
              <td>3 puntos</td>
            </tr>
            <tr>
              <td>Vale cuatro</td>
              <td>4 puntos</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>Se puede cantar en cualquier momento de la mano, cuando te toca jugar.</li>
          <li>
            Si no lo quieren, el que cantó se lleva lo que valía antes (por ejemplo, un truco no querido da 1 punto; un retruco no querido,
            2).
          </li>
          <li>Solo puede subir (retruco, vale cuatro) el que aceptó el último canto.</li>
          <li>Se vale mentir: cantar truco con cartas malas para que el rival no quiera.</li>
        </ul>
      </details>

      <details>
        <summary>El envido</summary>
        <p className="muted small">Se canta solo en la primera baza, antes de tirar tu carta. Gana quien tiene más puntos.</p>
        <div className="rules-examples">
          {ENVIDO_EXAMPLES.map(([ids, sum, why]) => (
            <div key={sum} className="rules-example">
              <Cards ids={ids} />
              <span>
                <b>{sum}</b>
                <span className="muted small">{why}</span>
              </span>
            </div>
          ))}
        </div>
        <table className="rules-table">
          <tbody>
            <tr>
              <td>Envido</td>
              <td>2 puntos</td>
            </tr>
            <tr>
              <td>Real envido</td>
              <td>3 puntos</td>
            </tr>
            <tr>
              <td>Envido + envido</td>
              <td>4 puntos</td>
            </tr>
            <tr>
              <td>Envido + real envido</td>
              <td>5 puntos</td>
            </tr>
            <tr>
              <td>Falta envido</td>
              <td>Lo que le falta al que va ganando para ganar la partida (en las malas, gana la partida entera)</td>
            </tr>
            <tr>
              <td>No querido</td>
              <td>1 punto (o lo que valía antes del último canto)</td>
            </tr>
          </tbody>
        </table>
        <ul>
          <li>Si hay empate de puntos, gana el mano.</li>
          <li>Si el envido se canta después del truco, el envido va primero: se resuelve y después se contesta el truco.</li>
          <li>Si no le ganás a los puntos que dijo el rival, podés decir "Son buenas" y no mostrás los tuyos.</li>
          <li>Al final de la mano, el que ganó el envido muestra las cartas con las que lo hizo.</li>
        </ul>
      </details>

      <details>
        <summary>La flor</summary>
        <ul>
          <li>
            Flor es tener las <b>3 cartas del mismo palo</b>. Se juega solo si la partida es "con flor".
          </li>
          <li>Se canta en la primera baza y anula el envido. Si el rival no tiene flor, vale 3 puntos.</li>
          <li>
            Los puntos de la flor son 20 + las tres cartas (las figuras valen 0). Si los dos tienen flor, se puede cantar contraflor (6
            puntos) o contraflor al resto (lo mismo que la falta envido). "Con flor me achico" da 4 puntos al otro.
          </li>
        </ul>
      </details>

      <details>
        <summary>La partida</summary>
        <ul>
          <li>Se juega a 15 o a 30 puntos. Gana el primero que llega.</li>
          <li>En la mitad de abajo se está "en las malas" y en la de arriba "en las buenas" (eso cambia lo que vale la falta envido).</li>
          <li>De a cuatro, se juega en parejas: tu compañero se sienta enfrente y suman juntos.</li>
        </ul>
      </details>
    </section>
  )
}
