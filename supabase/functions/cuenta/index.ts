// Cuenta (Supabase Edge Function): mail confirmado con código y recuperar la contraseña.
//
// - signup_code / signup: crear cuenta con usuario, contraseña y mail confirmado.
// - email_code / email_verify: cargar o cambiar el mail de una cuenta (con sesión).
// - recover_code / recover: elegir una contraseña nueva con un código que llega al mail confirmado.
// - password_change: cambiar la contraseña desde la configuración (avisa por mail).
// - admin_delete_user: un administrador borra la cuenta de un jugador.
//
// Los códigos se guardan cifrados en truco_email_codes, vencen a los 15 minutos
// y aceptan 5 intentos. Los mails salen por Resend (ver mail.ts).

import { createClient } from 'npm:@supabase/supabase-js@2'
import { sendCode, sendPasswordNotice } from './mail.ts'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-region',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
})

// Igual que en la app y el Sudoku: la cuenta usa un mail interno armado con el usuario
const EMAIL_DOMAIN = 'jugadores.sudoku-pato.app'
const USERNAME_RE = /^[a-z0-9_.]{3,20}$/
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/
const CODE_MINUTES = 15
const MAX_ATTEMPTS = 5

class UserError extends Error {}

const cleanEmail = (e: unknown) => String(e ?? '').trim().toLowerCase()
const cleanUser = (u: unknown) => String(u ?? '').trim().toLowerCase()

function checkEmail(email: string) {
  if (!EMAIL_RE.test(email) || email.length > 120) throw new UserError('Ese mail no parece válido.')
  if (email.endsWith('@' + EMAIL_DOMAIN)) throw new UserError('Ese mail no parece válido.')
}

/** El token ya lo validó Supabase (verify_jwt): solo leemos el usuario, si hay sesión. */
function userIdFrom(req: Request): string | null {
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    return payload.role === 'authenticated' && payload.sub ? payload.sub : null
  } catch {
    return null
  }
}

async function hash(purpose: string, email: string, code: string) {
  const data = new TextEncoder().encode(`${purpose}:${email}:${code}`)
  const buf = await crypto.subtle.digest('SHA-256', data)
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1_000_000).padStart(6, '0')

async function emailOwner(email: string): Promise<string | null> {
  const { data, error } = await admin.rpc('truco_email_owner', { p_email: email })
  if (error) throw error
  return data ?? null
}

/** Crea y manda un código. Límite: uno por minuto y cinco por hora para cada mail. */
async function issueCode(email: string, purpose: string, userId: string | null = null, name = '') {
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const { data: recent, error } = await admin
    .from('truco_email_codes')
    .select('created_at')
    .eq('email', email)
    .eq('purpose', purpose)
    .gte('created_at', hourAgo)
    .order('created_at', { ascending: false })
  if (error) throw error
  if ((recent?.length ?? 0) >= 5) throw new UserError('Pediste muchos códigos. Probá de nuevo en un rato.')
  if (recent?.[0] && Date.now() - new Date(recent[0].created_at).getTime() < 60_000)
    throw new UserError('Ya te mandamos un código. Esperá un minuto para pedir otro.')

  const code = newCode()
  const { error: insErr } = await admin.from('truco_email_codes').insert({
    email,
    purpose,
    user_id: userId,
    code_hash: await hash(purpose, email, code),
    expires_at: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString(),
  })
  if (insErr) throw insErr
  try {
    await sendCode(email, purpose, code, name)
  } catch (e: any) {
    if (e?.message === 'MAIL_NOT_CONFIGURED') throw new UserError('Todavía no podemos mandar mails. Probá más tarde.')
    throw new UserError('No pudimos mandar el mail. Revisá que esté bien escrito y probá de nuevo.')
  }
}

/** Comprueba el último código pedido para ese mail. Si está bien, lo marca como usado. */
async function useCode(email: string, purpose: string, code: string, userId: string | null = null) {
  let q = admin
    .from('truco_email_codes')
    .select('id, code_hash, attempts, expires_at, used_at')
    .eq('email', email)
    .eq('purpose', purpose)
    .order('created_at', { ascending: false })
    .limit(1)
  if (userId) q = q.eq('user_id', userId)
  const { data, error } = await q.maybeSingle()
  if (error) throw error
  if (!data || data.used_at || new Date(data.expires_at).getTime() < Date.now())
    throw new UserError('El código venció. Pedí uno nuevo.')
  if (data.attempts >= MAX_ATTEMPTS) throw new UserError('Demasiados intentos. Pedí un código nuevo.')
  const ok = (await hash(purpose, email, String(code ?? '').replace(/\D/g, ''))) === data.code_hash
  await admin
    .from('truco_email_codes')
    .update(ok ? { used_at: new Date().toISOString() } : { attempts: data.attempts + 1 })
    .eq('id', data.id)
  if (!ok) {
    const left = MAX_ATTEMPTS - data.attempts - 1
    throw new UserError(left > 0 ? `Código incorrecto. Te quedan ${left} intentos.` : 'Código incorrecto. Pedí uno nuevo.')
  }
}

