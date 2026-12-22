// Картинка для превью ссылки (public/og.png) и иконка для iPhone (public/apple-touch-icon.png).
// Запускать вручную, если меняется дизайн: npm run og. Нужны public/data (npm run data) и установленный Chrome (путь можно задать в CHROME).
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const CHROME = process.env.CHROME ?? (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : 'google-chrome')
const json = f => JSON.parse(readFileSync(f, 'utf8'))
const base = json('public/data/primorsky/base.json').features, zk = json('public/data/primorsky/zk.json').features, places = json('public/data/primorsky/places.json').places, areas = json('src/data/areas/primorsky.json').mo
const icon = readFileSync('public/favicon.svg', 'utf8')
const font = pathToFileURL(resolve('node_modules/@fontsource-variable/golos-text/files')).href

// Густонаселённая восточная часть района справа, слева место под текст
const W = 1200, H = 630, LON = 30.262, LAT = 60.012, X = 875, Y = 315, S = 7600
const pt = ([lon, lat]) => `${(X + (lon - LON) * S * Math.cos(LAT * Math.PI / 180)).toFixed(1)} ${(Y - (lat - LAT) * S).toFixed(1)}`
const line = (c, end = '') => 'M' + c.map(pt).join('L') + end
const poly = g => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).flat().map(r => line(r, 'Z')).join('')
const of = (k, c) => base.filter(f => f.properties.k === k && (!c || f.properties.c === c))
const roads = c => of('road', c).flatMap(f => f.geometry.type === 'LineString' ? [f.geometry.coordinates] : f.geometry.coordinates).map(r => line(r)).join('')
const land = areas.flatMap(a => a.p.flat()).map(r => line(r, 'Z')).join('')
const fill = k => of(k).filter(f => f.geometry.type.endsWith('Polygon')).map(f => poly(f.geometry)).join('')

const map = `<svg class="map" width="${W}" height="${H}" fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="${land}" fill="#F1F3F6"/><path d="${fill('green')}" fill="#DCEBD5" fill-rule="evenodd"/><path d="${fill('water')}" fill="#D4E4F4" fill-rule="evenodd"/>
${[[3, 2.6, 1.6], [2, 5, 3.6], [1, 7.5, 5.6]].map(([c, a, b]) => `<path d="${roads(c)}" stroke="#D5D9E0" stroke-width="${a}"/><path d="${roads(c)}" stroke="#fff" stroke-width="${b}"/>`).join('')}
<path d="${land}" stroke="#B8BEC9" stroke-width="2"/>
<path d="${zk.map(f => poly(f.geometry)).join('')}" fill="#1F3C88" fill-opacity=".25" stroke="#1F3C88" stroke-width="1.5"/>
${places.map(p => { const [x, y] = pt([p.lon, p.lat]).split(' '); return `<circle cx="${x}" cy="${y}" r="8" fill="#1F3C88" stroke="#fff" stroke-width="3"/>` }).join('')}</svg>`

const css = `@font-face{font-family:G;src:url(${font}/golos-text-cyrillic-wght-normal.woff2);font-weight:400 900}
*{margin:0;box-sizing:border-box}body{width:${W}px;height:${H}px;overflow:hidden;background:#fff;color:#111827;font-family:G,sans-serif;position:relative}
.map{position:absolute;inset:0}.fade{position:absolute;inset:0;background:linear-gradient(90deg,#fff 43%,#fff0 56%)}
main{position:absolute;left:64px;top:0;height:100%;width:500px;display:flex;flex-direction:column;justify-content:center}
main svg{width:92px;height:92px;margin-left:-13px}h1{font-size:68px;line-height:1.04;font-weight:800;letter-spacing:-.02em;margin:22px 0 18px}
p{font-size:31px;line-height:1.3;color:#4B5563}ul{list-style:none;padding:0;margin-top:34px;display:grid;grid-template-columns:auto auto;justify-content:start;gap:12px 36px;font-size:26px;font-weight:500}
li{display:flex;align-items:center;gap:12px}i{width:18px;height:18px;border-radius:50%}`
const og = `<!doctype html><meta charset="utf-8"><style>${css}</style>${map}<div class="fade"></div><main>${icon}<h1>Карта обхода</h1><p>ЖК и управляющие компании <span style="white-space:nowrap">Санкт-Петербурга</span> по районам</p>
<ul>${[['#9aa3ad', 'Не были'], ['#f5b700', 'Написали'], ['#e5322d', 'Отказ'], ['#1f9d55', 'Расклеено']].map(([c, t]) => `<li><i style="background:${c}"></i>${t}</li>`).join('')}</ul></main>`
const touch = `<!doctype html><style>*{margin:0}body{width:180px;height:180px;background:#fff;display:grid;place-items:center;overflow:hidden}svg{width:140px;height:140px}</style>${icon}`

const tmp = mkdtempSync(join(tmpdir(), 'og-'))
try {
  for (const [name, html, w, h] of [['og', og, W, H], ['apple-touch-icon', touch, 180, 180]]) {
    const src = join(tmp, name + '.html')
    writeFileSync(src, html)
    execFileSync(CHROME, ['--headless', '--disable-gpu', '--hide-scrollbars', '--allow-file-access-from-files', `--user-data-dir=${join(tmp, 'profile')}`, `--window-size=${w},${h}`, `--screenshot=${resolve('public', name + '.png')}`, pathToFileURL(src).href], { stdio: 'ignore', timeout: 60_000 })
  }
} finally { rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }) }
