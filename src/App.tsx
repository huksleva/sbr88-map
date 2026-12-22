import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { DISTRICTS, HOME, areaOf, firstDistrict, loadShape, rememberDistrict, type District, type Shape } from './geo'
import { AccessPanel } from './AccessPanel'
import { ConfirmHost, confirmBox } from './confirm'
import { DistrictPicker, Summary } from './Districts'
import { LetterForm } from './LetterForm'
import { useLayer } from './layer'
import { letterFor, withEmail, writtenBefore, type Letter } from './letter'
import { Photos } from './Photos'
import { Presence } from './Presence'
import { Preview } from './Preview'
import { SearchResults, districtName, useCity, type CityPlace } from './Search'
import { countByDistrict, daysSince, isBlankHouse, isOverdue } from './stats'
import { VIEWER, cloud, listPhotos, loadAuthors, removePhoto, googleEnabled, listUsers, loadAccess, loadState, loginError, onSession, removeMark, requestAccess, saveMark, signIn, signInGoogle, signOut, type Access, type State, type User } from './backend'
import { KINDS, KIND_NAMES, STATUSES, type Kind, type Mark, type Place, type Status } from './types'
import { errText, fmt, fmtMeters, matches, meters } from './util'

/** Карта тяжёлая: пока её не трогают, показываем готовую картинку района (Preview) */
const MapView = lazy(async () => {
  // Карта рисует подписи шрифтом сайта: пока грузится её код, ждём кириллицу, но не дольше секунды
  const font = Promise.race([document.fonts.load('16px "Golos Text Variable"', 'Дом №1'), new Promise(done => setTimeout(done, 1000))]).catch(() => {})
  try { const [m] = await Promise.all([import('./MapView'), font]); return { default: m.MapView } } catch { return { default: MapFailed } }
})
function MapFailed() {
  return <div className="map map-off"><p>Карта не загрузилась. Проверьте интернет</p><button onClick={() => location.reload()}>Обновить страницу</button></div>
}

/** Запускать ли карту: при первом же действии человека или сама через несколько секунд */
function useEngine() {
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (on) return
    const events = ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart'] as const
    const go = () => setOn(true)
    const t: number[] = []
    const loaded = () => t.push(window.setTimeout(warmUp, 1500), window.setTimeout(go, 8000))
    for (const e of events) addEventListener(e, go, { passive: true, once: true })
    if (document.readyState === 'complete') loaded(); else addEventListener('load', loaded, { once: true })
    return () => { t.forEach(clearTimeout); removeEventListener('load', loaded); for (const e of events) removeEventListener(e, go) }
  }, [on])
  return on
}
/** Скачивает код карты заранее, не выполняя его: к первому касанию он уже на месте */
function warmUp() {
  for (const href of (document.querySelector('meta[name=map-code]')?.getAttribute('content') ?? '').split(' ').filter(Boolean))
    document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', href, fetchPriority: 'low' }))
}

type Draft = { place: Place; mark: Mark; isNew: boolean }
const toggle = <T,>(a: T[], v: T) => (a.includes(v) ? a.filter(x => x !== v) : [...a, v])
const sameText = (a?: Mark, b?: Mark) => (a?.note ?? '') === (b?.note ?? '') && (a?.contact ?? '') === (b?.contact ?? '')
const samePlace = (a?: Place, b?: Place) => a?.name === b?.name && a?.addr === b?.addr && a?.kind === b?.kind

