import { useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer, Polygon, CircleMarker, Tooltip, useMapEvents, useMap } from 'react-leaflet'
import type { LatLngExpression } from 'leaflet'
import { AREAS, BOUNDS, areaOf } from './geo'
import { loadOsm } from './overpass'
import { useStored } from './store'
import { KINDS, STATUSES, type Kind, type Mark, type Place, type Status } from './types'

const WORLD: LatLngExpression[] = [[85, -180], [85, 180], [-85, 180], [-85, -180]]
const RINGS = AREAS.flatMap(a => a.r.map(r => r.map(([x, y]) => [y, x] as [number, number])))

type Draft = { place: Place; mark: Mark }

function Clicker({ on }: { on: (lat: number, lon: number) => void }) {
  useMapEvents({ click: e => on(e.latlng.lat, e.latlng.lng) })
  return null
}
function FlyTo({ to }: { to: [number, number] | null }) {
  const map = useMap()
  if (to) map.flyTo(to, 17, { duration: 0.6 })
  return null
}

export default function App() {
  const [osm, setOsm] = useStored<{ at: number; places: Place[] } | null>('sbr88-osm', null)
  const [custom, setCustom] = useStored<Place[]>('sbr88-custom', [])
  const [marks, setMarks] = useStored<Record<string, Mark>>('sbr88-marks', {})
  const [view, setView] = useState<'map' | 'list'>('map')
  const [statusF, setStatusF] = useState<Status[]>([])
  const [kindF, setKindF] = useState<Kind[]>(['ЖК', 'УК', 'ПВЗ', 'Спорт', 'Другое'])
  const [q, setQ] = useState('')
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [fly, setFly] = useState<[number, number] | null>(null)
  const [msg, setMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const all = useMemo(() => [...(osm?.places ?? []), ...custom], [osm, custom])
  const st = (p: Place): Status => marks[p.id]?.s ?? 0
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase()
    return all.filter(p =>
      kindF.includes(p.kind) && (!statusF.length || statusF.includes(st(p))) &&
      (!t || [p.name, p.addr, p.area, marks[p.id]?.note, marks[p.id]?.contact].join(' ').toLowerCase().includes(t)))
  }, [all, kindF, statusF, q, marks]) // eslint-disable-line react-hooks/exhaustive-deps

  async function refresh() {
    setMsg('Загружаю данные OpenStreetMap…')
    try {
      const places = await loadOsm(u => setMsg('Загружаю: ' + new URL(u).host + '…'))
      setOsm({ at: Date.now(), places })
      setMsg(`Загружено объектов: ${places.length}`)
    } catch (e) { setMsg('Не удалось загрузить данные. Попробуйте позже или с VPN. ' + String(e)) }
  }

  function open(p: Place) { setDraft({ place: { ...p }, mark: marks[p.id] ?? { s: 0, at: 0 } }) }
  function addAt(lat: number, lon: number) {
    if (!adding) return
    const area = areaOf(lat, lon) ?? 'Вне района'
    setDraft({ place: { id: 'c' + Date.now().toString(36), name: '', kind: 'ЖК', lat, lon, addr: '', area, custom: true }, mark: { s: 0, at: 0 } })
    setAdding(false)
  }
  function save() {
    if (!draft) return
    const { place, mark } = draft
    if (place.custom) setCustom(c => [...c.filter(x => x.id !== place.id), { ...place, name: place.name.trim() || 'Без названия' }])
    setMarks(m => ({ ...m, [place.id]: { ...mark, at: Date.now() } }))
    setDraft(null)
  }
  function remove() {
    if (!draft) return
    const id = draft.place.id
    if (draft.place.custom) setCustom(c => c.filter(x => x.id !== id))
    setMarks(m => { const n = { ...m }; delete n[id]; return n })
    setDraft(null)
  }
  function exportJson() {
    const blob = new Blob([JSON.stringify({ version: 1, at: Date.now(), marks, custom }, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `sbr88-obhod-${new Date().toLocaleDateString('ru-RU').replaceAll('.', '-')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }
  async function importJson(f: File) {
    try {
      const j = JSON.parse(await f.text())
      if (!j.marks) throw new Error('нет отметок')
      setMarks(m => ({ ...m, ...j.marks }))
      if (Array.isArray(j.custom)) setCustom(c => [...c.filter(x => !j.custom.some((y: Place) => y.id === x.id)), ...j.custom])
      setMsg('Импорт выполнен')
    } catch (e) { setMsg('Не удалось прочитать файл: ' + String(e)) }
  }

  const count = (s: Status) => all.filter(p => st(p) === s).length
  const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter(x => x !== v) : [...arr, v])
  const byArea = useMemo(() => {
    const g: Record<string, Place[]> = {}
    for (const p of shown) (g[p.area] ??= []).push(p)
    for (const k in g) g[k].sort((a, b) => st(a) - st(b) || a.name.localeCompare(b.name, 'ru'))
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b, 'ru'))
  }, [shown, marks]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="app">
      <header>
        <h1>Карта обхода: Приморский район</h1>
        <div className="chips">
          {STATUSES.map((s, i) => (
            <button key={i} aria-pressed={statusF.includes(i as Status)} onClick={() => setStatusF(f => toggle(f, i as Status))}>
              <span className="dot" style={{ background: s.color }} />{s.name}: {count(i as Status)}
            </button>
          ))}
        </div>
      </header>

      <div className="bar">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={view === 'map'} onClick={() => setView('map')}>Карта</button>
          <button role="tab" aria-selected={view === 'list'} onClick={() => { setView('list'); setAdding(false) }}>Список</button>
        </div>
        <button className={adding ? 'on' : ''} onClick={() => { setAdding(!adding); setView('map') }}>+ Точка</button>
        <input type="search" placeholder="Поиск" value={q} onChange={e => setQ(e.target.value)} aria-label="Поиск" />
        <details className="more">
          <summary>Ещё</summary>
          <div>
            <p className="kinds">{KINDS.map(k => (
              <label key={k}><input type="checkbox" checked={kindF.includes(k)} onChange={() => setKindF(f => toggle(f, k))} /> {k}</label>
            ))}</p>
            <button onClick={refresh}>Обновить данные карты</button>
            <button onClick={exportJson}>Экспорт отметок</button>
            <button onClick={() => fileRef.current?.click()}>Импорт отметок</button>
            <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
            <small>{osm ? `Данные OSM от ${new Date(osm.at).toLocaleDateString('ru-RU')}, объектов: ${osm.places.length}` : 'Данные OSM ещё не загружены'}</small>
          </div>
        </details>
      </div>
      {(msg || !osm) && <div className="msg">{msg || <>Объектов пока нет. <button className="link" onClick={refresh}>Загрузить ЖК, УК и ПВЗ из OpenStreetMap</button></>}</div>}

      <main>
        <section className={'map' + (adding ? ' adding' : '')} hidden={view !== 'map'}>
          <MapContainer bounds={BOUNDS} style={{ height: '100%', width: '100%' }} preferCanvas>
            <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" maxZoom={19} />
            <Polygon positions={[WORLD, ...RINGS] as LatLngExpression[][]} pathOptions={{ stroke: false, fillColor: '#0b2350', fillOpacity: 0.55, interactive: false }} />
            {AREAS.map(a => <Polygon key={a.n} positions={a.r.map(r => r.map(([x, y]) => [y, x])) as LatLngExpression[][]} pathOptions={{ color: '#0b2350', weight: 1.5, fill: false, interactive: false }} />)}
            {shown.map(p => (
              <CircleMarker key={p.id} center={[p.lat, p.lon]} radius={p.kind === 'ЖК' ? 9 : 7}
                pathOptions={{ color: '#fff', weight: 2, fillColor: STATUSES[st(p)].color, fillOpacity: 1 }}
                eventHandlers={{ click: e => { e.originalEvent.stopPropagation(); open(p) } }}>
                <Tooltip>{p.kind} {p.name}</Tooltip>
              </CircleMarker>
            ))}
            <Clicker on={addAt} />
            <FlyTo to={fly} />
          </MapContainer>
          {adding && <div className="hint">Нажмите на карте место, где стоит объект</div>}
        </section>

        {view === 'list' && (
          <section className="list">
            {!shown.length && <p className="empty">Ничего не найдено.</p>}
            {byArea.map(([area, ps]) => (
              <div key={area}>
                <h2>{area} · {ps.length}</h2>
                {ps.map(p => (
                  <button key={p.id} className="row" onClick={() => open(p)}>
                    <span className="dot" style={{ background: STATUSES[st(p)].color }} />
                    <span>
                      <b>{p.kind} {p.name}</b>
                      <small>{STATUSES[st(p)].name}{p.addr && ' · ' + p.addr}{marks[p.id]?.contact && ' · ' + marks[p.id].contact}</small>
                      {marks[p.id]?.note && <small>{marks[p.id].note}</small>}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </section>
        )}
      </main>

      {draft && (
        <div className="dlg" onClick={e => e.target === e.currentTarget && setDraft(null)}>
          <form className="sheet" onSubmit={e => { e.preventDefault(); save() }}>
            <h2>{draft.place.custom && !draft.place.name ? 'Новая точка' : `${draft.place.kind} ${draft.place.name}`}</h2>
            <p className="meta">{draft.place.area}{draft.place.addr && ' · ' + draft.place.addr}{draft.mark.at ? ' · обновлено ' + new Date(draft.mark.at).toLocaleString('ru-RU') : ''}</p>
            {draft.place.custom && <>
              <label>Название<input value={draft.place.name} autoFocus onChange={e => setDraft({ ...draft, place: { ...draft.place, name: e.target.value } })} placeholder="ЖК «…», УК «…», ПВЗ Ozon" /></label>
              <label>Тип<select value={draft.place.kind} onChange={e => setDraft({ ...draft, place: { ...draft.place, kind: e.target.value as Kind } })}>{KINDS.map(k => <option key={k}>{k}</option>)}</select></label>
              <label>Адрес<input value={draft.place.addr} onChange={e => setDraft({ ...draft, place: { ...draft.place, addr: e.target.value } })} /></label>
            </>}
            <div className="ss">
              {STATUSES.map((s, i) => (
                <button type="button" key={i} aria-pressed={draft.mark.s === i} onClick={() => setDraft({ ...draft, mark: { ...draft.mark, s: i as Status } })}>
                  <span className="dot" style={{ background: s.color }} />{s.name}
                </button>
              ))}
            </div>
            <label>Контакт<input value={draft.mark.contact ?? ''} onChange={e => setDraft({ ...draft, mark: { ...draft.mark, contact: e.target.value } })} placeholder="Телефон, имя, ссылка на чат" /></label>
            <label>Заметка<textarea value={draft.mark.note ?? ''} onChange={e => setDraft({ ...draft, mark: { ...draft.mark, note: e.target.value } })} placeholder="Что ответили, сколько плакатов, когда повторить" /></label>
            <div className="act">
              <button type="submit" className="primary">Сохранить</button>
              <button type="button" onClick={() => setDraft(null)}>Отмена</button>
              {view === 'list' && <button type="button" onClick={() => { setView('map'); setFly([draft.place.lat, draft.place.lon]); setDraft(null) }}>На карте</button>}
              {(draft.place.custom || marks[draft.place.id]) && <button type="button" className="danger" onClick={remove}>{draft.place.custom ? 'Удалить точку' : 'Сбросить отметку'}</button>}
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
