import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { MapView } from './MapView'
import { areaOf } from './geo'
import { OWNER, cloud, loadState, onSession, removeMark, saveMark, signIn, signOut, type State } from './backend'
import { KINDS, STATUSES, type Kind, type Mark, type Place, type Status } from './types'

type Draft = { place: Place; mark: Mark; isNew: boolean }
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter(x => x !== v) : [...a, v])
const fmt = (t: number) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function App() {
  const [osm, setOsm] = useState<Place[]>([])
  const [meta, setMeta] = useState<string>('')
  const [st, setSt] = useState<State>({ marks: {}, custom: [] })
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<'map' | 'list'>('map')
  const [statusF, setStatusF] = useState<Status[]>([])
  const [kindF, setKindF] = useState<Kind[]>([...KINDS])
  const [q, setQ] = useState('')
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
  const reload = useCallback(() => loadState().then(setSt).catch(e => say('Не удалось загрузить отметки: ' + (e.message ?? e))), [])

  useEffect(() => {
    const base = import.meta.env.BASE_URL + 'data/'
    fetch(base + 'places.json').then(r => (r.ok ? r.json() : [])).then(setOsm).catch(() => {})
    fetch(base + 'meta.json').then(r => r.json()).then(m => setMeta(new Date(m.at).toLocaleDateString('ru-RU'))).catch(() => {})
    reload()
    const off = onSession(setSession)
    const onFocus = () => { if (cloud) reload() }
    addEventListener('focus', onFocus)
    return () => { off(); removeEventListener('focus', onFocus) }
  }, [reload])

  const all = useMemo(() => [...osm, ...st.custom], [osm, st.custom])
  const statusOf = useCallback((p: Place): Status => st.marks[p.id]?.s ?? 0, [st.marks])
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all.filter(p => kindF.includes(p.kind) && (!statusF.length || statusF.includes(statusOf(p))) &&
      (!t || [p.name, p.addr, p.area, st.marks[p.id]?.note, st.marks[p.id]?.contact].join(' ').toLowerCase().includes(t)))
  }, [all, kindF, statusF, q, st.marks, statusOf])
  const listAll = q.trim() !== '' || statusF.length > 0
  const listed = useMemo(() => (listAll ? shown : shown.filter(p => p.kind !== 'Дом' || st.marks[p.id])), [listAll, shown, st.marks])
  const byArea = useMemo(() => {
    const g: Record<string, Place[]> = {}
    for (const p of listed.slice(0, 600)) (g[p.area] ??= []).push(p)
    for (const k in g) g[k].sort((a, b) => statusOf(b) - statusOf(a) || a.name.localeCompare(b.name, 'ru', { numeric: true }))
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b, 'ru'))
  }, [listed, statusOf])
  const counts = useMemo(() => STATUSES.map((_, i) => all.filter(p => statusOf(p) === i).length), [all, statusOf])

  function open(id: string | null) {
    if (!id) { setDraft(null); return }
    const place = all.find(p => p.id === id)
    if (place) setDraft({ place: { ...place }, mark: st.marks[id] ?? { s: 0, at: 0 }, isNew: false })
  }
  function addAt(lat: number, lon: number) {
    setAdding(false)
    setDraft({ place: { id: 'c' + Date.now().toString(36), name: '', kind: 'ЖК', lat, lon, addr: '', area: areaOf(lat, lon) ?? 'Вне района', custom: true }, mark: { s: 0, at: 0 }, isNew: true })
  }
  async function save() {
    if (!draft) return
    const place = { ...draft.place, name: draft.place.name.trim() || 'Без названия' }
    const mark = { ...draft.mark, at: Date.now() }
    const next: State = {
      marks: { ...st.marks, [place.id]: mark },
      custom: place.custom ? [...st.custom.filter(x => x.id !== place.id), place] : st.custom,
    }
    const prev = st
    setSt(next); setDraft(null)
    try { await saveMark(next, place.id, mark, place.custom ? place : undefined); say('Сохранено') }
    catch (e) { setSt(prev); say('Не сохранилось: ' + ((e as Error).message ?? e)) }
  }
  async function remove() {
    if (!draft) return
    const id = draft.place.id
    const marks = { ...st.marks }; delete marks[id]
    const next: State = { marks, custom: st.custom.filter(x => x.id !== id) }
    const prev = st
    setSt(next); setDraft(null)
    try { await removeMark(next, id); say(draft.place.custom ? 'Точка удалена' : 'Отметка сброшена') }
    catch (e) { setSt(prev); say('Не удалилось: ' + ((e as Error).message ?? e)) }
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
      setSt(next)
      for (const [id, m] of Object.entries(j.marks)) await saveMark(next, id, m, j.custom?.find(c => c.id === id))
      say('Импорт выполнен')
    } catch (e) { say('Не удалось прочитать файл: ' + ((e as Error).message ?? e)) }
  }

  const d = draft
  const setPlace = (p: Partial<Place>) => d && setDraft({ ...d, place: { ...d.place, ...p } })
  const setMark = (m: Partial<Mark>) => d && setDraft({ ...d, mark: { ...d.mark, ...m } })

  return (
    <div className="app">
      <MapView places={shown} statusOf={statusOf} selected={d?.place.id ?? null} adding={adding}
        onSelect={open} onAdd={addAt} flyTo={fly} />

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
      </div>

      {view === 'list' && (
        <section className="list">
          <div className="list-in">
            {!listAll && <p className="tip">Здесь ЖК, УК, ПВЗ и дома с отметками. Чтобы найти любой дом, введите улицу в поиске.</p>}
            {listed.length > 600 && <p className="tip">Показаны первые 600 из {listed.length}. Уточните поиск.</p>}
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
        {canEdit && <button className={'add' + (adding ? ' on' : '')} onClick={() => { setAdding(!adding); setView('map'); setDraft(null) }}>{adding ? 'Отмена' : '+ Точка'}</button>}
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
        <div className={'sheet-wrap' + (view === 'list' ? ' modal' : '')} onClick={e => e.target === e.currentTarget && setDraft(null)}>
          <form className="sheet card" onSubmit={e => { e.preventDefault(); save() }}>
            <div className="grip" />
            <div className="head">
              <div>
                <p className="kind">{d.place.kind} · {d.place.area}</p>
                <h2>{d.isNew ? 'Новая точка' : d.place.name}</h2>
                {(d.place.addr || d.mark.at > 0) && <p className="sub">{d.place.addr}{d.place.addr && d.mark.at ? ' · ' : ''}{d.mark.at ? 'обновлено ' + fmt(d.mark.at) : ''}</p>}
              </div>
              <button type="button" className="icon" aria-label="Закрыть" onClick={() => setDraft(null)}>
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
                  <button type="button" key={i} aria-pressed={d.mark.s === i} onClick={() => setMark({ s: i as Status })} style={{ ['--c' as string]: s.color }}>
                    <i />{s.name}
                  </button>
                ))}
              </div>
              {(canEdit || d.mark.contact) && <label>Контакт<input value={d.mark.contact ?? ''} onChange={e => setMark({ contact: e.target.value })} placeholder="Телефон, имя, ссылка на чат" /></label>}
              {(canEdit || d.mark.note) && <label>Заметка<textarea value={d.mark.note ?? ''} onChange={e => setMark({ note: e.target.value })} placeholder="Что ответили, сколько плакатов, когда повторить" /></label>}
            </fieldset>
            <div className="act">
              {canEdit && <button type="submit" className="primary">Сохранить</button>}
              {view === 'list' && <button type="button" onClick={() => { setView('map'); setFly([d.place.lat, d.place.lon]) }}>На карте</button>}
              {canEdit && !d.isNew && (d.place.custom || st.marks[d.place.id]) &&
                <button type="button" className="danger" onClick={remove}>{d.place.custom ? 'Удалить' : 'Сбросить'}</button>}
            </div>
            {!canEdit && <p className="ro">Только просмотр. Менять отметки может владелец.</p>}
          </form>
        </div>
      )}
    </div>
  )
}
