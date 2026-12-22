import type * as GeoJSON from "geojson"
import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import type { GeoJSONSource, Map, MapMouseEvent } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { boundsOf, loadLayer, type District, type Shape } from './geo'
import { LocateHelp } from './LocateHelp'
import { locator, type LocateFail, type LocateState } from './locate'
import { Presence } from './Presence'
import { STATUSES, type Place, type Status } from './types'

// Vite кладёт воркер MapLibre отдельным файлом, указываем его явно
maplibregl.setWorkerUrl(workerUrl)

const C = {
  land: '#F1F3F6', outline: '#B8BEC9', water: '#D4E4F4', green: '#DCEBD5',
  road: '#FFFFFF', casing: '#D5D9E0', building: '#FFFFFF', bOutline: '#CDD2DB', label: '#6B7280', accent: '#1F3C88',
}
const HOUSE_ZOOM = 15 // с этого приближения дома можно нажимать
const FONT = ['Golos Text Variable']
const empty = { type: 'FeatureCollection', features: [] } as GeoJSON.FeatureCollection

const areasOf = (shape: Shape): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: shape.mo.map(a => ({ type: 'Feature', properties: { n: a.n }, geometry: { type: 'MultiPolygon', coordinates: a.p } })),
})
/** Подпись округа ставим одну, на самом большом его куске: у Кронштадта их пятнадцать, с фортами */
const namesOf = (shape: Shape): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: shape.mo.map(a => {
    const size = ([o]: typeof a.p[number]) => Math.abs(o.reduce((s, [x, y], i) => { const [p, q] = o[(i + 1) % o.length]; return s + x * q - p * y }, 0))
    return { type: 'Feature', properties: { n: a.n }, geometry: { type: 'Polygon', coordinates: a.p.reduce((m, p) => (size(p) > size(m) ? p : m)) } }
  }),
})
/** Всё вокруг района: закрывает белым реки, дороги и дома, которые выходят за границу */
const outsideOf = (shape: Shape): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: [
    [[[20, 55], [40, 55], [40, 65], [20, 65], [20, 55]], ...shape.p.map(p => p[0])],
    ...shape.p.flatMap(p => p.slice(1).map(hole => [hole])),
  ].map(coordinates => ({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates } })),
})

interface Props {
  district: District
  shape: Shape
  places: Place[]
  statusOf: (p: Place) => Status
  selected: string | null
  adding: boolean
  onSelect: (id: string | null) => void
  onAdd: (lat: number, lon: number) => void
  onHouse: (h: { id: string; addr: string; lat: number; lon: number }) => void
  flyTo: [number, number] | null
  say: (text: string) => void
  onLive: () => void // карта создана и уже слушает жесты
  onReady: () => void // район нарисован
}

/**
 * Карта без подложки города, как в Герцен-навигаторе: белый фон, только выбранный район,
 * собственные слои из OpenStreetMap (public/data). Тайлы не нужны, камера ограничена районом.
 * Другой район = новая карта: App меняет key.
 */
