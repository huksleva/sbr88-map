import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

const BASE = '/sbr88-map/' // имя репозитория на GitHub Pages
const districts = (JSON.parse(readFileSync('src/data/districts.json', 'utf8')) as { id: string }[]).map(d => d.id)

/**
 * Быстрое открытие. Стили встраиваем в страницу, чтобы не ждать отдельный файл. Картинку района и список объектов
 * просим сразу, пока грузится код. Адреса кода карты кладём в meta: App скачает его, когда страница откроется.
 */
const fastStart: Plugin = {
  name: 'fast-start',
  transformIndexHtml: { order: 'post', handler: (html, { bundle }) => {
    if (!bundle) return
    const files = Object.values(bundle), map = files.find(f => f.type === 'chunk' && f.name === 'MapView')
    for (const f of files) if (f.type === 'asset' && f.fileName.endsWith('.css')) {
      const tag = new RegExp(`<link rel="stylesheet"[^>]*${f.fileName}">`)
      html = html.replace(tag, () => `<style>${f.source}</style>`)
    }
    const font = files.find(f => /golos-text-cyrillic-wght/.test(f.fileName))
    const early = `{const k=${JSON.stringify(districts)},g=x=>k.includes(x)&&x;let s;try{s=localStorage.getItem('sbr88-district')}catch{}
const d=g(new URLSearchParams(location.search).get('district'))||g(s)||'primorsky';
for(const[f,a]of[['preview.svg','image'],['places.json','fetch']]){const l=document.createElement('link');l.rel='preload';l.as=a;if(a=='fetch')l.crossOrigin='anonymous';else l.fetchPriority='high';l.href='${BASE}data/'+d+'/'+f;document.head.append(l)}}`
    return { html, tags: [
      { tag: 'script', children: early, injectTo: 'head' },
      ...(font ? [{ tag: 'link', attrs: { rel: 'preload', as: 'font', type: 'font/woff2', crossorigin: true, href: BASE + font.fileName }, injectTo: 'head' as const }] : []),
      ...(map?.type === 'chunk' ? [{ tag: 'meta', attrs: { name: 'map-code', content: [map.fileName, ...files.filter(f => /maplibre-gl-worker/.test(f.fileName)).map(f => f.fileName)].map(f => BASE + f).join(' ') }, injectTo: 'head' as const }] : []),
    ] }
  } },
}

export default defineConfig({ plugins: [react(), fastStart], base: BASE })
