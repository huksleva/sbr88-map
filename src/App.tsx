import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { MapView } from './MapView'
import { areaOf } from './geo'
import { OWNER, cloud, loadState, onSession, removeMark, saveMark, signIn, signOut, type State } from './backend'
import { KINDS, STATUSES, type Kind, type Mark, type Place, type Status } from './types'

type Draft = { place: Place; mark: Mark; isNew: boolean }
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter(x => x !== v) : [...a, v])
const sameText = (a?: Mark, b?: Mark) => (a?.note ?? '') === (b?.note ?? '') && (a?.contact ?? '') === (b?.contact ?? '')
const errText = (e: unknown) => {
  const m = String((e as Error)?.message ?? e)
  return /fetch|network|abort|timeout|timed out/i.test(m) ? 'нет связи, попробуйте ещё раз' : m
}
const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Больше строк за раз список не показывает, чтобы телефон не тормозил */
const LIMIT = 700

export default function App() {
  const [osm, setOsm] = useState<Place[]>([])
  const [meta, setMeta] = useState<string>('')
  const [st, setSt] = useState<State>({ marks: {}, custom: [] })
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<'map' | 'list'>('map')
  const [statusF, setStatusF] = useState<Status[]>([])
  const [kindF, setKindF] = useState<Kind[]>([...KINDS])
  const [q, setQ] = useState('')
  const [listKind, setListKind] = useState<Kind | null>(null)
  const [pending, setPending] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [fly, setFly] = useState<[number, number] | null>(null)
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState('')
  const [email, setEmail] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const email0 = session?.user.email?.toLowerCase()
  const canEdit = !cloud || (!!email0 && (!OWNER || email0 === OWNER))

  const say = (t: string) => { setToast(t); setTimeout(() => setToast(x => (x === t ? '' : x)), 3500) }

  // Последнее состояние и счётчик правок: ответ сервера, запрошенный до правки, её не затрёт
  const stRef = useRef(st)
  const edits = useRef(0)
  const saving = useRef(0)
  const apply = useCallback((s: State) => { stRef.current = s; setSt(s) }, [])
  const reload = useCallback(() => {
    if (saving.current) return
    const before = edits.current
    loadState().then(s => { if (edits.current === before) apply(s) }).catch(e => say('Не удалось загрузить отметки: ' + errText(e)))
  }, [apply])

  useEffect(() => {
    const base = import.meta.env.BASE_URL + 'data/'
    fetch(base + 'places.json').then(r => (r.ok ? r.json() : [])).then(setOsm).catch(() => {})
    fetch(base + 'meta.json').then(r => r.json()).then(m => setMeta(new Date(m.at).toLocaleDateString('ru-RU'))).catch(() => {})
    reload()
    const off = onSession(s => { setSession(s); reload() })
    const onFocus = () => { if (cloud) reload() }
    addEventListener('focus', onFocus)
    return () => { off(); removeEventListener('focus', onFocus) }
  }, [reload])

  const all = useMemo(() => [...osm, ...st.custom], [osm, st.custom])
  const statusOf = useCallback((p: Place): Status => st.marks[p.id]?.s ?? 0, [st.marks])
  const found = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all.filter(p => (!statusF.length || statusF.includes(statusOf(p))) &&
      (!t || [p.name, p.addr, p.area, st.marks[p.id]?.note, st.marks[p.id]?.contact].join(' ').toLowerCase().includes(t)))
  }, [all, statusF, q, st.marks, statusOf])
  const shown = useMemo(() => found.filter(p => kindF.includes(p.kind)), [found, kindF])
  const listAll = q.trim() !== '' || statusF.length > 0
  const listed = useMemo(() => found
    .filter(p => (listKind ? p.kind === listKind : listAll || p.kind !== 'Дом' || st.marks[p.id]))
    .sort((a, b) => statusOf(b) - statusOf(a) || a.name.localeCompare(b.name, 'ru', { numeric: true }) || a.addr.localeCompare(b.addr, 'ru', { numeric: true })),
  [found, listKind, listAll, st.marks, statusOf])
  const byArea = useMemo(() => {
    const g: Record<string, Place[]> = {}
    for (const p of listed.slice(0, LIMIT)) (g[p.area] ??= []).push(p)
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b, 'ru'))
  }, [listed])
  const counts = useMemo(() => STATUSES.map((_, i) => all.filter(p => statusOf(p) === i).length), [all, statusOf])

  /** Введённое в открытой карточке ещё не сохранено */
  function dirty() {
    if (!draft || !canEdit) return false
    if (draft.isNew) return !!(draft.place.name.trim() || draft.place.addr.trim() || draft.mark.note || draft.mark.contact)
    const old = st.custom.find(x => x.id === draft.place.id)
    return !sameText(draft.mark, st.marks[draft.place.id]) ||
      (!!old && (old.name !== draft.place.name || old.addr !== draft.place.addr || old.kind !== draft.place.kind))
  }
  const leave = () => !dirty() || confirm('Закрыть карточку? Введённый текст не сохранён.')
  function close() { if (leave()) setDraft(null) }
  function open(id: string | null) {
    if (id && id === draft?.place.id) return
    if (!leave()) return
    if (!id) { setDraft(null); return }
    const place = all.find(p => p.id === id)
    if (place) setDraft({ place: { ...place }, mark: st.marks[id] ?? { s: 0, at: 0 }, isNew: false })
  }
  function addAt(lat: number, lon: number) {
    setAdding(false)
    setDraft({ place: { id: 'c' + Date.now().toString(36), name: '', kind: 'ЖК', lat, lon, addr: '', area: areaOf(lat, lon) ?? 'Вне района', custom: true }, mark: { s: 0, at: 0 }, isNew: true })
  }
  /** Показывает правку сразу, отправляет на сервер, при ошибке возвращает как было */
  async function commit(id: string, change: (s: State) => State, send: (next: State) => Promise<void>) {
    const { marks, custom } = stRef.current
    const oldMark = marks[id], oldPlace = custom.find(x => x.id === id)
    edits.current++; saving.current++
    setPending(p => [...p, id])
    apply(change(stRef.current))
    try { await send(stRef.current); return true }
    catch (e) {
      const back = { ...stRef.current.marks }
      if (oldMark) back[id] = oldMark; else delete back[id]
      const rest = stRef.current.custom.filter(x => x.id !== id)
      apply({ marks: back, custom: oldPlace ? [...rest, oldPlace] : rest })
      say('Не сохранилось: ' + errText(e))
      return false
    } finally {
      edits.current++; saving.current--
      setPending(p => p.filter(x => x !== id))
    }
  }
  function store(d: Draft, s: Status) {
    const id = d.place.id
    const place = { ...d.place, name: d.place.name.trim() || 'Без названия' }
    const mark: Mark = { ...d.mark, s, at: Date.now() }
    const text = !sameText(mark, stRef.current.marks[id])
    return commit(id,
      x => ({ marks: { ...x.marks, [id]: mark }, custom: place.custom ? [...x.custom.filter(c => c.id !== id), place] : x.custom }),
      next => saveMark(next, id, mark, place.custom ? place : undefined, text))
  }
  /** Статус сохраняется сразу по нажатию. У новой точки сначала нужны название и «Сохранить» */
  async function pick(s: Status) {
    if (!draft || draft.mark.s === s) return
    const d = draft, id = d.place.id
    const set = (v: Status, at: number) => setDraft(c => (c?.place.id === id ? { ...c, mark: { ...c.mark, s: v, at } } : c))
    set(s, d.isNew ? 0 : Date.now())
    if (d.isNew) return
    if (await store(d, s)) say(`${STATUSES[s].name}: сохранено`)
    else set(d.mark.s, d.mark.at)
  }
  async function save() {
    if (!draft) return
    const d = draft, id = d.place.id
    if (!await store(d, d.mark.s)) return // карточка остаётся открытой со всем текстом
    // пока сохраняли, могли открыть другую карточку или дописать текст: её не закрываем
    setDraft(c => (c?.place.id === id && sameText(c.mark, d.mark) ? null : c && c.place.id === id ? { ...c, isNew: false } : c))
    say('Сохранено')
  }
  async function remove() {
    if (!draft) return
    const id = draft.place.id, own = draft.place.custom
    const ok = await commit(id, x => {
      const marks = { ...x.marks }; delete marks[id]
      return { marks, custom: x.custom.filter(c => c.id !== id) }
    }, next => removeMark(next, id))
    if (!ok) return
    setDraft(c => (c?.place.id === id ? null : c))
    say(own ? 'Точка удалена' : 'Отметка сброшена')
  }
  function exportJson() {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify({ version: 1, at: Date.now(), ...st }, null, 1)], { type: 'application/json' }))
    a.download = `sbr88-obhod-${new Date().toISOString().slice(0, 10)}.json`
    a.click(); URL.revokeObjectURL(a.href)
  }
  async function importJson(f: File) {
    try {
      const j = JSON.parse(await f.text()) as State
      if (!j.marks) throw new Error('в файле нет отметок')
      const next: State = { marks: { ...st.marks, ...j.marks }, custom: [...st.custom.filter(x => !j.custom?.some(y => y.id === x.id)), ...(j.custom ?? [])] }
      apply(next)
      for (const [id, m] of Object.entries(j.marks)) await saveMark(next, id, m, j.custom?.find(c => c.id === id))
      say('Импорт выполнен')
    } catch (e) { say('Не удалось прочитать файл: ' + ((e as Error).message ?? e)) }
  }

  const d = draft
  const setPlace = (p: Partial<Place>) => d && setDraft({ ...d, place: { ...d.place, ...p } })
  const busy = !!d && pending.includes(d.place.id)
  const setMark = (m: Partial<Mark>) => d && setDraft({ ...d, mark: { ...d.mark, ...m } })

  return (
    <div className={'app' + (view === 'list' ? ' is-list' : '')}>
      <MapView places={shown} statusOf={statusOf} selected={d?.place.id ?? null} adding={adding}
        onSelect={open} onAdd={addAt} flyTo={fly} say={say} />

      <div className="top">
        <div className="card search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" placeholder="Улица, дом, ЖК, заметка" value={q} onChange={e => setQ(e.target.value)} aria-label="Поиск" />
          <button className="icon" aria-label="Меню" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
          </button>
        </div>
        <div className="chips">
          {STATUSES.map((s, i) => (
            <button key={i} className="chip" aria-pressed={statusF.includes(i as Status)} onClick={() => setStatusF(f => toggle(f, i as Status))}>
              <i style={{ background: s.color }} />{s.name}<b>{counts[i]}</b>
            </button>
          ))}
        </div>
        {view === 'list' && (
          <div className="chips" role="group" aria-label="Тип объекта">
            {[null, ...KINDS].map(k => (
              <button key={k ?? 'all'} className="chip" aria-pressed={listKind === k} onClick={() => setListKind(k)}>
                {k === null ? 'Все' : k === 'Дом' ? 'Дома' : k}{k && <b>{found.filter(p => p.kind === k).length}</b>}
              </button>
            ))}
          </div>
        )}
      </div>

      {view === 'list' && (
        <section className="list">
          <div className="list-in">
            {!listAll && !listKind && <p className="tip">Здесь ЖК, УК, ПВЗ и дома с отметками. Чтобы найти любой дом, введите улицу в поиске или выберите «Дома».</p>}
            {listed.length > LIMIT && <p className="tip">Показаны первые {LIMIT} из {listed.length}. Уточните поиск.</p>}
            {!listed.length && <p className="empty">{all.length ? 'Ничего не найдено' : 'Объекты ещё не загружены'}</p>}
            {byArea.map(([area, ps]) => (
              <div key={area}>
                <h2>{area}<span>{ps.length}</span></h2>
                {ps.map(p => {
                  const m = st.marks[p.id]
                  return (
                    <button key={p.id} className="item" onClick={() => open(p.id)}>
                      <i style={{ background: STATUSES[statusOf(p)].color }} />
                      <span>
                        <b>{p.name}</b>
                        <small>{p.kind === 'Дом' ? 'Жилой дом' : p.kind}{p.addr && ' · ' + p.addr}{m?.at ? ' · ' + fmt(m.at) : ''}</small>
                        {m?.note && <small className="note">{m.note}</small>}
                      </span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        </section>
      )}

      <nav className="dock card">
        <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Карта</button>
        <button aria-pressed={view === 'list'} onClick={() => { setView('list'); setAdding(false) }}>Список</button>
        {canEdit && <button className={'add' + (adding ? ' on' : '')} onClick={() => { if (!leave()) return; setAdding(!adding); setView('map'); setDraft(null) }}>{adding ? 'Отмена' : '+ Точка'}</button>}
      </nav>
      {adding && <div className="hint">Нажмите на карте, где находится объект</div>}
      {toast && <div className="toast" role="status">{toast}</div>}
      {menu && (
        <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && setMenu(false)}>
          <div className="sheet card menu">
            <div className="grip" />
            <div className="head"><h2>Настройки</h2><button type="button" className="icon" aria-label="Закрыть" onClick={() => setMenu(false)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <p className="label">Показывать на карте</p>
            <div className="kinds">{KINDS.map(k => (
              <button key={k} className="chip" aria-pressed={kindF.includes(k)} onClick={() => setKindF(f => toggle(f, k))}>{k}</button>
            ))}</div>
            {cloud && (session
              ? <p className="who">{canEdit ? 'Вы вошли как' : 'Только просмотр:'} {session.user.email} <button className="link" onClick={() => signOut()}>Выйти</button></p>
              : <form className="login" onSubmit={async e => { e.preventDefault(); try { await signIn(email); say('Ссылка для входа отправлена на почту') } catch (er) { say('Не вышло: ' + ((er as Error).message ?? er)) } }}>
                  <p className="label">Вход для редактирования</p>
                  <input type="email" required placeholder="Почта" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" />
                  <button type="submit">Прислать ссылку</button>
                </form>)}
            {!cloud && <>
              <p className="label">Отметки хранятся в этом браузере</p>
              <div className="row2"><button onClick={exportJson}>Экспорт</button><button onClick={() => fileRef.current?.click()}>Импорт</button></div>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
            </>}
            <p className="foot">Объектов: {all.length}{meta && ` · данные OSM от ${meta}`}</p>
          </div>
        </div>
      )}

      {d && (
        <div className={'sheet-wrap' + (view === 'list' ? ' modal' : '')} onClick={e => e.target === e.currentTarget && close()}>
          <form className="sheet card" onSubmit={e => { e.preventDefault(); save() }}>
            <div className="grip" />
            <div className="head">
              <div>
                <p className="kind">{d.place.kind} · {d.place.area}</p>
                <h2>{d.isNew ? 'Новая точка' : d.place.name}</h2>
                {(d.place.addr || d.mark.at > 0) && <p className="sub">{d.place.addr}{d.place.addr && d.mark.at ? ' · ' : ''}{d.mark.at ? 'обновлено ' + fmt(d.mark.at) : ''}</p>}
              </div>
              <button type="button" className="icon" aria-label="Закрыть" onClick={close}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
            <fieldset disabled={!canEdit}>
              {d.place.custom && <>
                <label>Название<input value={d.place.name} autoFocus={d.isNew} onChange={e => setPlace({ name: e.target.value })} placeholder="ЖК «…», УК «…», ПВЗ Ozon" /></label>
                <div className="row2">
                  <label>Тип<select value={d.place.kind} onChange={e => setPlace({ kind: e.target.value as Kind })}>{KINDS.map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>Адрес<input value={d.place.addr} onChange={e => setPlace({ addr: e.target.value })} /></label>
                </div>
              </>}
              <div className="status">
                {STATUSES.map((s, i) => (
                  <button type="button" key={i} aria-pressed={d.mark.s === i} disabled={busy} onClick={() => pick(i as Status)} style={{ ['--c' as string]: s.color }}>
                    <i />{s.name}
                  </button>
                ))}
              </div>
              {canEdit && <label>Контакт<input value={d.mark.contact ?? ''} onChange={e => setMark({ contact: e.target.value })} placeholder="Телефон, имя, ссылка на чат" /></label>}
              {canEdit && <label>Заметка<textarea value={d.mark.note ?? ''} onChange={e => setMark({ note: e.target.value })} placeholder="Что ответили, сколько плакатов, когда повторить" /></label>}
            </fieldset>
            <div className="act">
              {canEdit && <button type="submit" className="primary" disabled={busy}>{busy ? 'Сохраняю…' : d.isNew || d.place.custom ? 'Сохранить' : 'Сохранить заметку'}</button>}
              {view === 'list' && <button type="button" onClick={() => { setView('map'); setFly([d.place.lat, d.place.lon]) }}>На карте</button>}
              {canEdit && !d.isNew && (d.place.custom || st.marks[d.place.id]) &&
                <button type="button" className="danger" disabled={busy} onClick={remove}>{d.place.custom ? 'Удалить' : 'Сбросить'}</button>}
            </div>
            {!canEdit && <p className="ro">Только просмотр. Менять отметки может владелец.</p>}
          </form>
        </div>
      )}
    </div>
  )
}
