import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'

// Some Chinese PDFs rely on predefined character maps. Serve these locally, including offline builds.
const maps = resolve('node_modules/pdfjs-dist/cmaps')
// Worker and language packs are same-origin assets, fetched only when OCR is requested.
const ocrAssets = new Map([
  ['worker.js', 'tesseract.js/dist/worker.min.js'],
  ...['tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js'].map((name) => [
    name,
    'tesseract.js-core/' + name,
  ]),
  ...['chi_sim', 'eng'].map((lang) => [
    lang + '.traineddata.gz',
    '@tesseract.js-data/' + lang + '/4.0.0_best_int/' + lang + '.traineddata.gz',
  ]),
])
const localOcr = {
  name: 'local-ocr',
  configureServer(server) {
    server.middlewares.use('/assets/ocr', (req, res, next) => {
      const source = ocrAssets.get(req.url.slice(1))
      if (!source) return next()
      res.setHeader(
        'Content-Type',
        source.endsWith('.js') ? 'text/javascript' : 'application/octet-stream',
      )
      res.end(readFileSync(resolve('node_modules', source)))
    })
  },
  generateBundle() {
    for (const [name, source] of ocrAssets) {
      this.emitFile({
        type: 'asset',
        fileName: 'assets/ocr/' + name,
        source: readFileSync(resolve('node_modules', source)),
      })
    }
  },
}
const characterMaps = {
  name: 'local-pdf-cmaps',
  configureServer(server) {
    server.middlewares.use('/assets/cmaps', (req, res, next) => {
      const file = req.url.slice(1)
      if (!/^[\w-]+\.bcmap$/.test(file)) return next()
      try {
        res.end(readFileSync(resolve(maps, file)))
      } catch {
        next()
      }
    })
  },
  generateBundle() {
    for (const name of readdirSync(maps)) {
      if (name.endsWith('.bcmap') || name === 'LICENSE') {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/cmaps/' + name,
          source: readFileSync(resolve(maps, name)),
        })
      }
    }
  },
}

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [vue(), characterMaps, localOcr],
  worker: { format: 'es', rollupOptions: { output: { entryFileNames: 'assets/reader-[hash].js' } } },
  server: { fs: { allow: [resolve('web'), resolve('node_modules')] } },
  build: {
    outDir: '../dist',
    emptyOutDir: false,
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.name.includes('pdf.worker') ? 'assets/reader-url-[hash].js' : 'assets/[name]-[hash].js',
      },
    },
  },
})
