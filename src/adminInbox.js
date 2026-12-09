// Bandeja del administrador: reportes de errores y mensajes de contacto sin resolver.
// Se actualiza en tiempo real, cada tanto y al volver a la app. Para el resto, siempre vacía.
import { useCallback, useEffect, useState } from 'react'
import * as api from '@api'

const EMPTY = { reports: [], contacts: [] }

export function useAdminInbox(isAdmin) {
  const [inbox, setInbox] = useState(EMPTY)
  const refresh = useCallback(() => {
    if (!isAdmin) return
    api
      .adminInbox?.()
      .then(setInbox)
      .catch(() => {})
  }, [isAdmin])

  useEffect(() => {
    if (!isAdmin) {
      setInbox(EMPTY)
      return
    }
    refresh()
    const t = setInterval(refresh, 60000)
    const onVisible = () => document.visibilityState === 'visible' && refresh()
    document.addEventListener('visibilitychange', onVisible)
    const unsub = api.subscribeAdminInbox?.(() => refresh()) ?? (() => {})
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', onVisible)
      unsub()
    }
  }, [isAdmin, refresh])

  return { ...inbox, total: inbox.reports.length + inbox.contacts.length, refresh }
}
