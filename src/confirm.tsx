import { useEffect, useRef, useState } from 'react'

interface Ask { title: string; text?: string; yes: string; danger?: boolean }
let show: ((q: Ask, done: (ok: boolean) => void) => void) | null = null

/** Спросить перед действием, которое жалко сделать случайно */
export const confirmBox = (q: Ask) => new Promise<boolean>(done => (show ? show(q, done) : done(false)))

/** Само окно, стоит в App один раз. <dialog> сам держит фокус внутри, закрывается по Esc и лежит поверх всего */
export function ConfirmHost() {
  const box = useRef<HTMLDialogElement>(null)
  const done = useRef<((ok: boolean) => void) | null>(null)
  const [q, setQ] = useState<Ask | null>(null)
  useEffect(() => {
    show = (next, cb) => {
      done.current?.(false)
      done.current = cb
      setQ(next)
      const d = box.current!
      d.returnValue = ''
      if (!d.open) d.showModal()
    }
    return () => { show = null }
  }, [])
  return (
    <dialog ref={box} className="confirm" aria-labelledby="confirm-title"
      onClick={e => e.target === e.currentTarget && e.currentTarget.close('')}
      onClose={e => { const cb = done.current; done.current = null; cb?.(e.currentTarget.returnValue === 'yes') }}>
      <form method="dialog">
        <h2 id="confirm-title">{q?.title}</h2>
        {q?.text && <p>{q.text}</p>}
        {/* «Отмена» первая: фокус встаёт на неё, случайный Enter ничего не сделает */}
        <div className="row2"><button value="">Отмена</button><button value="yes" className={'primary' + (q?.danger ? ' stop' : '')}>{q?.yes}</button></div>
      </form>
    </dialog>
  )
}
