import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, URL } from 'node:url'
import { defineConfig, searchForWorkspaceRoot } from 'vite'

// The explanation page lives in docs/how-it-works (openable as a file).
// The application serves the same files at /overview.html. They stay outside the page's bundle.
function overviewPage() {
  const dir = fileURLToPath(new URL('../docs/how-it-works', import.meta.url))
  const files = { '/overview.html': 'index.html', '/overview.css': 'overview.css', '/overview.js': 'overview.js' }
  const typeOf = (name) => name.endsWith('.css') ? 'text/css' : name.endsWith('.js') ? 'text/javascript' : 'text/html'
  return {
    name: 'example-overview',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = files[(req.url || '').split('?')[0]]
        if (!name) return next()
        res.setHeader('Content-Type', typeOf(name) + '; charset=utf-8')
        fs.createReadStream(path.join(dir, name)).pipe(res)
      })
    },
    generateBundle() {
      for (const [route, name] of Object.entries(files)) {
        this.emitFile({ type: 'asset', fileName: route.slice(1), source: fs.readFileSync(path.join(dir, name)) })
      }
    }
  }
}

// The screens (plain HTML, CSS and JS, no framework), served by the Spring Boot application.
//   npm run build: writes the page into ../target/classes/static, the application serves it at /
//   npm run dev:   development server on http://localhost:5173; the engine REST API and the simulations are proxied to
//                  the running application (EXAMPLE_URL, default http://127.0.0.1:8070)
const application = process.env.EXAMPLE_URL || 'http://127.0.0.1:8070'
// The sample photos of the customer's phone are the test photos in ../fixtures (imported, so they keep their bytes)
const fixtures = fileURLToPath(new URL('../fixtures', import.meta.url))

export default defineConfig({
  plugins: [overviewPage()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/engine-rest': application,
      '/api': application
    },
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), fixtures] }
  },
  build: {
    outDir: fileURLToPath(new URL('../target/classes/static', import.meta.url)),
    emptyOutDir: true,
    // Photos are never inlined: the forensics simulation recognizes the edited sample photo by its exact bytes
    assetsInlineLimit: 0,
    // The licenses of bundled npm packages, if any, as a file next to the page, served at /third-party-licenses.txt
    license: { fileName: 'third-party-licenses.txt' },
    // Keep the license comments of the bundled packages (/*! … */, @license) in the minified bundle
    rolldownOptions: { output: { comments: { legal: true, annotation: false, jsdoc: false } } }
  }
})
