// Invitar amigos: tu link, cómo compartirlo y quiénes se sumaron. También la bienvenida del invitado.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import * as api from '@api'
import { displayName } from '../api/shared.js'
import { useSheetClose } from './useSheetClose.js'
import { INVITE_PRIZE, inviteLink, shareInvite, whatsappLink, claimPendingInvite } from '../invite.js'
import Avatar from './Avatar.jsx'
import Icon from './Icon.jsx'

/** Hoja "Invitá a tus amigos". */
export function InviteSheet({ profile, onClose }) {
  const [closing, close] = useSheetClose(onClose)
  const [list, setList] = useState(null)
  const [copied, setCopied] = useState(false)
  const link = inviteLink(profile)
  useEffect(() => {
    api
      .myInvites()
      .then(setList)
      .catch(() => setList([]))
  }, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      /* sin portapapeles */
    }
  }
  const paid = list?.filter((i) => i.paid_at).length ?? 0
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div className="sheet invite-sheet" role="dialog" aria-modal="true" aria-labelledby="invite-title" onClick={(e) => e.stopPropagation()}>
        <span className="gift-sheet-icon" aria-hidden="true">
          <Icon name="users" size={44} strokeWidth={1.8} />
        </span>
        <h2 id="invite-title">Invitá a tus amigos</h2>
        <p className="muted">
          Mandales tu link. Cuando alguien crea su cuenta con él y juega su primera partida, <b>los dos ganan {INVITE_PRIZE} trucoins</b>.
        </p>

        <div className="invite-link">
          <span>{link.replace('https://', '')}</span>
          <button className="btn btn-ghost btn-small" onClick={copy}>
            <Icon name={copied ? 'check' : 'copy'} size={18} strokeWidth={2} /> {copied ? 'Copiado' : 'Copiar'}
          </button>
        </div>
        <div className="invite-actions">
          <a className="btn btn-whatsapp" href={whatsappLink(profile)} target="_blank" rel="noreferrer">
            <Icon name="whatsapp" size={20} strokeWidth={1.9} /> WhatsApp
          </a>
          {navigator.share && (
            <button className="btn btn-primary" onClick={() => shareInvite(profile)}>
              <Icon name="share" size={20} strokeWidth={1.9} /> Compartir
            </button>
          )}
        </div>

        {list === null ? (
          <p className="muted small">Cargando…</p>
        ) : list.length === 0 ? (
          <p className="muted small">Todavía no se sumó nadie con tu link.</p>
        ) : (
          <div className="invited-list">
            <p className="muted small">
              Se {list.length === 1 ? 'sumó' : 'sumaron'} {list.length} · ganaste {(paid * INVITE_PRIZE).toLocaleString('es-AR')} trucoins
            </p>
            {list.map((i) => (
              <div key={i.user_id} className="invited-row">
                <Avatar profile={{ ...i, id: i.user_id }} size={32} />
                <span className="invited-name">{displayName({ ...i, id: i.user_id })}</span>
                {i.paid_at ? (
                  <span className="tag tag-gold">+{INVITE_PRIZE}</span>
                ) : (
                  <span className="tag" title="Cobran los dos cuando termine su primera partida">
                    Falta jugar
                  </span>
                )}
              </div>
            ))}
          </div>
        )}
        <button className="btn btn-ghost" onClick={close}>
          Listo
        </button>
      </div>
    </div>,
    document.body
  )
}

/** Entraste con el link de alguien: te anota y te cuenta el premio (una sola vez). */
export function InviteWelcome({ profile }) {
  const [inviter, setInviter] = useState(null)
  useEffect(() => {
    claimPendingInvite(profile).then(setInviter)
  }, [profile.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const [closing, close] = useSheetClose(() => setInviter(null))
  if (!inviter) return null
  return createPortal(
    <div className={`sheet-backdrop ${closing ? 'is-closing' : ''}`} onClick={close}>
      <div className="sheet gift-sheet" role="dialog" aria-modal="true" aria-labelledby="welcome-title" onClick={(e) => e.stopPropagation()}>
        <Avatar profile={inviter} size={84} />
        <h2 id="welcome-title">¡Te invitó {inviter.first_name || `@${inviter.username}`}!</h2>
        <p className="muted">
          Terminá tu primera partida (contra la compu o online) y <b>los dos ganan {INVITE_PRIZE} trucoins</b>.
        </p>
        <button className="btn btn-primary" onClick={close} autoFocus>
          ¡A jugar!
        </button>
      </div>
    </div>,
    document.body
  )
}