/** Cuenta con contraseña a partir del usuario o del mail confirmado. null si no existe. */
async function findPasswordAccount(ident: string) {
  let userId: string | null = null
  let email: string | null = null
  if (ident.includes('@')) {
    const { data } = await admin.from('account_emails').select('user_id, email, verified').eq('email', ident).maybeSingle()
    if (data?.verified) (userId = data.user_id), (email = data.email)
  } else {
    const { data: p } = await admin.from('profiles').select('id').eq('username', ident).maybeSingle()
    if (p) {
      const { data } = await admin.from('account_emails').select('email, verified').eq('user_id', p.id).maybeSingle()
      if (data?.verified) (userId = p.id), (email = data.email)
    }
  }
  if (!userId || !email) return null
  const { data: u } = await admin.auth.admin.getUserById(userId)
  const authEmail = u?.user?.email ?? ''
  if (!authEmail.endsWith('@' + EMAIL_DOMAIN)) return null // cuenta de Google: no tiene contraseña
  return { userId, email, username: authEmail.split('@')[0] }
}

/** Nombre para el saludo del mail. */
async function nameOf(userId: string) {
  const { data } = await admin.from('profiles').select('first_name, username').eq('id', userId).maybeSingle()
  return data?.first_name || data?.username || ''
}

/** Manda el aviso de "se cambió la contraseña" al mail confirmado, si tiene. */
async function noticePasswordChanged(userId: string) {
  try {
    const { data } = await admin.from('account_emails').select('email, verified').eq('user_id', userId).maybeSingle()
    if (data?.verified) await sendPasswordNotice(data.email, await nameOf(userId))
  } catch (e) {
    console.error('aviso', e)
  }
}

