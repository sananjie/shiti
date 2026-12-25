// 本机静态文件服务。只监听回环地址，不在构建包中包含私人试卷。
import { execFile } from 'node:child_process'
import { createServer } from 'node:http'
import { readFile, readdir, stat } from 'node:fs/promises'
import { join, extname } from 'node:path'
import { supported, maxFileSize } from './web/formats.ts'
import { fileURLToPath } from 'node:url'

const base = fileURLToPath(new URL('.', import.meta.url))
const root = join(base, '计算复习资料')
const host = '127.0.0.1:5186'
const mime = {
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.html': 'text/html',
  '.bcmap': 'application/octet-stream',
  '.ttf': 'font/ttf',
  '.pfb': 'application/octet-stream',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.json': 'application/json',
  '.txt': 'text/plain',
  '.gz': 'application/octet-stream',
}
async function list(dir = root, prefix = '') {
  const entries = await readdir(dir, { withFileTypes: true })
  const paths = []
  for (const e of entries) {
    if (e.isSymbolicLink() || e.name.startsWith('.')) continue
    if (e.isDirectory()) paths.push(...(await list(join(dir, e.name), prefix + e.name + '/')))
    else if (e.isFile() && supported(e.name)) paths.push(prefix + e.name)
  }
  return paths
}
const server = createServer(async (req, res) => {
  const url = req.url.split('?')[0]
  function end(code) {
    res.writeHead(code)
    res.end()
  }
  if (req.headers.host !== host || req.method !== 'GET') return end(403)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' blob:; frame-ancestors 'none'; object-src 'none'" +
      (url === '/assets/ocr/worker.js' ? "; script-src 'self' 'wasm-unsafe-eval'" : ''),
  )
  res.setHeader('X-Content-Type-Options', 'nosniff')
  try {
    if (
      url === '/local-file' ||
      (url === '/local-materials' && req.headers['x-shiti-read'] === 'manifest')
    ) {
      if (req.headers['x-shiti-read'] !== 'manifest' || req.headers['sec-fetch-site'] !== 'same-origin')
        return end(403)
      const paths = await list()
      if (url === '/local-materials') {
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        return res.end(JSON.stringify(paths.map((path) => ({ path }))))
      }
      const path = new URL(req.url, 'http://' + host).searchParams.get('path')
      if (!paths.includes(path)) return end(404)
      const file = join(root, path)
      if ((await stat(file)).size > maxFileSize) return end(413)
      res.setHeader('Content-Type', 'application/octet-stream')
      return res.end(await readFile(file))
    }
    if (url === '/local-materials') {
      if (req.headers['x-shiti-read'] !== 'txt' || req.headers['sec-fetch-site'] !== 'same-origin')
        return end(403)
      const paths = (await list()).filter((path) => /\.txt$/i.test(path))
      const data = await Promise.all(
        paths.map(async (path) => ({ path, text: await readFile(join(root, path), 'utf8') })),
      )
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      return res.end(JSON.stringify(data))
    }
    const path = url === '/' ? '/index.html' : url
    if (
      !/^\/assets\/demo\/(?:paper\.pdf|quiz\.txt|key\.txt|layout\.json|page-\d+\.png)$/.test(path) &&
      !/^\/assets\/standard_fonts\/[\w-]+\.(?:ttf|pfb)$/.test(path) &&
      !/^\/(?:index\.html|icon\.svg|assets\/ocr\/(?:(?:worker|core|tesseract-core-(?:simd-)?lstm\.wasm)\.js|(?:chi_sim|eng)\.traineddata\.gz)|assets\/cmaps\/[\w-]+\.bcmap|assets\/[\w-]+\.(?:js|css|svg))$/.test(
        path,
      )
    )
      return end(404)
    let body = await readFile(join(base, 'dist', path))
    if (path === '/index.html') {
      const n = (await list().catch(() => [])).length
      if (n)
        body = body
          .toString()
          .replace('</head>', '<meta name="shiti-folder" data-mixed="true" content="' + n + '"></head>')
    }
    res.setHeader('Content-Type', mime[extname(path)] + '; charset=utf-8')
    res.end(body)
  } catch {
    end(404)
  }
})
const address = 'http://' + host + '/'
function openHome() {
  if (process.platform !== 'win32' || !process.argv.includes('--open')) return
  execFile(
    join(process.env.SystemRoot, 'System32', 'rundll32.exe'),
    ['url.dll,FileProtocolHandler', address],
    { windowsHide: true },
    (error) => {
      if (error) console.log('Open ' + address + ' in your usual browser.')
    },
  )
}
server.on('error', async (error) => {
  if (error.code === 'EADDRINUSE') {
    try {
      const res = await fetch(address, { redirect: 'error', signal: AbortSignal.timeout(3500) })
      if (res.ok && (await res.text()).includes('<title>拾题')) {
        console.log('Shiti is already running at ' + address)
        openHome()
        return
      }
    } catch {}
    console.error('Port 5186 is busy. Close the previous Shiti window and start again.')
  } else console.error(error.message)
  process.exitCode = 1
})
server.listen(5186, '127.0.0.1', () => {
  console.log('Shiti is running at ' + address + '   Press Ctrl+C to stop.')
  openHome()
})
