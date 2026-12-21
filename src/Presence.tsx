import { useEffect, useRef, useState, type ReactNode } from 'react'

const OUT = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180 // чуть меньше длительности .out в index.css

/** Даёт содержимому плавно исчезнуть: пока идёт анимация, держит на экране последнее, что было */
export function Presence({ children }: { children: ReactNode }) {
  const open = Boolean(children)
  const last = useRef<ReactNode>(null)
  const [gone, setGone] = useState(!open)
  if (open && gone) setGone(false)
  useEffect(() => { if (open) last.current = children })
  useEffect(() => {
    if (open) return
    const t = setTimeout(() => { last.current = null; setGone(true) }, OUT)
    return () => clearTimeout(t)
  }, [open])
  if (!open && gone) return null
  return <div className={'presence' + (open ? '' : ' out')} inert={!open}>{open ? children : last.current}</div>
}
