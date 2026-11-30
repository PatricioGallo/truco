// Mails de la cuenta (códigos de confirmación y de recuperación), enviados con Resend.
// Secretos: RESEND_API_KEY (obligatorio), MAIL_FROM y MAIL_REPLY_TO (opcionales).

const FROM = Deno.env.get('MAIL_FROM') || 'Trucazo <codigos@eltrucazo.com>'
// Si alguien responde el mail, le llega a una casilla real (no a un no-responder)
const REPLY_TO = Deno.env.get('MAIL_REPLY_TO') || 'contacto@eltrucazo.com'

const SUBJECT: Record<string, string> = {
  signup: 'Tu código para crear la cuenta',
  change: 'Tu código para confirmar el mail',
  recover: 'Tu código para cambiar la contraseña',
}
const INTRO: Record<string, string> = {
  signup: 'Usá este código para terminar de crear tu cuenta en el Trucazo:',
  change: 'Usá este código para confirmar tu mail en el Trucazo:',
  recover: 'Pediste cambiar la contraseña de tu cuenta del Trucazo. Usá este código:',
}

function html(purpose: string, code: string) {
  return `<!doctype html><html lang="es"><body style="margin:0;padding:0;background:#2a1b14;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#2a1b14;padding:32px 12px;font-family:Arial,Helvetica,sans-serif;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:440px;background:#1f5a45;border:3px solid #c9a24b;border-radius:20px;">
<tr><td style="padding:28px 24px;text-align:center;color:#f7ecd9;">
<div style="font-family:Georgia,'Times New Roman',serif;font-size:34px;font-weight:bold;color:#fff6e5;letter-spacing:1px;">Trucazo</div>
<p style="margin:18px 0 14px;font-size:16px;line-height:1.5;color:#f7ecd9;">${INTRO[purpose]}</p>
<div style="display:inline-block;padding:14px 22px;border-radius:14px;background:#fff6e5;color:#2a1b14;font-family:'Courier New',monospace;font-size:34px;font-weight:bold;letter-spacing:8px;">${code}</div>
<p style="margin:16px 0 0;font-size:13px;color:#e3c478;">Vence en 15 minutos.</p>
<p style="margin:18px 0 0;font-size:13px;line-height:1.5;color:#c9b89c;">Si no fuiste vos, ignorá este mail: nadie puede entrar a tu cuenta sin este código.</p>
</td></tr></table>
<p style="margin:16px 0 0;font-size:12px;color:#c9b89c;">eltrucazo.com</p>
</td></tr></table></body></html>`
}

export async function sendCode(to: string, purpose: string, code: string) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) throw new Error('MAIL_NOT_CONFIGURED')
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: [to],
      reply_to: REPLY_TO,
      subject: `${SUBJECT[purpose]}: ${code}`,
      html: html(purpose, code),
      text: `${INTRO[purpose]}\n\n${code}\n\nVence en 15 minutos. Si no fuiste vos, ignorá este mail.`,
    }),
  })
  if (!res.ok) {
    console.error('resend', res.status, await res.text())
    throw new Error('MAIL_FAILED')
  }
}
