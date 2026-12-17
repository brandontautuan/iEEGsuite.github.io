import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

// The site is served from the domain root (https://ieegsuite.github.io/):
//   /            welcome page          (index.html)
//   /ieegmap/    planner               (ieegmap/index.html)
//   /ieegreview/ review tool           (public/ieegreview, plain files)
export default defineConfig({
  plugins: [react(), {
    name: 'review-index',
    configureServer(server) {
      // Vite's public file handler needs an explicit index, unlike GitHub Pages.
      server.middlewares.use((req, _res, next) => {
        req.url = req.url?.replace(/^\/ieegreview\/(?=\?|$)/, '/ieegreview/index.html')
        next()
      })
    },
  }],
  base: '/',
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        ieegmap: resolve(__dirname, 'ieegmap/index.html'),
      },
    },
  },
})
