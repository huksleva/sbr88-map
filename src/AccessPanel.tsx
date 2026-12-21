import { useState } from 'react'
import { declineAccess, setAccess, type Rights, type User } from './backend'
import { confirmBox } from './confirm'
import { errText, fmt } from './util'

const RIGHTS: { key: keyof Rights; name: string }[] = [
  { key: 'marks', name: 'Статусы' },
  { key: 'points', name: 'Свои точки' },
  { key: 'notes', name: 'Контакты и заметки' },
]
const ALL: Rights = { marks: true, points: true, notes: true }
const NONE: Rights = { marks: false, points: false, notes: false }

/** Раздел администратора: запросы и права каждого пользователя */
export function AccessPanel({ users, error, refresh, onClose, say }: {
  users: User[] | null; error: string; refresh: () => Promise<void>; onClose: () => void; say: (t: string) => void
}) {
  const [busy, setBusy] = useState('')
  async function act(u: User, send: () => Promise<unknown>, done: string) {
    setBusy(u.user_id)
    try { await send(); say(done) } catch (e) { say('Не получилось: ' + errText(e)) }
    await refresh()
    setBusy('')
  }
  const title = (u: User) => u.name || u.email
  const give = (u: User, r: Rights, done: string) => act(u, () => setAccess(u.user_id, r), done)
  async function decline(u: User) {
    if (await confirmBox({ title: `Отклонить запрос «${title(u)}»?`, text: 'Человек останется зрителем. Права можно будет выдать позже.', yes: 'Отклонить', danger: true })) act(u, () => declineAccess(u.user_id), 'Запрос отклонён')
  }
  async function promote(u: User) {
    if (await confirmBox({ title: `Сделать «${title(u)}» редактором?`, text: 'Человек сможет менять статусы, точки, контакты и заметки.', yes: 'Сделать' })) give(u, ALL, `${title(u)}: теперь редактор`)
  }
  async function revoke(u: User) {
    if (await confirmBox({ title: `Забрать все права у «${title(u)}»?`, text: 'Человек сможет только смотреть карту.', yes: 'Забрать', danger: true })) give(u, NONE, `${title(u)}: теперь зритель`)
  }
  const head = (u: User, extra = '') => <div className="uname"><b>{title(u)}</b><small>{u.name && u.email}{extra}</small></div>

  const others = (users ?? []).filter(u => !u.admin)
  const asked = others.filter(u => u.state === 'asked')
  const editors = others.filter(u => u.state === 'granted')
  const viewers = others.filter(u => u.state !== 'asked' && u.state !== 'granted')

  return (
    <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="sheet card menu" role="dialog" aria-label="Доступ">
        <div className="grip" />
        <div className="head"><h2>Доступ</h2><button type="button" className="icon" aria-label="Закрыть" onClick={onClose}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
        {error && <p className="tip">Список не обновился: {error} <button className="link" onClick={refresh}>Повторить</button></p>}
        {!users && !error && <p className="tip">Загружаю…</p>}
        {users && <>
          <p className="label">Запросы: {asked.length}</p>
          {!asked.length && <p className="tip">Новых запросов нет. Чтобы дать человеку права, пришлите ему ссылку на сайт: он войдёт в меню и нажмёт «Запросить права».</p>}
          {asked.map(u => (
            <div className="user" key={u.user_id}>
              {head(u, u.asked_at ? ' · ' + fmt(Date.parse(u.asked_at)) : '')}
              <div className="row2">
                <button className="primary" disabled={!!busy} onClick={() => give(u, ALL, `${title(u)}: теперь редактор`)}>Принять</button>
                <button disabled={!!busy} onClick={() => decline(u)}>Отклонить</button>
              </div>
            </div>
          ))}
          {asked.length > 0 && <p className="tip">После принятия включены все функции. Лишние можно выключить ниже.</p>}

          <p className="label">Редакторы: {editors.length}</p>
          {editors.map(u => (
            <div className="user" key={u.user_id}>
              {head(u)}
              <div className="kinds" role="group" aria-label={'Функции: ' + title(u)}>
                {RIGHTS.map(({ key, name }) => {
                  const last = u[key] && RIGHTS.filter(r => u[r.key]).length === 1
                  return <button key={key} className="chip" aria-pressed={u[key]} disabled={!!busy}
                    onClick={() => (last ? revoke(u) : give(u, { marks: u.marks, points: u.points, notes: u.notes, [key]: !u[key] }, `${name}: ${u[key] ? 'выключено' : 'включено'}`))}>{name}</button>
                })}
              </div>
              <button className="link danger" disabled={!!busy} onClick={() => revoke(u)}>Забрать все права</button>
            </div>
          ))}

          {viewers.length > 0 && <p className="label">Зрители: {viewers.length}</p>}
          {viewers.map(u => (
            <div className="user line" key={u.user_id}>
              {head(u, u.state === 'declined' ? ' · запрос отклонён' : '')}
              <button disabled={!!busy} onClick={() => promote(u)}>Сделать редактором</button>
            </div>
          ))}
        </>}
      </div>
    </div>
  )
}
