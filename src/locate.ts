import type * as GeoJSON from 'geojson'
import type { GeoJSONSource, Map } from 'maplibre-gl'

/** Почему не вышло: запрет (для сайта или в системе, не различить), точно запрет в системе, человек закрыл вопрос, нет сигнала, далеко */
export type LocateFail = 'denied' | 'system' | 'dismissed' | 'signal' | 'far'
export type LocateState = 'off' | 'wait' | 'on'

const permission = () => navigator.permissions?.query({ name: 'geolocation' }).then(p => p.state, () => null) ?? Promise.resolve(null)

function circle(lon: number, lat: number, r: number): GeoJSON.Polygon {
  const k = 111_320, c = Math.cos((lat * Math.PI) / 180), pts: [number, number][] = []
  for (let i = 0; i <= 48; i++) { const a = (i / 48) * 2 * Math.PI; pts.push([lon + (r * Math.cos(a)) / (k * c), lat + (r * Math.sin(a)) / k]) }
  return { type: 'Polygon', coordinates: [pts] }
}

/**
 * «Где я». Своя вместо GeolocateControl: тот при запрете молча гасит кнопку, и человек не понимает, что делать.
 * Координаты остаются в браузере, на сервер не уходят.
 */
export function locator(m: Map, onState: (s: LocateState) => void, onFail: (f: LocateFail) => void) {
  let watch: number | null = null
  let me: [number, number] | null = null
  const draw = (features: GeoJSON.Feature[]) => (m.getSource('me') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features })
  const go = () => me && m.easeTo({ center: me, zoom: Math.max(m.getZoom(), 16), duration: 600 })
  function stop() {
    if (watch !== null) navigator.geolocation.clearWatch(watch)
    watch = null; me = null
    draw([]); onState('off')
  }
  function start() {
    if (!navigator.geolocation) { onFail('system'); return }
    onState('wait')
    watch = navigator.geolocation.watchPosition(({ coords: { longitude: lon, latitude: lat, accuracy } }) => {
      if (watch === null) return
      const b = m.getMaxBounds()
      if (b && !b.contains([lon, lat])) { stop(); onFail('far'); return }
      const first = !me
      me = [lon, lat]
      draw([
        { type: 'Feature', properties: {}, geometry: circle(lon, lat, accuracy) },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: me } },
      ])
      if (first) { onState('on'); go() }
    }, async e => {
      if (watch === null || (me && e.code !== 1)) return // сигнал пропал ненадолго: оставляем последнее место
      stop()
      if (e.code !== 1) { onFail('signal'); return }
      // Chrome отвечает denied и тогда, когда сайту доступ разрешён, а запрещает Windows. Поэтому denied не значит «запрет для сайта»
      const p = await permission()
      onFail(p === 'granted' ? 'system' : p === 'prompt' ? 'dismissed' : 'denied')
    }, { enableHighAccuracy: true, timeout: 20_000, maximumAge: 10_000 })
  }
  return {
    /** Нажатие: найти, вернуть карту к себе, а если она уже там, выключить */
    press() {
      if (watch === null) return start()
      if (!me) return stop()
      const a = m.project(me), c = m.project(m.getCenter())
      if (Math.hypot(a.x - c.x, a.y - c.y) < 40) stop(); else go()
    },
    stop,
  }
}