export default function App() {
  const [district, setDistrict] = useState(firstDistrict)
  const [shape, setShape] = useState<Shape | 'failed' | null>(null)
  const engine = useEngine()
  const [stage, setStage] = useState<'picture' | 'live' | 'ready'>('picture') // картинка, карта под ней готовится, карта готова
  const [tap, setTap] = useState<[number, number] | null>(null) // куда нажали, пока карта запускалась
  const [osm, setOsm] = useState<Place[]>([])
  const [meta, setMeta] = useState<string>('')
  const [st, setSt] = useState<State>({ marks: {}, custom: [] })
  const [session, setSession] = useState<Session | null>(null)
  const [view, setView] = useState<'map' | 'list'>('map')
  const [statusF, setStatusF] = useState<Status[]>([])
  const [kindF, setKindF] = useState<Kind[]>([...KINDS])
  const [q, setQ] = useState('')
  const [typing, setTyping] = useState(false) // курсор в строке поиска: под ней подсказки
  const [kindSel, setKindSel] = useState<Kind | null>(null)
  const [pending, setPending] = useState<string[]>([])
  const [adding, setAdding] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [fly, setFly] = useState<[number, number] | null>(null)
  const [late, setLate] = useState(false) // только те, кому пора напомнить
  const [me, setMe] = useState<[number, number] | null>(null) // задано = список по расстоянию
  const [seeking, setSeeking] = useState(false)
  const [index, setIndex] = useState<Record<string, string[]> | null>(null)
  const [summary, setSummary] = useState(false)
  const [authors, setAuthors] = useState<Record<string, string>>({})
  const [menu, setMenu] = useState(false)
  const [toast, setToast] = useState<{ text: string; undo?: () => void } | null>(null)
  const [email, setEmail] = useState('')
  const [letter, setLetter] = useState<{ place: Place; first: Letter } | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const [access, setAccess] = useState<Access>(VIEWER)
  const [google, setGoogle] = useState<boolean | null>(null) // null = ещё не знаем
  const [users, setUsers] = useState<User[] | null>(null)
  const [usersErr, setUsersErr] = useState('')
  const [panel, setPanel] = useState(false)
  const myName: string = session?.user.user_metadata.full_name || session?.user.user_metadata.name || session?.user.email?.split('@')[0] || ''
  const canEdit = access.marks || access.points || access.notes
  const asked = access.admin ? (users ?? []).filter(u => u.state === 'asked').length : 0

  const say = (text: string, undo?: () => void) => {
    const t = { text, undo }
    setToast(t); setTimeout(() => setToast(x => (x === t ? null : x)), undo ? 6000 : 3500)
  }

  // Последнее состояние и счётчик правок: ответ сервера, запрошенный до правки, её не затрёт
  const stRef = useRef(st)
  const edits = useRef(0)
  const saving = useRef(0)
  const loads = useRef(0)
  const apply = useCallback((s: State) => { stRef.current = s; setSt(s) }, [])
  const reload = useCallback(() => {
    if (saving.current) return
    const before = edits.current
    const n = ++loads.current
    Promise.all([loadState(), loadAccess()]).then(([s, a]) => {
      if (n !== loads.current) return // уже идёт более новая загрузка
      setAccess(a)
      if (cloud && (a.marks || a.points || a.notes)) loadAuthors().then(x => { if (n === loads.current) setAuthors(x) }, () => {}); else setAuthors({})
      if (edits.current !== before) return
      // Открытую карточку, в которой ничего не вводили, обновляем: иначе следующее нажатие
      // записало бы старую заметку поверх той, что успел оставить другой редактор
      const old = stRef.current
      setDraft(c => {
        if (!c || c.isNew) return c
        const id = c.place.id, was = old.custom.find(x => x.id === id), now = s.custom.find(x => x.id === id)
        return {
          ...c,
          mark: sameText(c.mark, old.marks[id]) ? s.marks[id] ?? { s: 0, at: 0 } : { ...c.mark, s: s.marks[id]?.s ?? 0 },
          place: now && samePlace(c.place, was) ? now : c.place,
        }
      })
      apply(s)
    }).catch(e => say('Не удалось загрузить отметки: ' + errText(e)))
  }, [apply])

  // Запросы на доступ: администратору приходят сами, пока сайт открыт
  const known = useRef<Set<string> | null>(null)
  const refreshUsers = useCallback(async () => {
    try {
      const list = await listUsers()
      const now = list.filter(u => u.state === 'asked')
      const fresh = now.filter(u => !known.current?.has(u.user_id))
      if (fresh.length) say(fresh.length === 1 ? `Запрос на доступ: ${fresh[0].name || fresh[0].email}` : `Новых запросов на доступ: ${fresh.length}`)
      known.current = new Set(now.map(u => u.user_id))
      setUsers(list); setUsersErr('')
    } catch (e) { setUsersErr(errText(e)) }
  }, [])
  useEffect(() => {
    if (!access.admin) { setUsers(null); setPanel(false); known.current = null; return }
    const tick = () => { if (!document.hidden) refreshUsers() }
    tick()
    const t = setInterval(tick, 60_000)
    addEventListener('focus', tick)
    return () => { clearInterval(t); removeEventListener('focus', tick) }
  }, [access.admin, refreshUsers])

  // Данные выбранного района. Ответ по району, с которого уже ушли, не нужен
  useEffect(() => {
    let live = true
    document.title = `Карта обхода: ${district.n} район Санкт-Петербурга`
    loadShape(district.id).then(s => { if (live) setShape(s) }, () => { if (live) setShape('failed') })
    fetch(`${import.meta.env.BASE_URL}data/${district.id}/places.json`)
      .then(r => { if (!r.ok) throw new Error('network ' + r.status); return r.json() as Promise<{ at: string; places: Place[] }> })
      .then(d => { if (live) { setOsm(d.places); setMeta(new Date(d.at).toLocaleDateString('ru-RU')) } })
      .catch(e => { if (live) say(`${district.n} район не загрузился: ${errText(e)}`) })
    return () => { live = false }
  }, [district])

  useEffect(() => {
    fetch(import.meta.env.BASE_URL + 'data/index.json').then(r => (r.ok ? r.json() : null)).then(setIndex).catch(() => {})
    reload()
    googleEnabled().then(setGoogle).catch(() => setGoogle(false))
    if (loginError) say('Войти не получилось: ' + errText(new Error(loginError)))
    // Первое событие говорит, кто вошёл: отметки уже загружаются. Заново берём их, только если человек сменился
    let user: string | null | undefined
    const off = onSession(s => {
      const now = s?.user.id ?? null
      if (user !== undefined && user !== now) reload()
      user = now
      setSession(s)
    })
    const onFocus = () => { if (cloud) reload() }
    addEventListener('focus', onFocus)
    return () => { off(); removeEventListener('focus', onFocus) }
  }, [reload])

  // Строк с фильтрами бывает одна или две: список и сообщения начинаются под ними
  const topRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = topRef.current!, set = () => el.parentElement!.style.setProperty('--top', el.offsetHeight + 'px')
    const o = new ResizeObserver(set)
    o.observe(el); set()
    return () => o.disconnect()
  }, [])

  const all = useMemo(() => [...osm, ...st.custom.filter(p => (p.district ?? HOME) === district.id && !isBlankHouse(p, st.marks[p.id]))], [osm, st, district])
  const statusOf = useCallback((p: Place): Status => st.marks[p.id]?.s ?? 0, [st.marks])
  const text = q.trim()
  const fits = useCallback((p: Place) => !text || matches(text, p.name, p.addr, p.area, st.marks[p.id]?.note, st.marks[p.id]?.contact), [text, st.marks])
  const passes = useCallback((p: Place) => (!late || isOverdue(st.marks[p.id])) && (!statusF.length || statusF.includes(statusOf(p))), [late, statusF, st.marks, statusOf])
  const found = useMemo(() => all.filter(p => passes(p) && fits(p)), [all, passes, fits])
  // Поиск по всему городу: сначала открытый район, внутри него и дальше сначала совпадения в названии
  const city = useCity(!!text || !!letter)
  const cityFound = useMemo((): CityPlace[] => {
    if (!text) return []
    const own = st.custom.filter(p => (p.district ?? HOME) !== district.id && !isBlankHouse(p, st.marks[p.id])).map(p => ({ ...p, district: p.district ?? HOME }))
    const rest = Array.isArray(city) ? city.filter(p => p.district !== district.id) : []
    const rank = (p: CityPlace) => (p.district === district.id ? 0 : 2) + (matches(text, p.name) ? 0 : 1)
    return [...all.map(p => ({ ...p, district: district.id })), ...rest, ...own].filter(fits)
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'ru', { numeric: true }))
  }, [text, city, all, st, district, fits])
  const shown = useMemo(() => found.filter(p => kindF.includes(p.kind)), [found, kindF])
  const kinds = useMemo(() => KINDS.filter(k => k === 'ЖК' || k === 'УК' || all.some(p => p.kind === k)), [all])
  // Удалили последнюю свою точку: её фильтра больше нет, показываем всё
  const listKind = kindSel && kinds.includes(kindSel) ? kindSel : null
  const listed = useMemo(() => found
    .filter(p => !listKind || p.kind === listKind)
    .sort((a, b) => statusOf(b) - statusOf(a) || a.name.localeCompare(b.name, 'ru', { numeric: true }) || a.addr.localeCompare(b.addr, 'ru', { numeric: true })),
  [found, listKind, statusOf])
  const elsewhere = useMemo(() => cityFound.filter(p => p.district !== district.id && passes(p) && (!listKind || p.kind === listKind)), [cityFound, district, passes, listKind])
  const byArea = useMemo(() => {
    const g: Record<string, Place[]> = {}
    for (const p of listed) (g[p.area] ??= []).push(p)
    return Object.entries(g).sort(([a], [b]) => a.localeCompare(b, 'ru'))
  }, [listed])
  const nearest = useMemo(() => me && listed.map(p => ({ p, m: meters(me, [p.lat, p.lon]) })).sort((a, b) => a.m - b.m), [listed, me])
  const byDistrict = useMemo(() => index && countByDistrict(index, st), [index, st])
  const overdue = useMemo(() => all.filter(p => isOverdue(st.marks[p.id])).length, [all, st.marks])
  const counts = useMemo(() => STATUSES.map((_, i) => all.filter(p => statusOf(p) === i).length), [all, statusOf])

  const onLive = useCallback(() => setStage(s => (s === 'ready' ? s : 'live')), [])
  const onReady = useCallback(() => setStage('ready'), [])
  // Карта готова: повторяем на ней нажатие, сделанное по картинке
  useEffect(() => {
    if (stage !== 'ready' || !tap) return
    setTap(null)
    const el = document.elementsFromPoint(...tap).find(x => x.matches('canvas, .locate, .locate *') && !x.closest('.preview'))
    const at = { clientX: tap[0], clientY: tap[1], bubbles: true, cancelable: true, view: window, detail: 1 }
    for (const type of ['mousedown', 'mouseup', 'click']) el?.dispatchEvent(new MouseEvent(type, at))
  }, [stage, tap])

  /** Введённое в открытой карточке ещё не сохранено */
  function dirty() {
    if (!draft || !canEdit) return false
    if (draft.isNew) return !!(draft.place.name.trim() || draft.place.addr.trim() || draft.mark.note || draft.mark.contact)
    const old = st.custom.find(x => x.id === draft.place.id)
    return !sameText(draft.mark, st.marks[draft.place.id]) ||
      (!!old && !samePlace(old, draft.place))
  }
  const leave = async () => !dirty() || confirmBox({ title: 'Закрыть без сохранения?', text: 'Введённый текст пропадёт.', yes: 'Закрыть', danger: true })
  async function close() { if (await leave()) setDraft(null) }
  /** Список по расстоянию. Место нужно один раз и остаётся в браузере */
  function near() {
    if (me) { setMe(null); return }
    if (!navigator.geolocation) { say('Браузер не умеет определять местоположение'); return }
    setSeeking(true)
    navigator.geolocation.getCurrentPosition(
      ({ coords: c }) => { setSeeking(false); setMe([c.latitude, c.longitude]) },
      e => { setSeeking(false); say(e.code === 1 ? 'Нет доступа к местоположению. Нажмите кнопку с прицелом на карте, она подскажет, как включить' : 'Не удалось определить местоположение, попробуйте ещё раз') },
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 })
  }
  async function openHouse(h: { id: string; addr: string; lat: number; lon: number }) {
    if (h.id === draft?.place.id) return
    if (all.some(p => p.id === h.id)) { open(h.id); return }
    if (!shape || shape === 'failed' || !await leave()) return
    const saved = st.custom.find(p => p.id === h.id)
    setDraft({ place: saved ?? { id: h.id, name: h.addr || 'Дом без адреса', kind: 'Дом', lat: h.lat, lon: h.lon, addr: '', area: areaOf(shape, h.lat, h.lon) ?? 'Вне района', district: district.id }, mark: st.marks[h.id] ?? { s: 0, at: 0 }, isNew: false })
  }
  async function open(id: string | null) {
    if (id && id === draft?.place.id) return
    if (!await leave()) return
    if (!id) { setDraft(null); return }
    const place = all.find(p => p.id === id)
    if (place) setDraft({ place: { ...place }, mark: st.marks[id] ?? { s: 0, at: 0 }, isNew: false })
  }
  async function choose(id: string) {
    const next = DISTRICTS.find(x => x.id === id)
    if (next && next !== district && await leave()) moveTo(next)
  }
  function moveTo(next: District) {
    // Всё от прошлого района убираем сразу, чтобы его точки не мелькнули на новой карте
    setDraft(null); setFly(null); setAdding(false); setOsm([]); setMeta(''); setLate(false); setShape(null); setStage('picture'); setTap(null)
    setDistrict(next); rememberDistrict(next.id)
  }
  /** Объект, найденный поиском: если он в другом районе, сначала открываем этот район */
  async function openFound(p: CityPlace) {
    const next = DISTRICTS.find(x => x.id === p.district)
    if (!next || !await leave()) return
    if (next !== district) moveTo(next)
    setQ('')
    // Фильтры, под которые он не подходит, снимаем: иначе карточка есть, а точки на карте нет
    if (statusF.length && !statusF.includes(statusOf(p))) setStatusF([])
    if (late && !isOverdue(st.marks[p.id])) setLate(false)
    if (!kindF.includes(p.kind)) setKindF([...kindF, p.kind])
    setDraft({ place: st.custom.find(x => x.id === p.id) ?? p, mark: st.marks[p.id] ?? { s: 0, at: 0 }, isNew: false })
    setFly([p.lat, p.lon])
  }
  function addAt(lat: number, lon: number) {
    if (!shape || shape === 'failed') return
    setAdding(false)
    setDraft({ place: { id: 'c' + Date.now().toString(36), name: '', kind: 'Точка', lat, lon, addr: '', area: areaOf(shape, lat, lon) ?? 'Вне района', custom: true, district: district.id }, mark: { s: 0, at: 0 }, isNew: true })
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
  function store(d: Draft, s: Status, at = Date.now()) {
    const id = d.place.id
    const place = { ...d.place, name: d.place.name.trim() || 'Без названия' }
    const mark: Mark = { ...d.mark, s, at }
    const text = !sameText(mark, stRef.current.marks[id])
    const keep = place.custom || place.kind === 'Дом' // ЖК и УК есть в выгрузке OSM, остальное храним сами
    return commit(id,
      x => ({ marks: { ...x.marks, [id]: mark }, custom: keep ? [...x.custom.filter(c => c.id !== id), place] : x.custom }),
      next => saveMark(next, id, mark, keep ? place : undefined, text).then(() => { if (myName) setAuthors(a => ({ ...a, [id]: myName })) }))
  }
  /** Статус сохраняется сразу по нажатию. У новой точки сначала нужны название и «Сохранить» */
  async function pick(s: Status) {
    if (!draft || draft.mark.s === s) return
    const d = draft, id = d.place.id
    const set = (v: Status, at: number) => setDraft(c => (c?.place.id === id ? { ...c, mark: { ...c.mark, s: v, at } } : c))
    set(s, d.isNew ? 0 : Date.now())
    if (d.isNew) return
    if (await store(d, s)) say(`${STATUSES[s].name}: сохранено`, async () => {
      setToast(null)
      const place = d.place.custom ? stRef.current.custom.find(x => x.id === id) : d.place
      if (!place) return // точку уже удалили
      if (!await store({ place, mark: stRef.current.marks[id] ?? { s: 0, at: 0 }, isNew: false }, d.mark.s, d.mark.at)) return // прежняя дата: от неё считается «Пора напомнить»
      set(d.mark.s, d.mark.at)
      say(`Вернули: ${STATUSES[d.mark.s].name}`)
    })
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
  /** Письмо ушло: ставим «Написали» и запоминаем адрес. «Расклеено» не трогаем: письмо этого не отменяет */
  async function sent(place: Place, l: Letter) {
    setLetter(null)
    const id = place.id, old = stRef.current.marks[id] ?? { s: 0, at: 0 }, s: Status = old.s === 3 ? 3 : 1
    const own = stRef.current.custom.find(x => x.id === id)
    const ok = (!place.custom || !!own) && await store({ place: own ?? place, mark: { ...old, contact: withEmail(old.contact, l.to) }, isNew: false }, s)
    if (!ok) { say('Письмо отправлено, но отметка не сохранилась: поставьте «Написали» сами'); return }
    // Недописанное в карточке остаётся
    setDraft(c => (c?.place.id === id ? { ...c, mark: { ...c.mark, s, at: Date.now(), contact: withEmail(c.mark.contact, l.to) } } : c))
    say('Письмо отправлено')
  }
  async function remove() {
    if (!draft) return
    const id = draft.place.id, own = draft.place.custom, name = st.custom.find(x => x.id === id)?.name ?? draft.place.name
    if (!await confirmBox(own
      ? { title: `Удалить точку «${name}»?`, text: 'Вместе с ней удалятся статус, контакт, заметка и фото. Вернуть их не получится.', yes: 'Удалить', danger: true }
      : { title: `Сбросить отметку «${name}»?`, text: 'Статус станет «Не были», контакт, заметка и фото сотрутся. Вернуть их не получится.', yes: 'Сбросить', danger: true })) return
    const ok = await commit(id, x => {
      const marks = { ...x.marks }; delete marks[id]
      return { marks, custom: x.custom.filter(c => c.id !== id) }
    }, next => removeMark(next, id))
    if (!ok) return
    if (access.photos && access.marks) listPhotos(id).then(l => removePhoto(...l.map(p => p.path))).catch(() => {})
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
      if (!await confirmBox({ title: `Загрузить отметок: ${Object.keys(j.marks).length}?`, text: 'Если объект уже отмечен, его отметка заменится на ту, что в файле.', yes: 'Загрузить' })) return
      const next: State = { marks: { ...st.marks, ...j.marks }, custom: [...st.custom.filter(x => !j.custom?.some(y => y.id === x.id)), ...(j.custom ?? [])] }
      apply(next)
      for (const [id, m] of Object.entries(j.marks)) await saveMark(next, id, m, j.custom?.find(c => c.id === id))
      say('Импорт выполнен')
    } catch (e) { say('Не удалось прочитать файл: ' + ((e as Error).message ?? e)) }
  }

  async function leaveAccount() {
    if (await confirmBox({ title: 'Выйти из аккаунта?', text: 'Чтобы снова ставить отметки, нужно будет войти.', yes: 'Выйти' })) signOut()
  }
  async function ask() {
    try { await requestAccess(); say('Запрос отправлен') } catch (e) { say('Не получилось: ' + errText(e)) }
    reload()
  }
  const login = (send: () => Promise<void>, ok = '') => send().then(() => { if (ok) say(ok) }, e => say('Войти не получилось: ' + errText(e)))
  const role = access.admin ? 'Администратор' : canEdit ? 'Редактор' : 'Зритель'

  useLayer(menu, () => setMenu(false))
  useLayer(summary, () => setSummary(false))
  useLayer(panel && access.admin, () => setPanel(false))
  useLayer(adding, () => setAdding(false))
  useLayer(!!draft, close)
  // Кому с этой почтой уже писали: смотрим по всему городу
  const before = letter && (Array.isArray(city) ? (to: string) => writtenBefore(to, letter.place.id, [...city, ...st.custom], st.marks) : city)

  const d = draft
  const setPlace = (p: Partial<Place>) => d && setDraft({ ...d, place: { ...d.place, ...p } })
  const busy = !!d && pending.includes(d.place.id)
  const setMark = (m: Partial<Mark>) => d && setDraft({ ...d, mark: { ...d.mark, ...m } })

  return (
    <div className={'app' + (view === 'list' ? ' is-list' : '')}>
      <Suspense fallback={null}>{shape === 'failed' ? <MapFailed /> : shape && engine && <MapView key={district.id} district={district} shape={shape} places={shown} statusOf={statusOf} selected={d?.place.id ?? null} adding={adding}
        onSelect={open} onAdd={addAt} onHouse={openHouse} flyTo={fly} say={say}
        onLive={onLive} onReady={onReady} />}</Suspense>
      {shape !== 'failed' && <div onClick={e => setTap([e.clientX, e.clientY])}>
        <Presence>{stage !== 'ready' && <Preview key={district.id} district={district} places={shown} statusOf={statusOf} live={stage === 'live'} />}</Presence>
      </div>}

      <div className="top" ref={topRef}>
        <div className="card search" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setTyping(false) }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
          <input type="search" placeholder="ЖК, УК, своя точка" value={q} aria-label="Поиск по всему городу" enterKeyHint="search"
            onFocus={() => setTyping(true)} onChange={e => { setQ(e.target.value); setTyping(true) }}
            onKeyDown={e => {
              if (e.key === 'Escape') { if (typing && text) e.stopPropagation(); setTyping(false) } // закрывает только подсказки
              if (e.key !== 'Enter' || e.nativeEvent.isComposing) return
              if (view === 'map' && typing && cityFound.length) { setTyping(false); openFound(cityFound[0]) }
              e.currentTarget.blur() // на телефоне убирает клавиатуру
            }} />
          <Presence>{view === 'map' && typing && text && <SearchResults found={cityFound} city={city} statusOf={statusOf} onPick={p => { setTyping(false); (document.activeElement as HTMLElement | null)?.blur(); openFound(p) }} />}</Presence>
          <button className="icon" aria-label={asked ? `Меню, запросов на доступ: ${asked}` : 'Меню'} aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
            {asked > 0 && <em className="badge">{asked}</em>}
          </button>
        </div>
        <div className="chips">
          <DistrictPicker value={district} counts={byDistrict} onPick={choose} onSummary={() => setSummary(true)} />
          {STATUSES.map((s, i) => (
            <button key={i} className="chip" aria-pressed={statusF.includes(i as Status)} onClick={() => setStatusF(f => toggle(f, i as Status))}>
              <i style={{ background: s.color }} />{s.name}<b>{counts[i]}</b>
            </button>
          ))}
          {(overdue > 0 || late) && <button className="chip" aria-pressed={late} title="Написали больше недели назад, ответа нет" onClick={() => setLate(!late)}>Пора напомнить<b>{overdue}</b></button>}
        </div>
        <Presence>{view === 'list' && (
          <div className="chips" role="group" aria-label="Тип объекта">
            {[null, ...kinds].map(k => (
              <button key={k ?? 'all'} className="chip" aria-pressed={listKind === k} onClick={() => setKindSel(k)}>
                {k === null ? 'Все' : KIND_NAMES[k]}{k && <b>{found.filter(p => p.kind === k).length}</b>}
              </button>
            ))}
            <button className="chip near" aria-pressed={!!me} disabled={seeking} onClick={near}>{seeking ? 'Ищу вас…' : 'Ближайшие'}</button>
          </div>
        )}</Presence>
      </div>

      <Presence>{view === 'list' && (
        <section className="list">
          <div className="list-in">
            {!listed.length && !elsewhere.length && <p className="empty">{text && !city ? 'Ищу по всему городу…' : all.length ? 'Ничего не найдено' : meta ? 'В этом районе пока нет объектов' : 'Объекты ещё не загружены'}</p>}
            {(nearest ? [['Сначала ближайшие', nearest.map(x => x.p)] as const] : byArea).map(([area, ps]) => (
              <div key={area}>
                <h2>{area}<span>{ps.length}</span></h2>
                {ps.map((p, i) => {
                  const m = st.marks[p.id]
                  return (
                    <button key={p.id} className="item" onClick={() => open(p.id)}>
                      <i style={{ background: STATUSES[statusOf(p)].color }} />
                      <span>
                        <b>{p.name}</b>
                        <small>{p.kind}{p.addr && ' · ' + p.addr}{m?.at ? ' · ' + fmt(m.at) : ''}</small>
                        {isOverdue(m) && <small className="late">Ответа нет {daysSince(m.at)} дн.</small>}
                        {m?.note && <small className="note">{m.note}</small>}
                      </span>
                      {nearest && <em>{fmtMeters(nearest[i].m)}</em>}
                    </button>
                  )
                })}
              </div>
            ))}
            {elsewhere.length > 0 && <div>
              <h2>В других районах<span>{elsewhere.length}</span></h2>
              {elsewhere.map(p => (
                <button key={p.id} className="item" onClick={() => openFound(p)}>
                  <i style={{ background: STATUSES[statusOf(p)].color }} />
                  <span><b>{p.name}</b><small>{p.kind} · {districtName(p.district)} район · {p.addr || p.area}</small></span>
                </button>
              ))}
            </div>}
            {text && city === 'failed' && <p className="tip">Другие районы не загрузились. Проверьте интернет и начните поиск заново</p>}
          </div>
        </section>
      )}</Presence>

      <nav className="dock card">
        <div className={'tabs' + (view === 'list' ? ' second' : '')}>
          <button aria-pressed={view === 'map'} onClick={() => setView('map')}>Карта</button>
          <button aria-pressed={view === 'list'} onClick={() => { setView('list'); setAdding(false) }}>Список</button>
        </div>
        {access.points && <button className={'add' + (adding ? ' on' : '')} onClick={async () => { if (!await leave()) return; setAdding(!adding); setView('map'); setDraft(null) }}>{adding ? 'Отмена' : '+ Точка'}</button>}
      </nav>
      <Presence>{adding && <div className="hint">Нажмите на карте, где находится объект</div>}</Presence>
      <Presence>{toast && <div className="toast" role="status">{toast.text}{toast.undo && <button className="link" onClick={toast.undo}>Отменить</button>}</div>}</Presence>
      <Presence>{menu && (
        <div className="sheet-wrap modal" onClick={e => e.target === e.currentTarget && setMenu(false)}>
          <div className="sheet card menu">
            <div className="grip" />
            <div className="head"><h2>Настройки</h2><button type="button" className="icon" aria-label="Закрыть" onClick={() => setMenu(false)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button></div>
            <p className="label">Показывать на карте</p>
            <div className="kinds">{kinds.map(k => (
              <button key={k} className="chip" aria-pressed={kindF.includes(k)} onClick={() => setKindF(f => toggle(f, k))}>{KIND_NAMES[k]}</button>
            ))}</div>
            {cloud && (session
              ? <div className="login">
                  <p className="who"><b>{role}</b> · {session.user.email} <button className="link" onClick={leaveAccount}>Выйти</button></p>
                  {access.admin && <button className="primary" onClick={() => { setMenu(false); setPanel(true); refreshUsers() }}>Доступ{asked > 0 && ` · запросов: ${asked}`}</button>}
                  {!canEdit && (access.state === 'asked' ? <p className="tip">Запрос на права отправлен. Когда администратор его примет, здесь появятся кнопки для отметок.</p>
                    : access.state === 'declined' ? <p className="tip">Запрос на права отклонён. Карту можно смотреть.</p>
                    : <button className="primary" onClick={ask}>Запросить права редактора</button>)}
                </div>
              : <div className="login">
                  <p className="label">Вход. Смотреть карту можно и без него</p>
                  {google && <><button className="primary" onClick={() => login(signInGoogle)}>Войти через Google</button><p className="tip">После входа можно запросить права редактора.</p></>}
                  {/* Запасной вход владельца: только если Google выключен или недоступен */}
                  {google === false && <form className="login" onSubmit={e => { e.preventDefault(); login(() => signIn(email), 'Ссылка для входа отправлена на почту') }}>
                    <input type="email" required placeholder="Почта" value={email} onChange={e => setEmail(e.target.value)} autoComplete="email" aria-label="Почта" />
                    <button type="submit">Прислать ссылку</button>
                  </form>}
                </div>)}
            {!cloud && <>
              <p className="label">Отметки хранятся в этом браузере</p>
              <div className="row2"><button onClick={exportJson}>Экспорт</button><button onClick={() => fileRef.current?.click()}>Импорт</button></div>
              <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={e => { const f = e.target.files?.[0]; if (f) importJson(f); e.target.value = '' }} />
            </>}
            <p className="foot">{district.n} район · объектов: {all.length}{meta && ` · данные OSM от ${meta}`}</p>
          </div>
        </div>
      )}</Presence>

      <Presence>{summary && <Summary counts={byDistrict} onClose={() => setSummary(false)} onPick={id => { setSummary(false); choose(id) }} />}</Presence>
      <Presence>{panel && access.admin && <AccessPanel users={users} error={usersErr} refresh={refreshUsers} onClose={() => setPanel(false)} say={say} />}</Presence>

      <Presence>{d && (
        <div key={view} className={'sheet-wrap' + (view === 'list' ? ' modal' : '')} onClick={e => e.target === e.currentTarget && close()}>
          <form className="sheet card" onSubmit={e => { e.preventDefault(); save() }}>
            <div className="grip" />
            <div className="head">
              <div>
                <p className="kind">{d.place.kind} · {d.place.area}</p>
                <h2>{d.isNew ? 'Новая точка' : d.place.name}</h2>
                {(d.place.addr || d.mark.at > 0) && <p className="sub">{d.place.addr}{d.place.addr && d.mark.at ? ' · ' : ''}{d.mark.at ? 'обновлено ' + fmt(d.mark.at) + (authors[d.place.id] ? ', ' + authors[d.place.id] : '') : ''}</p>}
                {(d.place.tel || d.place.web) && <p className="sub reach">{d.place.tel?.split('; ').map(t => <a key={t} href={'tel:' + t.replace(/[^+\d]/g, '')}>{t}</a>)}{d.place.web && <a href={d.place.web} target="_blank" rel="noopener noreferrer">Сайт</a>}</p>}
                {d.place.email && <p className="sub reach"><a href={'mailto:' + d.place.email}>{d.place.email}</a>{d.place.by && <span>{d.place.by}</span>}</p>}
              </div>
              <button type="button" className="icon" aria-label="Закрыть" onClick={close}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
              </button>
            </div>
            <fieldset disabled={!canEdit}>
              {d.place.custom && <>
                <label>Название<input value={d.place.name} autoFocus={d.isNew} disabled={!access.points} onChange={e => setPlace({ name: e.target.value })} placeholder="Доска у дома 5, ЖК «…», УК «…»" /></label>
                <div className="row2">
                  <label>Тип<select value={d.place.kind} disabled={!access.points} onChange={e => setPlace({ kind: e.target.value as Kind })}>{KINDS.filter(k => k !== 'Дом').map(k => <option key={k}>{k}</option>)}</select></label>
                  <label>Адрес<input value={d.place.addr} disabled={!access.points} onChange={e => setPlace({ addr: e.target.value })} /></label>
                </div>
              </>}
              <div className="status">
                {STATUSES.map((s, i) => (
                  <button type="button" key={i} aria-pressed={d.mark.s === i} disabled={busy || !access.marks} onClick={() => pick(i as Status)} style={{ ['--c' as string]: s.color }}>
                    <i />{s.name}
                  </button>
                ))}
              </div>
              {access.notes && <label>Контакт<input value={d.mark.contact ?? ''} onChange={e => setMark({ contact: e.target.value })} placeholder="Телефон, имя, ссылка на чат" /></label>}
              {access.notes && <label>Заметка<textarea value={d.mark.note ?? ''} onChange={e => setMark({ note: e.target.value })} placeholder="Что ответили, сколько плакатов, когда повторить" /></label>}
            </fieldset>
            {access.photos && !d.isNew && <Photos key={d.place.id} id={d.place.id} canAdd={access.marks} say={say} />}
            <div className="act">
              {session?.user.email && access.notes && access.marks && !d.isNew && <button type="button" disabled={busy} onClick={() => setLetter({ place: d.place, first: letterFor(d.place, d.mark.contact, myName) })}>Отправить письмо</button>}
              {(access.notes || (d.place.custom && access.points)) && <button type="submit" className="primary" disabled={busy}>{busy ? 'Сохраняю…' : 'Сохранить'}</button>}
              {!d.isNew && <a className="btn" href={`https://yandex.ru/maps/?rtext=~${d.place.lat},${d.place.lon}&rtt=mt`} target="_blank" rel="noopener noreferrer">Маршрут</a>}
              {view === 'list' && <button type="button" onClick={() => { setView('map'); setFly([d.place.lat, d.place.lon]) }}>На карте</button>}
              {(d.place.custom ? access.points : access.marks) && !d.isNew && (d.place.custom || st.marks[d.place.id]) &&
                <button type="button" className="danger" disabled={busy} onClick={remove}>{d.place.custom ? 'Удалить' : 'Сбросить'}</button>}
            </div>
            {!canEdit && <p className="ro">Только просмотр. Чтобы отмечать, {session ? 'запросите права' : 'войдите'} в меню.</p>}
          </form>
        </div>
      )}</Presence>
      {letter && session?.user.email && <LetterForm key={letter.place.id} name={letter.place.name} first={letter.first} email={session.user.email}
        google={!!session.user.app_metadata.providers?.includes('google')} before={before} onSent={l => sent(letter.place, l)} onClose={() => setLetter(null)} say={say} />}
      <ConfirmHost />
    </div>
  )
}
