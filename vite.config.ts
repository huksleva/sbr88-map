import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/** Код карты качается вместе с кодом сайта, а не после него. Выполняется он по-прежнему позже, когда понадобится */
const preloadMap: Plugin = {
  name: 'preload-map',
  transformIndexHtml: { order: 'post', handler: (_, { bundle }) => {
    const map = Object.values(bundle ?? {}).find(f => f.type === 'chunk' && f.name === 'MapView')
    if (map?.type !== 'chunk') return
    return [map.fileName, ...map.imports].map(f => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: '/sbr88-map/' + f }, injectTo: 'head' as const }))
  } },
}

// base = имя репозитория на GitHub Pages
export default defineConfig({ plugins: [react(), preloadMap], base: '/sbr88-map/' })
