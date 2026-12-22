// Запросы к OpenStreetMap через Overpass
const SERVERS = process.env.OVERPASS ? [process.env.OVERPASS] : [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
]

/** Серверы Overpass часто перегружены: обходим все по кругу с паузой, каждый раз дольше, а не долбим один. first: с какого начать */
const ROUNDS = 6, PAUSE = Number(process.env.OVERPASS_PAUSE ?? 15_000)
export async function overpass(query, first = 0) {
  let last
  for (let round = 0; round < ROUNDS; round++) {
    if (round) await new Promise(f => setTimeout(f, PAUSE * round))
    for (let i = 0; i < SERVERS.length; i++) {
      const url = SERVERS[(first + i) % SERVERS.length]
      try {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'sbr88-map (github.com/huksleva/sbr88-map)' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(300_000),
        })
        if (!r.ok) throw new Error(`${url} ${r.status}`)
        const j = await r.json()
        // Перегруженный сервер может отдать с кодом 200 обрывок (remark) или старую копию: так с карты пропадали ЖК
        if (j.remark) throw new Error(`${url} неполный ответ: ${j.remark}`)
        const age = (Date.now() - Date.parse(j.osm3s?.timestamp_osm_base)) / 864e5
        if (!(age < 7)) throw new Error(`${url} устаревшие данные: ${j.osm3s?.timestamp_osm_base}`)
        if (!j.elements?.length) throw new Error(`${url} пустой ответ`)
        return j.elements
      } catch (err) { last = err; console.warn(String(err)) }
    }
  }
  throw last
}
