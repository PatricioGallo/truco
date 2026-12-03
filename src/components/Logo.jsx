// El logo "Trucazo". En la temporada de Navidad, la T lleva un gorro navideño.
import { christmasOn } from '../collection.js'

/** Gorro de Papá Noel (va apoyado sobre la T). */
function SantaHat() {
  return (
    <svg className="santa-hat" viewBox="0 0 130 112" aria-hidden="true">
      <defs>
        <linearGradient id="hat-red" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ef2b45" />
          <stop offset="0.6" stopColor="#c8102e" />
          <stop offset="1" stopColor="#8e0b20" />
        </linearGradient>
        <radialGradient id="hat-fur" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4dfd4" />
        </radialGradient>
      </defs>
      {/* cuerpo: sube y la punta cae hacia la derecha */}
      <path d="M16 82 C 22 46, 46 16, 78 12 C 100 9, 116 22, 118 46 C 119 56, 116 64, 112 70 C 108 54, 100 40, 88 36 C 92 52, 98 68, 104 82 Z" fill="url(#hat-red)" />
      <path d="M78 12 C 100 9, 116 22, 118 46 C 119 56, 116 64, 112 70 C 108 54, 100 40, 88 36 Z" fill="#9e0d24" opacity="0.55" />
      <path d="M30 70 C 36 48, 52 28, 72 22" stroke="#ff6b7d" strokeWidth="4" strokeLinecap="round" fill="none" opacity="0.5" />
      {/* pompón */}
      <circle cx="112" cy="74" r="12" fill="url(#hat-fur)" />
      <circle cx="108" cy="70" r="4" fill="#fff" />
      {/* borde de piel */}
      <g fill="url(#hat-fur)">
        <rect x="6" y="78" width="104" height="24" rx="12" />
        <circle cx="16" cy="90" r="12" />
        <circle cx="36" cy="88" r="12" />
        <circle cx="58" cy="89" r="12" />
        <circle cx="80" cy="88" r="12" />
        <circle cx="100" cy="90" r="12" />
      </g>
      <path d="M12 98 C 40 104, 76 104, 106 98" stroke="#cfc8b8" strokeWidth="3" fill="none" strokeLinecap="round" />
    </svg>
  )
}

export default function Logo({ small = false }) {
  const xmas = christmasOn()
  return (
    <h1 className={`title ${small ? 'title-small' : ''} ${xmas ? 'is-xmas' : ''}`} aria-label="Trucazo">
      <span className="title-t" aria-hidden="true">
        {xmas && <SantaHat />}T
      </span>
      <span aria-hidden="true">rucazo</span>
    </h1>
  )
}