export function MapView({ district, shape, places, statusOf, selected, adding, onSelect, onAdd, onHouse, flyTo, say, onLive, onReady }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<Map | null>(null)
  const loc = useRef<ReturnType<typeof locator> | null>(null)
  const [locState, setLocState] = useState<LocateState>('off')
  const [help, setHelp] = useState<'denied' | 'system' | null>(null)
  const cb = useRef({ onSelect, onAdd, onHouse, adding, say, flyTo, onLive, onReady })
  cb.current = { onSelect, onAdd, onHouse, adding, say, flyTo, onLive, onReady }

  useEffect(() => {
    const [[s, w], [n, e]] = boundsOf(shape)
    const top = (document.querySelector<HTMLElement>('.top')?.offsetHeight ?? 84) + 16
    const areas = areasOf(shape)
    const m = new maplibregl.Map({
      container: box.current!,
      bounds: [w, s, e, n],
      fitBoundsOptions: { padding: { top, bottom: 80, left: 16, right: 16 } },
      maxBounds: [w - 0.35, s - 0.3, e + 0.35, n + 0.3],
      minZoom: 8, maxZoom: 19,
      attributionControl: { compact: true, customAttribution: '© участники OpenStreetMap' },
      dragRotate: false, pitchWithRotate: false,
      style: {
        version: 8,
        // Без glyphs подписи рисует сам браузер шрифтом сайта: дома и точки ждали бы чужой сервер шрифтов
        sources: {
          areas: { type: 'geojson', data: areas },
          outside: { type: 'geojson', data: outsideOf(shape) },
          names: { type: 'geojson', data: namesOf(shape) }, // отдельно от заливки, чтобы район не ждал подписей
          base: { type: 'geojson', data: empty },
          buildings: { type: 'geojson', data: empty, promoteId: 'id' },
          places: { type: 'geojson', data: empty, promoteId: 'id', cluster: true, clusterMaxZoom: 11, clusterRadius: 30,
            clusterProperties: { done: ['+', ['case', ['==', ['get', 's'], 3], 1, 0]], work: ['+', ['case', ['in', ['get', 's'], ['literal', [1, 2]]], 1, 0]] } },
          zk: { type: 'geojson', data: empty, promoteId: 'id' },
          me: { type: 'geojson', data: empty },
        },
        layers: [
          { id: 'bg', type: 'background', paint: { 'background-color': '#FFFFFF' } },
          { id: 'land', type: 'fill', source: 'areas', paint: { 'fill-color': C.land } },
          { id: 'green', type: 'fill', source: 'base', filter: ['==', ['get', 'k'], 'green'], paint: { 'fill-color': C.green } },
          { id: 'water', type: 'fill', source: 'base', filter: ['==', ['get', 'k'], 'water'], paint: { 'fill-color': C.water } },
          { id: 'casing', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'road'], layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': C.casing, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 10, ['match', ['get', 'c'], 1, 2.5, 2, 1.5, 0.5], 18, ['match', ['get', 'c'], 1, 28, 2, 22, 3, 14, 8]] } },
          { id: 'road', type: 'line', source: 'base', filter: ['==', ['get', 'k'], 'road'], layout: { 'line-cap': 'round', 'line-join': 'round' },
            paint: { 'line-color': C.road, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 11, ['match', ['get', 'c'], 1, 2, 2, 1.2, 0.3], 18, ['match', ['get', 'c'], 1, 24, 2, 19, 3, 12, 6]] } },
          { id: 'zk-fill', type: 'fill', source: 'zk',
            paint: { 'fill-color': ['match', ['coalesce', ['feature-state', 's'], 0], 1, STATUSES[1].color, 2, STATUSES[2].color, 3, STATUSES[3].color, C.accent], 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.22, 16, 0.12] } },
          { id: 'zk-line', type: 'line', source: 'zk',
            paint: { 'line-color': ['match', ['coalesce', ['feature-state', 's'], 0], 1, STATUSES[1].color, 2, STATUSES[2].color, 3, STATUSES[3].color, C.accent], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 16, 2], 'line-opacity': 0.7 } },
          { id: 'buildings', type: 'fill', source: 'buildings', minzoom: 12, paint: { 'fill-color': ['match', ['coalesce', ['feature-state', 's'], 0], 1, '#FCE9AE', 2, '#F8C9C7', 3, '#BFE3CD', C.building], 'fill-outline-color': C.bOutline } },
          { id: 'house-sel', type: 'line', source: 'buildings', minzoom: 12, paint: { 'line-color': C.accent, 'line-width': ['case', ['boolean', ['feature-state', 'sel'], false], 3, 0] } },
          { id: 'outside', type: 'fill', source: 'outside', paint: { 'fill-color': '#FFFFFF' } },
          { id: 'house-label', type: 'symbol', source: 'buildings', minzoom: 16, filter: ['has', 'n'],
            layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11 },
            paint: { 'text-color': C.label, 'text-halo-color': '#fff', 'text-halo-width': 1 } },
          { id: 'area-line', type: 'line', source: 'areas', paint: { 'line-color': C.outline, 'line-width': 1.2 } },
          { id: 'road-label', type: 'symbol', source: 'base', minzoom: 14.5, filter: ['all', ['==', ['get', 'k'], 'road'], ['!=', ['get', 'n'], '']],
            layout: { 'symbol-placement': 'line', 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 11 },
            paint: { 'text-color': C.label, 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
          { id: 'area-label', type: 'symbol', source: 'names', maxzoom: 13.5,
            layout: { 'text-field': ['get', 'n'], 'text-font': FONT, 'text-size': 13, 'text-max-width': 8 },
            paint: { 'text-color': '#9AA1AD', 'text-halo-color': C.land, 'text-halo-width': 2 } },
          { id: 'cluster', type: 'circle', source: 'places', filter: ['has', 'point_count'],
            paint: {
              'circle-color': ['case', ['>', ['get', 'done'], 0], '#E3F3E8', ['>', ['get', 'work'], 0], '#FFF4D1', '#FFFFFF'],
              'circle-stroke-color': ['case', ['>', ['get', 'done'], 0], STATUSES[3].color, ['>', ['get', 'work'], 0], STATUSES[1].color, '#AEB4BF'],
              'circle-stroke-width': 2,
              'circle-radius': ['step', ['get', 'point_count'], 14, 20, 18, 100, 23, 400, 28],
            } },
          { id: 'cluster-count', type: 'symbol', source: 'places', filter: ['has', 'point_count'],
            layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-font': FONT, 'text-size': 12, 'text-allow-overlap': true },
            paint: { 'text-color': '#111827' } },
          { id: 'place-halo', type: 'circle', source: 'places', filter: ['all', ['!', ['has', 'point_count']], ['==', ['get', 'sel'], 1]],
            paint: { 'circle-radius': 16, 'circle-color': C.accent, 'circle-opacity': 0.18 } },
          { id: 'place', type: 'circle', source: 'places', filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 6, 17, 10],
              'circle-color': ['match', ['get', 's'], 1, STATUSES[1].color, 2, STATUSES[2].color, 3, STATUSES[3].color, STATUSES[0].color],
              'circle-stroke-color': ['case', ['==', ['get', 'sel'], 1], C.accent, '#FFFFFF'],
              'circle-stroke-width': ['case', ['==', ['get', 'sel'], 1], 3, 2],
            } },
          { id: 'place-label', type: 'symbol', source: 'places', minzoom: 12.5, filter: ['!', ['has', 'point_count']],
            layout: { 'text-field': ['get', 'name'], 'text-font': FONT, 'text-size': 11, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 9, 'text-optional': true },
            paint: { 'text-color': '#111827', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } },
          { id: 'me-area', type: 'fill', source: 'me', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#1A73E8', 'fill-opacity': 0.14 } },
          { id: 'me', type: 'circle', source: 'me', filter: ['==', ['geometry-type'], 'Point'],
            paint: { 'circle-radius': 8, 'circle-color': '#1A73E8', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 } },
        ],
      },
    })
    map.current = m
    loc.current = locator(m, setLocState, (f: LocateFail) => {
      if (f === 'denied' || f === 'system') setHelp(f)
      else cb.current.say({
        dismissed: 'Доступ не выдан. Нажмите кнопку ещё раз и выберите «Разрешить»',
        signal: 'Не удалось определить местоположение, попробуйте ещё раз',
        far: `Вы далеко от ${district.gen} района`,
      }[f])
    })
    // Качаем сразу, не дожидаясь карты. Событие load для этого не годится: оно ждёт, пока нарисуется всё, что уже есть
    const ready = new Promise<void>(done => { m.once('style.load', () => done()) })
    const load = (src: string, file: string) => loadLayer(`${district.id}/${file}`).then(async d => { await ready; if (map.current === m) (m.getSource(src) as GeoJSONSource | undefined)?.setData(d as GeoJSON.GeoJSON) })
    // Дома видны только вблизи (слой с 12), поэтому и грузим их, когда карту приблизили. Не вышло: повторим при следующем движении
    let houses = false
    const loadHouses = () => {
      if (houses || (m.getZoom() < 11.5 && !cb.current.flyTo)) return // к найденному объекту камера ещё только летит
      houses = true
      load('buildings', 'buildings.json').catch(() => { houses = false })
    }
    // Картинку-заставку убираем, когда нарисовано всё или карту уже двигают
    const shown = () => { if (map.current === m) cb.current.onReady() }
    cb.current.onLive()
    m.once('movestart', shown)
    Promise.allSettled([load('zk', 'zk.json'), load('base', 'base.json')]).then(() => { if (map.current === m) { m.once('idle', shown); m.triggerRepaint() } })
    loadHouses()
    m.on('zoom', loadHouses); m.on('moveend', loadHouses)
    m.on('click', (ev: MapMouseEvent) => {
      const cl = m.queryRenderedFeatures(ev.point, { layers: ['cluster'] })[0]
      if (cl) {
        const src = m.getSource('places') as GeoJSONSource
        src.getClusterExpansionZoom(cl.properties.cluster_id as number).then(z => m.easeTo({ center: (cl.geometry as GeoJSON.Point).coordinates as [number, number], zoom: z + 0.3 }))
        return
      }
      const hit = m.queryRenderedFeatures(ev.point, { layers: ['place'] }).at(0)
      // Вблизи нажимают на дом, издалека на весь ЖК
      const house = !hit && !cb.current.adding && m.getZoom() >= HOUSE_ZOOM && m.queryRenderedFeatures(ev.point, { layers: ['buildings'] }).find(f => f.properties.id)
      if (house) { cb.current.onHouse({ id: String(house.properties.id), addr: String(house.properties.a ?? ''), lat: ev.lngLat.lat, lon: ev.lngLat.lng }); return }
      const zone = hit ?? m.queryRenderedFeatures(ev.point, { layers: ['zk-fill'] })[0]
      if (zone && !cb.current.adding) { cb.current.onSelect(String(zone.properties.id)); return }
      if (cb.current.adding) cb.current.onAdd(ev.lngLat.lat, ev.lngLat.lng)
      else cb.current.onSelect(null)
    })
    for (const l of ['place', 'cluster']) { m.on('mouseenter', l, () => (m.getCanvas().style.cursor = 'pointer')); m.on('mouseleave', l, () => (m.getCanvas().style.cursor = '')) }
    return () => { loc.current?.stop(); m.remove(); map.current = null }
  }, [district, shape])

  // Точки и их статусы
  useEffect(() => {
    const m = map.current
    if (!m) return
    const data: GeoJSON.FeatureCollection = {
      type: 'FeatureCollection',
      features: places.map(p => ({
        type: 'Feature', properties: { id: p.id, name: p.name, kind: p.kind, s: statusOf(p), sel: p.id === selected ? 1 : 0 },
        geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
      })),
    }
    const set = () => {
      (m.getSource('places') as GeoJSONSource | undefined)?.setData(data)
      for (const p of places) if (p.kind === 'ЖК') m.setFeatureState({ source: 'zk', id: p.id }, { s: statusOf(p) })
    }
    // Не isStyleLoaded(): он ложный, пока догружаются данные, и тогда точки терялись
    if (m.getSource('places')) set(); else m.once('style.load', set)
  }, [places, statusOf, selected])

  // Отмеченные дома закрашены по статусу, открытый обведён
  const houses = useRef<string[]>([])
  useEffect(() => {
    const m = map.current
    if (!m) return
    const set = () => {
      if (!m.getSource('buildings')) return
      for (const id of houses.current) m.removeFeatureState({ source: 'buildings', id })
      const marked = places.filter(p => p.kind === 'Дом')
      for (const p of marked) m.setFeatureState({ source: 'buildings', id: p.id }, { s: statusOf(p) })
      if (selected) m.setFeatureState({ source: 'buildings', id: selected }, { sel: true })
      houses.current = [...marked.map(p => p.id), ...(selected ? [selected] : [])]
    }
    if (m.getSource('buildings')) set(); else m.once('style.load', set)
  }, [places, statusOf, selected])

  // На телефоне низ занят карточкой: показываем объект над ней
  useEffect(() => { if (flyTo) map.current?.flyTo({ center: [flyTo[1], flyTo[0]], zoom: 16.5, duration: 600, offset: [0, innerWidth < 900 ? -innerHeight * 0.2 : 0] }) }, [flyTo])
  useEffect(() => { const c = map.current?.getCanvas(); if (c) c.style.cursor = adding ? 'crosshair' : '' }, [adding])

  const name = { off: 'Моё местоположение', wait: 'Ищу вас, нажмите, чтобы отменить', on: 'Вернуться к моему местоположению' }[locState]
  return <>
    <div className="map"><div ref={box} style={{ position: "absolute", inset: 0 }} /></div>
    <button className={'locate card ' + locState} aria-label={name} title={name} onClick={() => loc.current?.press()}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7" /><circle className="dot" cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /></svg>
    </button>
    <Presence>{help && <LocateHelp why={help} onClose={() => setHelp(null)} onRetry={() => { setHelp(null); loc.current?.press() }} />}</Presence>
  </>
}
