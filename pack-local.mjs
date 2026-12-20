import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { build } from 'vite'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import { fileURLToPath } from 'node:url'

// Private Windows copy. Include only the build, launcher and this machine's Node runtime.
if (process.platform !== 'win32') throw Error('请在 Windows 本机打包')
process.chdir(fileURLToPath(new URL('.', import.meta.url)))
const files = {}
function add(path) {
  files['拾题/' + path] = readFileSync(path)
}
const { output } = await build({ logLevel: 'warn' })
for (const item of output) add('dist/' + item.fileName)
add('dist/icon.svg')
if (
  !files['拾题/dist/index.html'] ||
  !output.some((item) => /^assets\/reader-(?!url-).+\.js$/.test(item.fileName))
) {
  throw Error('本次构建缺少主页或 PDF 组件')
}
add('web/formats.ts')
add('local.mjs')
files['拾题/启动拾题.cmd'] = strToU8(readFileSync('启动拾题.cmd', 'utf8').replace(/\r?\n/g, '\r\n'))
files['拾题/runtime/node.exe'] = readFileSync(process.execPath)
files['拾题/使用说明.txt'] = strToU8(
  '\uFEFF' +
    [
      '拾题 · Windows 本机使用包',
      '请完整解压，双击「启动拾题.cmd」，学习时保留命令窗口。结束时按 Ctrl+C。',
      '在常用浏览器打开 http://127.0.0.1:5186/ 。请保持浏览器用户和地址一致。',
      '本包包含这台电脑的 Node.js ' + process.version + '，仅供本机使用，无需另装依赖。',
      '资料存在浏览器中。移动程序不会带走题库，换电脑、清理站点前请从「本地数据」导出 ZIP。',
      '无法读取时请重新连接，勿清除站点数据。保存失败时先下载草稿，下次在「导入试卷」选择 .shiti 文件。',
      '备用题库 http://127.0.0.1:5186/?storage=files 单独保存在本浏览器中，和原题库互不覆盖。',
      '临时练习 http://127.0.0.1:5186/?storage=temporary 仅在本页有效，关闭或刷新前请导出 ZIP。',
      '备份内含未经脱敏的资料原件，请私下保管。这个程序包不含个人数据。',
    ].join('\r\n'),
)
mkdirSync('release', { recursive: true })
const target = join('release', '拾题-本机使用包.zip')
writeFileSync(target, zipSync(files, { level: 5 }))
console.log(target, Object.keys(files).length, 'files')
