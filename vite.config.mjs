import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'node:path'
import { readdirSync, readFileSync } from 'node:fs'
import { demoPages } from './demoPages.mjs'

// Keep PDF.js character maps and fallback fonts available without a CDN.
// Only these original examples are public. Never copy a user's materials directory.
const pdfAssets = new Map([
  ['demo/paper.pdf', resolve('output/pdf/拾题原创卷01-微积分与大学物理.pdf')],
  ['demo/quiz.txt', resolve('output/pdf/拾题原创卷01-微积分与大学物理-文字版.txt')],
  ['demo/key.txt', resolve('output/pdf/拾题原创卷01-配套答案与解析.txt')],
])
for (const dir of ['cmaps', 'standard_fonts']) {
  const root = resolve('node_modules/pdfjs-dist', dir)
  for (const file of readdirSync(root)) {
    if (/^(?:[\w-]+\.(?:bcmap|ttf|pfb)|LICENSE(?:_\w+)?)$/.test(file))
      pdfAssets.set(dir + '/' + file, resolve(root, file))
  }
}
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
const localPdf = {
  name: 'local-pdf-assets',
  async configureServer(server) {
    const pages = await demoPages(readFileSync(pdfAssets.get('demo/paper.pdf')))
    server.middlewares.use('/assets', (req, res, next) => {
      const page = pages.get(req.url.slice(1))
      if (page) return res.end(page)
      const source = pdfAssets.get(req.url.slice(1))
      if (!source) return next()
      res.setHeader('Content-Type', 'application/octet-stream')
      res.end(readFileSync(source))
    })
  },
  async generateBundle() {
    const pages = await demoPages(readFileSync(pdfAssets.get('demo/paper.pdf')))
    for (const [name, source] of pages) {
      this.emitFile({ type: 'asset', fileName: 'assets/' + name, source })
    }
    for (const [name, source] of pdfAssets) {
      this.emitFile({ type: 'asset', fileName: 'assets/' + name, source: readFileSync(source) })
    }
  },
}

export default defineConfig({
  root: 'web',
  base: './',
  plugins: [vue(), localPdf, localOcr],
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
