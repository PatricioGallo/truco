// Firma "Un juego de Minia": deja claro que el juego es parte de Minia y lleva a la página con los demás juegos.
import { MINIA_URL } from '../config.js'

export default function MiniaSign() {
  return (
    <a className="minia-sign" href={MINIA_URL} target="_blank" rel="noreferrer">
      <span className="minia-name">
        <img src="./minia.svg" alt="" width="18" height="18" />
        Un juego de <b>Minia</b>
      </span>
      <span className="minia-more">Conocé nuestros otros juegos</span>
    </a>
  )
}
