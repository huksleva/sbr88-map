import { useEffect, useRef, useState } from 'react'
import { DISTRICTS, type District } from './geo'
import { Presence } from './Presence'
import { sum } from './stats'
import { STATUSES } from './types'

type Counts = Record<string, number[]> | null

/** Полоска: доли расклеено, написали, отказ. Остальное «Не были» */
function Bar({ c }: { c: number[] }) {
  const n = sum(c)
  return <span className="bar" aria-hidden="true">{n > 0 && [3, 1, 2].map(i => c[i] > 0 && <i key={i} style={{ width: `${(c[i] / n) * 100}%`, background: STATUSES[i].color }} />)}</span>
}

/** Кнопка с названием района и список под ней */
export function DistrictPicker({ value, counts, onPick, onSummary }: { value: District; counts: Counts; onPick: (id: string) => void; onSummary: () => void }) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!open) return
    box.current?.querySelector<HTMLElement>('[aria-checked=true]')?.focus()
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    addEventListener('pointerdown', out)
    return () => removeEventListener('pointerdown', out)
  }, [open])
  const shut = () => { setOpen(false); btn.current?.focus() }
  function key(e: React.KeyboardEvent) {
    if (!open) return
    if (e.key === 'Escape') { e.preventDefault(); shut(); return }
    if (e.key === 'Tab') { setOpen(false); return }
    const items = [...box.current!.querySelectorAll<HTMLElement>('[role^=menuitem]')], i = items.indexOf(document.activeElement as HTMLElement)
    const to = { ArrowDown: (i + 1) % items.length, ArrowUp: (i <= 0 ? items.length : i) - 1, Home: 0, End: items.length - 1 }[e.key]
      // Буква переносит к следующему району на неё, как в обычном списке
      ?? (e.key.length === 1 && e.key !== ' ' ? [...items.keys()].map(k => (i + 1 + k) % items.length).find(k => items[k].textContent!.toLowerCase().startsWith(e.key.toLowerCase())) : undefined)
    if (to === undefined) return
    e.preventDefault(); items[to].focus()
  }
  return (
    <div className="district" ref={box} onKeyDown={key}>
      <button ref={btn} className="chip" aria-haspopup="menu" aria-expanded={open} aria-label={`Район: ${value.n}`} onClick={() => setOpen(!open)}>
        {value.n}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <Presence>{open && (
        <div className="pop card" role="menu" aria-label="Район">
          <div className="pop-list">
            {DISTRICTS.map(d => {
              const c = counts?.[d.id]
              return (
                <button key={d.id} role="menuitemradio" aria-checked={d === value} onClick={() => { shut(); onPick(d.id) }}>
                  <span>{d.n}</span>{c && <><small>{c[3]} из {sum(c)}</small><Bar c={c} /></>}
                </button>
              )
            })}
          </div>
          <button className="pop-all" role="menuitem" onClick={() => { setOpen(false); onSummary() }}>Сводка по районам</button>
        </div>
      )}</Presence>
    </div>
  )
}

/** Сводка: весь город и каждый район по статусам */
export function Summary({ counts, onPick, onClose }: { counts: Counts; onPick: (id: string) => void; onClose: () => void }) {
  const all = [0, 1, 2, 3].map(i => Object.values(counts ?? {}).reduce((a, c) => a + c[i], 0))
  return (
    <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet card menu summary" role="dialog" aria-label="Сводка по районам">
        <div className="grip" />
        <div className="head"><h2>Сводка по районам</h2><button type="button" className="icon" aria-label="Закрыть" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        {!counts ? <p className="tip">Сводка не загрузилась. Проверьте интернет и обновите страницу.</p> : <>
          <div className="total">
            <p><b>{all[3]}</b> из {sum(all)} расклеено</p>
            <Bar c={all} />
          </div>
          <table>
            <thead><tr><th>Район</th>{[3, 1, 2, 0].map(i => <th key={i}><i style={{ background: STATUSES[i].color }} /><span>{STATUSES[i].name}</span></th>)}</tr></thead>
            <tbody>
              {DISTRICTS.map(d => (
                <tr key={d.id} onClick={() => onPick(d.id)}>
                  <th><button className="link">{d.n}</button><Bar c={counts[d.id]} /></th>
                  {[3, 1, 2, 0].map(i => <td key={i} className={counts[d.id][i] ? '' : 'zero'}>{counts[d.id][i]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </>}
      </div>
    </div>
  )
}
