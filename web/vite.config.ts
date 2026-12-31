// Vite: dev server on 127.0.0.1:5173 proxying the board server (:7680) read-only; build into dist/ (committed).
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

// The board the dev server proxies: the one in use (7680) unless CSB_BOARD names another port. B78: towards 7680 every
// endpoint that acts on a session or window is refused before the proxy, and so is any method but GET / HEAD. Only a
// test board (S2: the server copy on a test tmux socket, notes/attachments/b78/s2/README.md) gets the writes.
const PORT = +(process.env.CSB_BOARD || 7680), BOARD = 'http://127.0.0.1:' + PORT, TEST = PORT !== 7680
const WRITES = /^\/api\/(send|restart|window|focus|raise|viewing|ready)\b/

const readOnly = (): Plugin => ({
  name: 'csb-read-only',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = req.url || ''
      const proxied = url.startsWith('/api/') || url.startsWith('/board.json')
      if (proxied && !TEST && (WRITES.test(url) || !['GET', 'HEAD'].includes(req.method || 'GET'))) {
        res.statusCode = 403
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify({ error: 'read-only dev proxy (B78): write endpoints are blocked' }))
        return
      }
      next()
    })
  },
})

// The footer's version (#182): the newest `## vX.Y.Z…` heading of CHANGELOG.md, the same line packaging/build.sh takes the
// package version from, so the page and the .deb never disagree and nobody types it by hand. `-prototype` is dropped.
const changelogHead = () => {
  const m = readFileSync(fileURLToPath(new URL('../CHANGELOG.md', import.meta.url)), 'utf8').match(/^## (v\d+\.\d+\.\d+.*)$/m)
  return m ? m[1].replace('-prototype', '').trim() : 'unknown version'
}

// build: absolute asset paths, since the server answers /app.html with dist/index.html (B78 S3); dev serves at /
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/web/dist/' : '/',
  plugins: [readOnly(), react(), tailwindcss()],
  define: { __CSB_VERSION__: JSON.stringify(changelogHead()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // one bundle (~700 kB, KaTeX is a third of it) served from 127.0.0.1: nothing to gain from splitting, so the limit is raised
  build: { outDir: 'dist', assetsDir: 'static', emptyOutDir: true, chunkSizeWarningLimit: 1024 },
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': BOARD, '/board.json': BOARD, '/assets': BOARD },
  },
}))
