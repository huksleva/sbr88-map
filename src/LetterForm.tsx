import { useEffect, useRef, useState } from 'react'
import { confirmBox } from './confirm'
import { gmailReady, loadGoogle, sendLetter } from './gmail'
import { useLayer } from './layer'
import { mailto, type Letter } from './letter'
import { STATUSES, type Mark, type Place } from './types'
import { fmt } from './util'

/** Окно с письмом по центру экрана. google: человек вошёл через Google и может отправить прямо отсюда */
export function LetterForm({ name, first, email, google, before, onSent, onClose, say }: {
  name: string; first: Letter; email: string; google: boolean
  before: ((to: string) => { place: Place; mark: Mark }[]) | 'failed' | null // кому с этой почтой уже писали; null = ещё загружается
  onSent: (l: Letter) => void; onClose: () => void; say: (t: string) => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const [l, setL] = useState(first)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const direct = google && gmailReady
  const was = typeof before === 'function' ? before(l.to) : []
  useEffect(() => {
    const d = box.current!
    if (!d.open) d.showModal()
    if (direct) loadGoogle().catch(() => {}) // об ошибке скажет отправка
  }, [direct])
  const set = (p: Partial<Letter>) => { setErr(''); setL(x => ({ ...x, ...p })) }

  async function close() {
    if (busy) return
    const changed = l.to !== first.to || l.subject !== first.subject || l.body !== first.body
    if (!changed || await confirmBox({ title: 'Закрыть письмо?', text: 'Оно не отправлено, правки пропадут.', yes: 'Закрыть', danger: true })) onClose()
  }
  useLayer(true, close)
  async function send() {
    if (busy) return
    if (!direct) {
      navigator.clipboard?.writeText(l.body).then(() => say('Текст письма скопирован: вставьте его, если почта откроется пустой'), () => {})
      location.href = mailto(l)
      return
    }
    setBusy(true); setErr('')
    try { await sendLetter(l, email) } catch (e) { setErr((e as Error).message); setBusy(false); return }
    onSent(l)
  }
  return (
    <dialog ref={box} className="confirm letter" aria-labelledby="letter-title"
      onCancel={e => { if (e.target === e.currentTarget) { e.preventDefault(); close() } }}>
      <form onSubmit={e => { e.preventDefault(); send() }}>
        <h2 id="letter-title">Письмо: {name}</h2>
        <fieldset disabled={busy}>
          <label>Кому<input type="email" required autoFocus={!first.to} value={l.to} onChange={e => set({ to: e.target.value })} placeholder="Почта ЖК или УК" autoComplete="off" /></label>
          <label>Тема<input required value={l.subject} onChange={e => set({ subject: e.target.value })} /></label>
          <label>Текст<textarea required value={l.body} onChange={e => set({ body: e.target.value })} /></label>
        </fieldset>
        {was.length > 0 && <p className="warn" role="status">На эту почту уже писали или получали ответ: {was.slice(0, 3).map(({ place, mark }) => `${place.name} (${STATUSES[mark.s].name.toLowerCase()}, ${fmt(mark.at)})`).join('; ')}{was.length > 3 && ` и ещё ${was.length - 3}`}. Проверьте, нужно ли второе письмо.</p>}
        {before === 'failed' && <p className="warn">Не удалось проверить, писали ли сюда по другим домам.</p>}
        <p>{direct ? `Ответ придёт на ${email}` : 'Письмо откроется в вашей почтовой программе. Чтобы отправлять прямо отсюда, войдите на сайт через Google.'}</p>
        {err && <p className="err" role="alert">Письмо не отправлено: {err}</p>}
        <div className="row2"><button type="button" disabled={busy} onClick={close}>Отмена</button><button className="primary" disabled={busy}>{busy ? 'Отправляю…' : direct ? 'Отправить' : 'Открыть в почте'}</button></div>
      </form>
    </dialog>
  )
}
