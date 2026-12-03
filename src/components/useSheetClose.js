// Cierre suave de las hojas de abajo: primero baja y se desvanece, después se desmonta.
import { useCallback, useEffect, useRef, useState } from 'react'

export const SHEET_OUT_MS = 220

/** → [closing, close]: `close` anima la salida y recién después llama a onClose (también con Escape). */
export function useSheetClose(onClose) {
  const [closing, setClosing] = useState(false)
  const latest = useRef(onClose)
  latest.current = onClose
  const timer = useRef(null)
  const close = useCallback(() => {
    if (timer.current) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    setClosing(true)
    timer.current = setTimeout(() => latest.current(), reduce ? 0 : SHEET_OUT_MS)
  }, [])
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      clearTimeout(timer.current)
    }
  }, [close])
  return [closing, close]
}