async function usernameTaken(username: string) {
  const { data } = await admin.from('profiles').select('id').eq('username', username).maybeSingle()
  return Boolean(data)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const body = await req.json()
    const me = userIdFrom(req)

    switch (body.op) {
      // ---------- Crear cuenta ----------
      case 'signup_code': {
        const email = cleanEmail(body.email)
        const username = cleanUser(body.username)
        if (!USERNAME_RE.test(username))
          throw new UserError('El usuario tiene que tener entre 3 y 20 caracteres: letras, números, punto o guion bajo.')
        checkEmail(email)
        if (await usernameTaken(username)) throw new UserError('Ese usuario ya existe. Elegí otro.')
        if (await emailOwner(email)) throw new UserError('Ese mail ya está en uso en otra cuenta.')
        const name = String(body.firstName ?? '').trim().slice(0, 40) || username
        await issueCode(email, 'signup', null, name)
        return json({ ok: true })
      }

      case 'signup': {
        const email = cleanEmail(body.email)
        const username = cleanUser(body.username)
        const password = String(body.password ?? '')
        const first = String(body.firstName ?? '').trim()
        const last = String(body.lastName ?? '').trim()
        if (!USERNAME_RE.test(username)) throw new UserError('Ese usuario no es válido.')
        if (password.length < 6) throw new UserError('La contraseña tiene que tener al menos 6 caracteres.')
        if (first.length > 40 || last.length > 40) throw new UserError('Nombre y apellido: hasta 40 caracteres cada uno.')
        checkEmail(email)
        await useCode(email, 'signup', body.code)
        if (await usernameTaken(username)) throw new UserError('Ese usuario ya existe. Elegí otro.')
        if (await emailOwner(email)) throw new UserError('Ese mail ya está en uso en otra cuenta.')
        const { data, error } = await admin.auth.admin.createUser({
          email: `${username}@${EMAIL_DOMAIN}`,
          password,
          email_confirm: true,
          user_metadata: { username, first_name: first, last_name: last, contact_email: email },
        })
        if (error) {
          if (/already|exists|registered/i.test(error.message)) throw new UserError('Ese usuario ya existe. Elegí otro.')
          throw error
        }
        // El alta ya guardó el mail (sin confirmar): lo marcamos confirmado
        await admin
          .from('account_emails')
          .upsert({ user_id: data.user.id, email, verified: true, updated_at: new Date().toISOString() })
        return json({ ok: true })
      }

      // ---------- Cargar o cambiar el mail (con sesión) ----------
      case 'email_code': {
        if (!me) return json({ error: 'Iniciá sesión.' }, 401)
        const email = cleanEmail(body.email)
        checkEmail(email)
        const owner = await emailOwner(email)
        if (owner && owner !== me) throw new UserError('Ese mail ya está en uso en otra cuenta.')
        await issueCode(email, 'change', me, await nameOf(me))
        return json({ ok: true })
      }

      case 'email_verify': {
        if (!me) return json({ error: 'Iniciá sesión.' }, 401)
        const email = cleanEmail(body.email)
        checkEmail(email)
        await useCode(email, 'change', body.code, me)
        const owner = await emailOwner(email)
        if (owner && owner !== me) throw new UserError('Ese mail ya está en uso en otra cuenta.')
        const { error } = await admin
          .from('account_emails')
          .upsert({ user_id: me, email, verified: true, updated_at: new Date().toISOString() })
        if (error?.code === '23505') throw new UserError('Ese mail ya está en uso en otra cuenta.')
        if (error) throw error
        return json({ ok: true, email })
      }

      // ---------- Recuperar la contraseña ----------
      case 'recover_code': {
        const ident = cleanEmail(body.ident)
        if (!ident) throw new UserError('Escribí tu usuario o tu mail.')
        const acc = await findPasswordAccount(ident)
        // Misma respuesta exista o no la cuenta: así no se puede averiguar quién juega
        if (acc) await issueCode(acc.email, 'recover', acc.userId, await nameOf(acc.userId))
        return json({ ok: true })
      }

      case 'recover': {
        const ident = cleanEmail(body.ident)
        const password = String(body.password ?? '')
        if (password.length < 6) throw new UserError('La contraseña tiene que tener al menos 6 caracteres.')
        const acc = await findPasswordAccount(ident)
        if (!acc) throw new UserError('El código venció. Pedí uno nuevo.')
        await useCode(acc.email, 'recover', body.code, acc.userId)
        const { error } = await admin.auth.admin.updateUserById(acc.userId, { password })
        if (error) throw error
        await noticePasswordChanged(acc.userId)
        return json({ ok: true, username: acc.username })
      }

      // ---------- Cambiar la contraseña desde la configuración (con sesión) ----------
      case 'password_change': {
        if (!me) return json({ error: 'Iniciá sesión.' }, 401)
        const current = String(body.current ?? '')
        const next = String(body.next ?? '')
        if (next.length < 6) throw new UserError('La contraseña nueva tiene que tener al menos 6 caracteres.')
        const { data: u } = await admin.auth.admin.getUserById(me)
        const authEmail = u?.user?.email ?? ''
        if (!authEmail.endsWith('@' + EMAIL_DOMAIN)) throw new UserError('Tu cuenta entra con Google: no tiene contraseña.')
        // Comprueba la contraseña actual con un cliente aparte (no toca la sesión del jugador)
        const checker = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
          auth: { persistSession: false, autoRefreshToken: false },
        })
        const { error: badPass } = await checker.auth.signInWithPassword({ email: authEmail, password: current })
        if (badPass) throw new UserError('La contraseña actual no es correcta.')
        await checker.auth.signOut()
        const { error } = await admin.auth.admin.updateUserById(me, { password: next })
        if (error) throw error
        await noticePasswordChanged(me)
        return json({ ok: true })
      }

      // ---------- Administración: borrar un usuario ----------
      case 'admin_delete_user': {
        if (!me) return json({ error: 'Iniciá sesión.' }, 401)
        const { data: isAdmin } = await admin.from('truco_admins').select('user_id').eq('user_id', me).maybeSingle()
        if (!isAdmin) throw new UserError('Solo los administradores pueden borrar usuarios.')
        const target = String(body.userId ?? '')
        if (!target) throw new UserError('Falta el usuario.')
        if (target === me) throw new UserError('No podés borrar tu propia cuenta desde acá.')
        const { data: targetAdmin } = await admin.from('truco_admins').select('user_id').eq('user_id', target).maybeSingle()
        if (targetAdmin) throw new UserError('Ese usuario es administrador: primero sacale el permiso.')
        // Borra la cuenta: perfil, mail, amistades, partidas y puntos se borran solos con ella
        const { error } = await admin.auth.admin.deleteUser(target)
        if (error) throw error
        console.log('usuario borrado', target, 'por', me)
        return json({ ok: true })
      }

      default:
        throw new UserError('Operación desconocida')
    }
  } catch (e: any) {
    const isUser = e instanceof UserError
    if (!isUser) console.error(e)
    return json({ error: isUser ? e.message : 'Algo salió mal en el servidor. Probá de nuevo.' }, isUser ? 400 : 500)
  }
})
