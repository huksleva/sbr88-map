// Открытые окна закрываются по Esc и кнопкой «Назад»: сначала верхнее
import { useEffect, useRef } from 'react'

interface Layer { close: () => void }
const stack: Layer[] = []
let guard = history.state?.layer === true // в истории стоит наша запись, её и съедает «Назад»
let leaving = false // сами убираем эту запись, ждём popstate
let url = ''
let timer = 0

/** Меняет адрес. После «Назад» браузер вернул бы старый, поэтому помним последний */
export function replaceUrl(u: URL | string) {
  url = String(u)
  history.replaceState(history.state, '', u)
}
/** Одна запись в истории на все открытые окна. С задержкой: одно окно часто сменяет другое */
function plan() {
  clearTimeout(timer)
  timer = window.setTimeout(() => {
    if (leaving) return
    if (stack.length && !guard) { guard = true; history.pushState({ layer: true }, '') }
    else if (!stack.length && guard) { guard = false; leaving = true; history.back() }
  }, 50)
}
addEventListener('popstate', () => {
  if (url && url !== location.href) history.replaceState(history.state, '', url)
  if (leaving) { leaving = false; plan(); return }
  if (!guard || history.state?.layer) return
  guard = false
  const ask = document.querySelector<HTMLDialogElement>('dialog.confirm[open]:not(.letter)')
  if (ask) ask.close(''); else stack.at(-1)?.close()
  plan() // окно могло остаться: текст не сохранён или под ним есть другое
})
addEventListener('keydown', e => {
  // Окна <dialog> закрывают себя сами
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || document.querySelector('dialog[open]')) return
  stack.at(-1)?.close()
})

export function useLayer(open: boolean, close: () => void) {
  const last = useRef(close)
  useEffect(() => { last.current = close })
  useEffect(() => {
    if (!open) return
    const l: Layer = { close: () => last.current() }
    stack.push(l); plan()
    return () => { stack.splice(stack.indexOf(l), 1); plan() }
  }, [open])
}
