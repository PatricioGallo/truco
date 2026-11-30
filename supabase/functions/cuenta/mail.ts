// Mails de la cuenta (códigos de confirmación y de recuperación), enviados con Resend.
// Secretos: RESEND_API_KEY (obligatorio), MAIL_FROM y MAIL_REPLY_TO (opcionales).
//
// Diseño pensado para no caer en spam (sobre todo en Outlook/Hotmail): fondo claro,
// saludo con el nombre, texto que explica de qué se trata y pie con la web y el contacto.

const FROM = Deno.env.get('MAIL_FROM') || 'Trucazo <codigos@eltrucazo.com>'
// Si alguien responde el mail, le llega a una casilla real (no a un no-responder)
const REPLY_TO = Deno.env.get('MAIL_REPLY_TO') || 'contacto@eltrucazo.com'
const SITE = 'https://eltrucazo.com'

const COPY: Record<string, { subject: string; title: string; intro: string; after: string }> = {
  signup: {
    subject: 'Tu código para crear la cuenta en el Trucazo',
    title: 'Confirmá tu mail',
    intro: 'Gracias por sumarte al Trucazo. Para terminar de crear tu cuenta, escribí este código en la app:',
    after: 'Con el mail confirmado vas a poder recuperar tu cuenta si alguna vez te olvidás la contraseña.',
  },
  change: {
    subject: 'Tu código para confirmar el mail en el Trucazo',
    title: 'Confirmá tu mail',
    intro: 'Pediste usar esta dirección en tu cuenta del Trucazo. Para confirmarla, escribí este código en la app:',
    after: 'Con el mail confirmado vas a poder recuperar tu cuenta si alguna vez te olvidás la contraseña.',
  },
  recover: {
    subject: 'Tu código para cambiar la contraseña del Trucazo',
    title: 'Cambiá tu contraseña',
    intro: 'Pediste cambiar la contraseña de tu cuenta del Trucazo. Escribí este código en la app y elegí una nueva:',
    after: 'Tu contraseña actual sigue funcionando hasta que elijas la nueva.',
  },
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function html(purpose: string, code: string, name: string) {
  const t = COPY[purpose]
  const hello = name ? `Hola, ${esc(name)}:` : 'Hola:'
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${t.subject}</title></head>
<body style="margin:0;padding:0;background:#f4efe6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efe6;padding:28px 12px;font-family:Arial,Helvetica,sans-serif;color:#2a1b14;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e2d6c2;border-radius:14px;">
<tr><td style="padding:18px 28px;border-bottom:3px solid #c9a24b;background:#1f5a45;border-radius:14px 14px 0 0;">
<span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:bold;color:#fff6e5;">Trucazo</span>
</td></tr>
<tr><td style="padding:26px 28px 8px;font-size:15px;line-height:1.6;">
<p style="margin:0 0 6px;font-size:20px;font-weight:bold;">${t.title}</p>
<p style="margin:0 0 12px;">${hello}</p>
<p style="margin:0 0 18px;">${t.intro}</p>
<p style="margin:0 0 18px;text-align:center;"><span style="display:inline-block;padding:12px 20px;border:2px solid #c9a24b;border-radius:10px;background:#fbf7ef;font-family:'Courier New',monospace;font-size:30px;font-weight:bold;letter-spacing:6px;color:#2a1b14;">${code}</span></p>
<p style="margin:0 0 12px;">El código vence en 15 minutos. ${t.after}</p>
<p style="margin:0 0 20px;color:#6b5a48;">Si no fuiste vos, ignorá este mail: nadie puede usar tu cuenta sin este código.</p>
</td></tr>
<tr><td style="padding:16px 28px 22px;border-top:1px solid #eee4d3;font-size:12px;line-height:1.6;color:#7a6a58;">
Te llegó este mail porque alguien escribió esta dirección en <a href="${SITE}" style="color:#1f5a45;">eltrucazo.com</a>, el juego de truco argentino online.
¿Dudas? Respondé este mail o escribinos a <a href="mailto:${REPLY_TO}" style="color:#1f5a45;">${REPLY_TO}</a>.
</td></tr>
</table>
</td></tr></table></body></html>`
}

function text(purpose: string, code: string, name: string) {
  const t = COPY[purpose]
  return [
    `${t.title}`,
    '',
    name ? `Hola, ${name}:` : 'Hola:',
    '',
    t.intro,
    '',
    `    ${code}`,
    '',
    `El código vence en 15 minutos. ${t.after}`,
    'Si no fuiste vos, ignorá este mail: nadie puede usar tu cuenta sin este código.',
    '',
    '--',
    `Te llegó este mail porque alguien escribió esta dirección en eltrucazo.com, el juego de truco argentino online.`,
    `¿Dudas? Respondé este mail o escribinos a ${REPLY_TO}.`,
  ].join('\n')
}

/** Aviso de que la contraseña cambió (sin código). */
function noticeHtml(name: string, when: string) {
  const hello = name ? `Hola, ${esc(name)}:` : 'Hola:'
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Se cambió la contraseña de tu cuenta</title></head>
<body style="margin:0;padding:0;background:#f4efe6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efe6;padding:28px 12px;font-family:Arial,Helvetica,sans-serif;color:#2a1b14;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e2d6c2;border-radius:14px;">
<tr><td style="padding:18px 28px;border-bottom:3px solid #c9a24b;background:#1f5a45;border-radius:14px 14px 0 0;">
<span style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:bold;color:#fff6e5;">Trucazo</span>
</td></tr>
<tr><td style="padding:26px 28px 8px;font-size:15px;line-height:1.6;">
<p style="margin:0 0 6px;font-size:20px;font-weight:bold;">Cambiaste tu contraseña</p>
<p style="margin:0 0 12px;">${hello}</p>
<p style="margin:0 0 12px;">Te avisamos que la contraseña de tu cuenta del Trucazo se cambió el ${when} (hora de Argentina).</p>
<p style="margin:0 0 12px;">Si fuiste vos, no tenés que hacer nada.</p>
<p style="margin:0 0 20px;">Si <b>no</b> fuiste vos, entrá a <a href="${SITE}" style="color:#1f5a45;">eltrucazo.com</a>, tocá <b>¿Olvidaste tu contraseña?</b> y elegí una nueva con el código que te llega a este mail. Si tenés problemas, respondé este mail.</p>
</td></tr>
<tr><td style="padding:16px 28px 22px;border-top:1px solid #eee4d3;font-size:12px;line-height:1.6;color:#7a6a58;">
Te llegó este mail porque es el mail confirmado de tu cuenta en <a href="${SITE}" style="color:#1f5a45;">eltrucazo.com</a>, el juego de truco argentino online.
</td></tr>
</table>
</td></tr></table></body></html>`
}

/** Manda el aviso de "se cambió la contraseña". Si falla no corta nada: la contraseña ya cambió. */
export async function sendPasswordNotice(to: string, name = '') {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return
  const when = new Date().toLocaleString('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    dateStyle: 'long',
    timeStyle: 'short',
  })
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      reply_to: REPLY_TO,
      subject: 'Se cambió la contraseña de tu cuenta del Trucazo',
      html: noticeHtml(name, when),
      text: [
        'Cambiaste tu contraseña',
        '',
        name ? `Hola, ${name}:` : 'Hola:',
        '',
        `Te avisamos que la contraseña de tu cuenta del Trucazo se cambió el ${when} (hora de Argentina).`,
        'Si fuiste vos, no tenés que hacer nada.',
        'Si no fuiste vos, entrá a eltrucazo.com, tocá "¿Olvidaste tu contraseña?" y elegí una nueva con el código que te llega a este mail.',
        '',
        '--',
        'Te llegó este mail porque es el mail confirmado de tu cuenta en eltrucazo.com.',
      ].join('\n'),
    }),
  })
  if (!res.ok) console.error('resend aviso', res.status, await res.text())
}

export async function sendCode(to: string, purpose: string, code: string, name = '') {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) throw new Error('MAIL_NOT_CONFIGURED')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      reply_to: REPLY_TO,
      subject: COPY[purpose].subject,
      html: html(purpose, code, name),
      text: text(purpose, code, name),
    }),
  })
  if (!res.ok) {
    console.error('resend', res.status, await res.text())
    throw new Error('MAIL_FAILED')
  }
}
