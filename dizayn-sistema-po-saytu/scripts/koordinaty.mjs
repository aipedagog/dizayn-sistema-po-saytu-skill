// Координаты элементов страницы при окне 1440×900, без снимков экрана.
//   node koordinaty.mjs <адрес страницы> "<выражение JS>"
// Нужен Node 18+ и любой браузер на Chromium: Chrome, Edge, Brave или Chromium.
// Свой путь к браузеру можно задать переменной CHROME_PATH.
// Связь с браузером через канал (--remote-debugging-pipe), как у движка: без WebSocket и fetch.
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const [url, expr] = process.argv.slice(2)
if (!url || !expr) {
  console.error('Как запускать: node koordinaty.mjs <адрес страницы> "<выражение JS>"')
  process.exit(1)
}

// Поиск браузера: CHROME_PATH, потом обычные места на macOS, Linux и Windows.
function findChrome() {
  const home = homedir()
  const win = [process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean)
  const cached = (dir, match, tail) => {
    try { return readdirSync(dir).filter((d) => match.test(d)).sort().reverse().map((d) => join(dir, d, ...tail)) } catch { return [] }
  }
  const candidates = [
    process.env.CHROME_PATH,
    ...['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].flatMap((n) => [`/Applications/${n}.app/Contents/MacOS/${n}`, `${home}/Applications/${n}.app/Contents/MacOS/${n}`]),
    ...['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'].flatMap((n) => [`/usr/bin/${n}`, `/snap/bin/${n}`, `/usr/local/bin/${n}`]),
    ...win.flatMap((d) => [join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe'), join(d, 'BraveSoftware/Brave-Browser/Application/brave.exe')]),
    ...cached(join(home, 'Library/Caches/ms-playwright'), /^chromium-\d/, ['chrome-mac/Chromium.app/Contents/MacOS/Chromium']),
    ...cached(join(home, '.cache/ms-playwright'), /^chromium-\d/, ['chrome-linux/chrome']),
    ...cached(join(process.env.LOCALAPPDATA ?? home, 'ms-playwright'), /^chromium-\d/, ['chrome-win/chrome.exe']),
  ]
  return candidates.find((p) => p && existsSync(p)) ?? null
}

const chrome = findChrome()
if (!chrome) {
  console.error('Не нашёлся браузер. Поставьте Google Chrome (или Edge, Brave, Chromium) либо укажите путь к нему в переменной CHROME_PATH.')
  process.exit(1)
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const profile = mkdtempSync(join(tmpdir(), 'koordinaty-'))
const browser = spawn(chrome, ['--headless=new', `--user-data-dir=${profile}`, '--remote-debugging-pipe', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--hide-scrollbars', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] })
const input = browser.stdio[3]
const output = browser.stdio[4]
const pending = new Map()
const waiters = new Map()
let id = 0
let buf = []
output.on('data', (chunk) => {
  let from = 0
  for (let at = chunk.indexOf(0); at >= 0; at = chunk.indexOf(0, from)) {
    buf.push(chunk.subarray(from, at))
    const msg = JSON.parse(Buffer.concat(buf).toString('utf8'))
    buf = []
    from = at + 1
    if (msg.method && waiters.has(msg.method)) { waiters.get(msg.method)(); waiters.delete(msg.method) }
    const p = msg.id === undefined ? undefined : pending.get(msg.id)
    if (!p) continue
    pending.delete(msg.id)
    if (msg.error) p.fail(new Error(msg.error.message))
    else p.ok(msg.result ?? {})
  }
  buf.push(chunk.subarray(from))
})
let session
const raw = (method, params = {}, sessionId) => new Promise((ok, fail) => {
  pending.set(++id, { ok, fail })
  input.write(JSON.stringify({ id, method, params, sessionId }) + '\0')
})
const send = (method, params = {}) => raw(method, params, session)
const event = (method) => new Promise((ok) => waiters.set(method, ok))

try {
  const { targetId } = await raw('Target.createTarget', { url: 'about:blank' })
  session = (await raw('Target.attachToTarget', { targetId, flatten: true })).sessionId
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
  const loaded = event('Page.loadEventFired')
  await send('Page.navigate', { url })
  await Promise.race([loaded, sleep(30_000)])
  await sleep(1500)
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) console.error('Ошибка в выражении:', r.exceptionDetails.exception?.description ?? r.exceptionDetails.text)
  else console.log(JSON.stringify(r.result.value, null, 1))
} catch (e) {
  console.error('Не получилось:', e.message)
  process.exitCode = 1
} finally {
  browser.kill()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch {}
}
