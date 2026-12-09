#!/usr/bin/env node
// Механика скилла одной командой, чтобы модель не тратила шаги (каждый шаг агента стоит десятки
// тысяч токенов: в Codex 09.12 13 шагов съели 41 % пятичасового окна ChatGPT Plus).
//
//   node sobrat.mjs <url> <папка проекта> [--slug имя] [--zamer <готовая папка замера>] [--zanovo]
//       замер движком → проверка «тот ли сайт» → <проект>/taste/<slug>/ с canvas.js, source.png,
//       .gitignore и каркасом index.html (Source, Palette, Fonts, Type scale уже готовы) → сводка
//   node sobrat.mjs proverka <папка холста>
//       неразрывные пробелы, метки «ЗАПОЛНИТЬ», .gitignore и проверка движка, коротко
//
// Node 18+, без пакетов. Работает на Mac, Windows и Linux.

import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const S = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const MEASURE = join(S, 'dvizhok', 'measure.mjs')
const CANVAS_JS = join(S, 'dvizhok', 'canvas', 'canvas.js')
const MARK = 'ЗАПОЛНИТЬ'
const INSERT = '<!-- ВСТАВИТЬ СЮДА: Signature, Button, Application (SKILL.md, шаг 3) -->'

const die = (code, msg) => { console.log(msg); process.exit(code) }
const node = (args, sec = 180) => spawnSync(process.execPath, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: sec * 1000 })
const KOORD = join(S, 'scripts', 'koordinaty.mjs')
const SYSTEM_FONTS = /^(-apple-system|system-ui|BlinkMacSystemFont|Segoe UI|Roboto|Arial|Helvetica|Helvetica Neue|Georgia|Times|Times New Roman|Verdana|Tahoma|Trebuchet MS|sans-serif|serif|monospace|ui-sans-serif|ui-serif)$/i
// Главный заголовок и главная кнопка первого экрана: в сводке их может не быть (там строки по числу знаков).
const GLAVNOE = `(() => { const pick = (el) => { if (!el) return null; const cs = getComputedStyle(el); const fs = parseFloat(cs.fontSize); return { text: el.innerText.trim().replace(/\\s+/g, ' ').slice(0, 60), family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(), size: Math.round(fs * 10) / 10, lh: cs.lineHeight === 'normal' ? '1.2' : (parseFloat(cs.lineHeight) / fs).toFixed(2), weight: +cs.fontWeight, ls: cs.letterSpacing === 'normal' ? '0' : (parseFloat(cs.letterSpacing) / fs).toFixed(3).replace(/0+$/, '').replace(/\\.$/, '') + 'em', upper: cs.textTransform === 'uppercase', color: cs.color, bg: cs.backgroundColor, radius: cs.borderRadius, padding: cs.padding, border: cs.borderTopWidth + ' ' + cs.borderTopColor } }; const vis = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.top < 900 && r.right <= innerWidth && getComputedStyle(el).opacity !== '0' && !/^(перейти к содержанию|к содержанию|skip to)/i.test(el.innerText.trim()) }; const h1 = [...document.querySelectorAll('h1')].find(vis) || document.querySelector('h1'); const area = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height }; const btn = [...document.querySelectorAll('a, button')].filter(vis).sort((a, b) => area(b) - area(a)).find((el) => { const b = getComputedStyle(el).backgroundColor; return b && !/rgba\\(0, 0, 0, 0\\)|transparent/.test(b) && el.innerText.trim().length > 1 && el.getBoundingClientRect().height >= 32 }); return { h1: pick(h1), btn: pick(btn) } })()`
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// ---------- цвета ----------
const rgb = (hex) => { const h = hex.replace('#', ''); const f = h.length === 3 ? [...h].map((c) => c + c).join('') : h.slice(0, 6); return [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16)) }
const lum = (hex) => { const [r, g, b] = rgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05) }
// Насыщенность как размах каналов: у почти белого и почти чёрного она мала, у янтарного велика.
const sat = (hex) => { const [r, g, b] = rgb(hex).map((v) => v / 255); return Math.max(r, g, b) - Math.min(r, g, b) }
// Любой цвет из замера → { hex, a }: #hex, «#hex @45%», rgb(), hsl(), oklch(), oklab().
const COLOR_RE = /(#[0-9a-f]{3,8}\b|(?:rgba?|hsla?|oklch|oklab)\([^)]*\))(\s*@\s*(\d+)%)?/i
const hex2 = (v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')
const gamma = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055)
function oklabRgb(L, A, B) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gamma)
}
function toColor(str) {
  const m = String(str || '').match(COLOR_RE); if (!m) return null
  const c = m[1].toLowerCase(); let rgb01, a = m[3] ? +m[3] / 100 : 1
  if (c[0] === '#') { const h = c.slice(1); const f = h.length <= 4 ? [...h].map((x) => x + x).join('') : h; rgb01 = [0, 2, 4].map((i) => parseInt(f.slice(i, i + 2), 16) / 255); if (f.length === 8) a *= parseInt(f.slice(6, 8), 16) / 255 }
  else {
    const fn = c.slice(0, c.indexOf('(')), parts = c.slice(c.indexOf('(') + 1, -1).replace(/[,/]/g, ' ').trim().split(/\s+/)
    const num = (x, scale = 1) => (x.endsWith('%') ? parseFloat(x) / 100 * scale : parseFloat(x))
    if (parts[3] !== undefined) a *= num(parts[3])
    if (fn.startsWith('rgb')) rgb01 = parts.slice(0, 3).map((x) => num(x, 255) / 255)
    else if (fn.startsWith('hsl')) { const h = parseFloat(parts[0]), S = num(parts[1]) / (parts[1].endsWith('%') ? 1 : 100), L = num(parts[2]) / (parts[2].endsWith('%') ? 1 : 100); const k = (n) => (n + h / 30) % 12, q = S * Math.min(L, 1 - L); rgb01 = [0, 8, 4].map((n) => L - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))) }
    else if (fn === 'oklch') { const L = num(parts[0]), C = num(parts[1], 0.4), H = parseFloat(parts[2]) * Math.PI / 180 || 0; rgb01 = oklabRgb(L, C * Math.cos(H), C * Math.sin(H)) }
    else if (fn === 'oklab') rgb01 = oklabRgb(num(parts[0]), num(parts[1], 0.4), num(parts[2], 0.4))
  }
  return rgb01 && rgb01.every((v) => !isNaN(v)) ? { hex: '#' + rgb01.map(hex2).join(''), a } : null
}
const solid = (list) => {
  const out = []
  for (const e of list || []) { const c = toColor(e.value); if (!c || c.a < 0.99) continue; const was = out.find((o) => o.hex === c.hex); if (was) was.n += e.weight; else out.push({ hex: c.hex, n: e.weight }) }
  return out
}

// ---------- сайт ----------
function parseType(t) {
  // "Manrope · 16px/1.60 · 400 · ls 0 · p"  или  "… · ls 0.160em uppercase · div"
  const p = t.value.split(' · ')
  const [size, lh] = (p[1] || '').split('/')
  const ls = (p[3] || '').replace(/^ls\s*/, '')
  return { family: p[0], size: parseFloat(size), lh: lh || '1.4', weight: +p[2] || 400, ls: ls.replace(/\s*uppercase/, '') || '0', upper: /uppercase/.test(ls), tag: (p[4] || '').trim(), n: t.weight, sample: t.sample || '' }
}

function role(t, ru) {
  const r = ru
    ? { h1: 'заголовок страницы', h2: 'заголовок раздела', h3: 'подзаголовок', label: 'метка', link: 'ссылка, кнопка', body: 'текст', small: 'подпись' }
    : { h1: 'display', h2: 'heading', h3: 'subheading', label: 'label', link: 'link, button', body: 'body', small: 'caption' }
  if (t.upper) return r.label
  if (t.tag === 'h1' || t.size >= 44) return r.h1
  if (t.tag === 'h2' || t.size >= 30) return r.h2
  if (/^h[3-6]$/.test(t.tag) || t.weight >= 600 && t.size >= 18) return r.h3
  if (t.tag === 'a' || t.tag === 'button') return r.link
  return t.size >= 15 ? r.body : r.small
}

// Образцы строк по классу размера; каждая строка на холсте одна, без повторов.
const SAMPLES = {
  ru: { big: ['Свежий взгляд на привычное дело', 'Всё нужное в одном месте', 'Как это устроено'], mid: ['Подробнее о каждом шаге', 'Что входит в работу', 'Три коротких шага', 'Почему это удобно', 'Сколько это занимает'],
    body: ['Короткий абзац о главном: что получит человек и почему ему стоит читать дальше.', 'Второй абзац поясняет детали и не спорит с первым.', 'Ещё один абзац обычным текстом.'], small: ['Обновлено вчера вечером', 'Подпись под картинкой', 'Мелкая строка внизу карточки', 'Ещё одна подпись'], label: ['Новое', 'Подход', 'Шаг первый'] },
  en: { big: ['A fresh look at the everyday', 'Everything in one place', 'How it works'], mid: ['More about each step', 'What the work includes', 'Three short steps', 'Why it is easier', 'How long it takes'],
    body: ['A short paragraph on what matters: what you get and why it is worth reading on.', 'A second paragraph adds detail without repeating the first.', 'One more paragraph of plain text.'], small: ['Updated last night', 'A caption under a picture', 'A small line at the foot of a card', 'One more caption'], label: ['New', 'Approach', 'Step one'] },
}

async function fontLink(families) {
  // Шрифт открыт в Google Fonts → одна строка <link>. Не нашёлся → модель выбирает замену (Swaps).
  const found = [], missing = []
  for (const [fam, weights] of families) {
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam).replace(/%20/g, '+')}:wght@${[...weights].sort().join(';')}&display=swap`
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
      ;(r.ok ? found : missing).push(r.ok ? [fam, url] : fam)
    } catch { missing.push(fam + ' (Google Fonts не ответил)') }
  }
  return { found, missing }
}

async function sobrat(url, proj, opts) {
  if (!existsSync(MEASURE)) die(1, `Нет движка: ${MEASURE}. Скилл распакован не целиком.`)
  const host = new URL(url).hostname.replace(/^www\./, '')
  const slug = opts.slug || host.replace(/\./g, '-')
  const out = join(resolve(proj), 'taste', slug)
  if (existsSync(join(out, 'index.html')) && !opts.zanovo) die(4, `Холст уже есть: ${join(out, 'index.html')}\nДля материалов в стиле: режим Б в SKILL.md. Снять заново (только по слову человека): добавь --zanovo, прежний холст сохранится рядом.`)

  // 1. Замер
  const zamer = opts.zamer ? resolve(opts.zamer) : join(tmpdir(), `taste-${slug}-zamer`)
  let hovers = ''
  if (!opts.zamer) {
    const r = node([MEASURE, 'site', url, zamer])
    const tail = (r.stdout + '\n' + r.stderr).trim().split('\n').slice(-6).join('\n')
    if (r.status !== 0 || !existsSync(join(zamer, 'digest.json'))) die(2,
      `ЗАМЕР НЕ ПРОШЁЛ (${r.error ? 'браузер не ответил за 3 минуты' : 'код ' + r.status}). Браузер не запустился или не дошёл до сайта.\n` +
      `Холст НЕ собираю: без замера он выйдет на глаз.\n` +
      `В Codex браузер внутри песочницы не запускается: запусти эту же команду вне песочницы (с разрешения человека).\n` +
      `Нет Chrome, Edge или Brave: поставить один из них. Последние строки движка:\n${tail}`)
    const m = r.stdout.match(/Hover, before and after[^\n]*\n([\s\S]*?)(\n\n|$)/)
    if (m) hovers = m[1].split('\n').map((l) => l.match(/(hover-\d+)-hover\.png\s+(".*)$/)).filter(Boolean).map((x) => `  ${x[1]}: ${x[2]}`).join('\n')
  }
  const d = JSON.parse(readFileSync(join(zamer, 'digest.json'), 'utf8'))
  const digestMd = existsSync(join(zamer, 'digest.md')) ? readFileSync(join(zamer, 'digest.md'), 'utf8') : ''

  // 2. Тот ли сайт
  const types = (d.type || []).map(parseType).filter((t) => t.size > 0)
  const text = [d.title, ...types.map((t) => t.sample)].join(' ')
  const block = /Just a moment|Access denied|Checking your browser|Attention Required|ERR_[A-Z_]+|Проверьте настройки прокси|captcha/i
  if (block.test(text) || (d.page?.textChars ?? 0) < 150 || d.height < 700) die(3,
    `ПОХОЖЕ, ЭТО НЕ САЙТ, а заглушка или ошибка: «${d.title}», текста ${d.page?.textChars} знаков, высота ${d.height}px.\n` +
    `Холст не собираю. curl сайт открывает, а браузер нет → сайт ваш и его файлы есть на компьютере: ` +
    `python3 -m http.server 8765 --bind 127.0.0.1 --directory <папка сайта>, потом снова эта команда с http://127.0.0.1:8765/. Иначе сказать человеку.`)
  const ru = /[а-яё]/i.test(text)

  // Главный заголовок и кнопка отдельным замером (≈10 с)
  let glavnoe = null
  if (existsSync(KOORD)) { const k = node([KOORD, url, GLAVNOE], 60); try { glavnoe = JSON.parse(k.stdout) } catch {} }
  const h1 = glavnoe?.h1
  if (h1 && h1.size && !types.some((t) => t.tag === 'h1')) types.unshift({ family: h1.family, size: h1.size, lh: h1.lh, weight: h1.weight, ls: h1.ls, upper: h1.upper, tag: 'h1', n: 0, sample: h1.text })

  // 3. Значения
  const ground = toColor(d.page?.background)?.hex || '#ffffff'
  const dark = lum(ground) < 0.2
  const inks = solid(d.ink).filter((c) => c.hex !== ground).slice(0, 6)
  const fills = solid(d.fill)
  const top4 = inks.slice(0, 4)
  const ink = [...top4].sort((a, b) => contrast(b.hex, ground) - contrast(a.hex, ground))[0]
  // текст по светлому и по тёмному фону бывает разный: роли «текст» берём только читаемые на основном фоне
  const rest = inks.filter((c) => c !== ink && contrast(c.hex, ground) >= 2.5)
  const soft = rest[0], muted = rest[1]
  const panel = fills.find((c) => c.hex !== ground && sat(c.hex) < 0.12)
  const bright = (list) => list.filter((c) => sat(c.hex) >= 0.25 && contrast(c.hex, ground) > 1.5).sort((a, b) => b.n - a.n)[0]
  const accent = bright(fills) || bright(inks)  // заливка кнопки важнее цвета ссылок
  const line = solid(d.lines)[0]
  const radii = (d.radius || []).map((r) => ({ px: parseFloat(r.value), n: r.weight, card: /^(div|section|article|li|figure)$/.test(r.sample || '') })).filter((r) => r.px >= 6 && r.px < 100)
  const cardVar = (d.vars || []).find((v) => /radius.*card|card.*radius/i.test(v.split(':')[0]))
  const radius = (cardVar && { px: parseFloat(cardVar.split(':')[1]) }) || radii.filter((r) => r.card).sort((a, b) => b.n - a.n)[0] || radii.sort((a, b) => b.n - a.n)[0]  // радиус карточек важнее радиуса ссылок
  const easeVar = (d.vars || []).find((v) => /ease/i.test(v.split(':')[0]))
  const easeTr = (d.transitions || []).filter((t) => !/^(stroke|fill)\b/.test(t.value)).map((t) => (t.value.match(/cubic-bezier\([^)]*\)|ease-in-out|ease-out|ease-in|ease\b|linear/) || [])[0]).find(Boolean)
  const ease = easeVar ? easeVar.split(':').slice(1).join(':').trim() : easeTr || 'ease'

  const families = new Map()
  for (const f of d.fontsLoaded || []) { const m = f.match(/^(.*)\s(\d{3})$/); if (m) { if (!families.has(m[1])) families.set(m[1], new Set()); families.get(m[1]).add(m[2]) } }
  for (const t of types) if (families.has(t.family)) families.get(t.family).add(String(t.weight))
  const system = new Map()
  const bodyFam = (types.find((t) => t.n > 0) || types[0])?.family  // семейство основного текста, не отдельно снятого заголовка
  if (!families.size && bodyFam) system.set(bodyFam, new Set(types.filter((t) => t.family === bodyFam).map((t) => String(t.weight))))
  for (const fam of [...families.keys()]) if (SYSTEM_FONTS.test(fam)) { system.set(fam, families.get(fam)); families.delete(fam) }
  const fonts = await fontLink(families)
  const mainFam = bodyFam || [...families.keys()][0] || 'system-ui'
  const sans = `"${mainFam}", ${/serif/i.test(mainFam) && !/sans/i.test(mainFam) ? 'Georgia, serif' : '-apple-system, "Segoe UI", Roboto, sans-serif'}`

  const vals = [['ground', ground], ['panel', panel?.hex], ['ink', ink?.hex], ['ink-soft', soft?.hex], ['ink-muted', muted?.hex], ['line', line?.hex], ['accent', accent?.hex], ['sans', sans], ['radius', radius ? radius.px + 'px' : null], ['ease', ease]].filter(([, v]) => v)
  const V = Object.fromEntries(vals)

  // 4. Папка холста
  mkdirSync(out, { recursive: true })
  copyFileSync(CANVAS_JS, join(out, 'canvas.js'))
  const src = join(zamer, 'desktop-1.png')
  if (existsSync(src)) copyFileSync(src, join(out, 'source.png'))
  writeFileSync(join(out, '.gitignore'), 'source.*\n')

  // 5. Готовые карточки
  const L = ru
    ? { ground: 'фон', panel: 'панели', ink: 'текст, заголовки', 'ink-soft': 'текст', 'ink-muted': 'вторичный текст', line: 'линии', accent: 'акцент', text: 'текст' }
    : { ground: 'ground', panel: 'panels', ink: 'ink, headings', 'ink-soft': 'body ink', 'ink-muted': 'muted ink', line: 'hairlines', accent: 'accent', text: 'text' }
  const fillTotal = fills.reduce((s, c) => s + c.n, 0) || 1
  const roleOf = (hex) => (Object.entries(V).find(([k, v]) => v === hex && k !== 'sans') || [])[0]
  const bands = fills.slice(0, 7).map((c) => ({ ...c, share: Math.max(2, Math.round(c.n / fillTotal * 100)), where: roleOf(c.hex) ? L[roleOf(c.hex)] : ru ? 'заливка' : 'fill' }))
  for (const c of inks.slice(0, 4)) if (!bands.find((b) => b.hex === c.hex)) bands.push({ ...c, share: 3, where: roleOf(c.hex) ? L[roleOf(c.hex)] : L.text })
  const palette = `<template id="palette" data-name="Palette · ${ru ? 'цвета сайта по доле страницы' : 'colours by share of the page'}" data-w="640">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font: 400 13px/1.45 var(--taste-sans); }
    .wrap { padding: 28px; }
    .strip { display: flex; height: 120px; border-radius: 10px; overflow: hidden; outline: 1px solid var(--taste-line, rgba(127,127,127,.25)); }
    .keys { display: grid; grid-template-columns: repeat(auto-fill, minmax(132px, 1fr)); gap: 14px 16px; margin-top: 20px; }
    .keys i { display: block; width: 14px; height: 14px; border-radius: 4px; margin-bottom: 8px; outline: 1px solid var(--taste-line, rgba(127,127,127,.25)); }
    .role { color: var(--taste-ink-muted, var(--taste-ink)); }
  </style>
  <div class="wrap">
    <div class="strip">${bands.map((b) => `<div style="flex:${b.share};background:${b.hex}"></div>`).join('')}</div>
    <div class="keys">
${bands.map((b) => `      <div><i style="background:${b.hex}"></i>${b.hex}<div class="role">${esc(b.where)} · ${b.share}%</div></div>`).join('\n')}
    </div>
  </div>
</template>`

  const alpha = ru ? 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЭЮЯ абвгдеёжзийклмнопрстуфхцчшщэюя ABCDEFGHIJKLM abcdefghijklm 0123456789' : 'ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz 0123456789'
  const fontCards = [...families.entries(), ...system.entries()].slice(0, 2).map(([fam, ws], i) => {
    const uses = [...ws].sort().reverse().map((w) => {
      const tt = types.filter((t) => t.family === fam && String(t.weight) === w).sort((a, b) => b.size - a.size)[0]
      return `      <div style="font-weight:${w}">${ru ? 'Строка начертания ' : 'Weight sample '}${w} <span>${w}${tt ? ' · ' + esc(role(tt, ru)) : ''}</span></div>`
    }).join('\n')
    const isSys = system.has(fam)
    const swap = isSys ? (ru ? 'системный шрифт, у читателя свой' : 'system font') : fonts.found.find(([f]) => f === fam) ? (ru ? 'открыт в Google Fonts, подключён ссылкой' : 'on Google Fonts, linked') : `${MARK}: ${ru ? 'открытая замена для' : 'open swap for'} ${fam}`
    return `<template id="fonts${i ? '-' + (i + 1) : ''}" data-name="Fonts · ${esc(fam)}, ${ws.size} ${ru ? (ws.size === 1 ? 'начертание' : ws.size < 5 ? 'начертания' : 'начертаний') : 'weights'}" data-w="560">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font-family: ${i === 0 ? 'var(--taste-sans)' : `"${esc(fam)}", var(--taste-sans)`}; }
    .card { padding: 28px; display: grid; grid-template-columns: auto 1fr; gap: 6px 28px; align-items: end; }
    .aa { font-size: 120px; line-height: .8; letter-spacing: -0.04em; font-weight: ${[...ws].sort().pop()}; }
    .set { font-size: 15px; line-height: 22px; color: var(--taste-ink-soft, var(--taste-ink)); word-break: break-all; }
    .weights { grid-column: 1 / -1; margin-top: 22px; border-top: 1px solid var(--taste-line, rgba(127,127,127,.25)); }
    .weights div { display: flex; justify-content: space-between; align-items: baseline; padding: 10px 0; border-bottom: 1px solid var(--taste-line, rgba(127,127,127,.25)); font-size: 22px; }
    .weights span { font-size: 12px; font-weight: 400; color: var(--taste-ink-muted, var(--taste-ink)); }
    .name { grid-column: 1 / -1; margin-top: 14px; font-size: 13px; color: var(--taste-ink-muted, var(--taste-ink)); }
  </style>
  <div class="card">
    <div class="aa">${ru ? 'Аа' : 'Aa'}</div>
    <div class="set">${alpha}</div>
    <div class="weights">
${uses}
    </div>
    <div class="name">${esc(fam)} · ${esc(swap)}</div>
  </div>
</template>`
  })

  const seen = new Set()
  const scale = types.filter((t) => { const k = [t.size, t.weight, t.ls, t.upper].join('|'); if (seen.has(k)) return false; seen.add(k); return true })
    .sort((a, b) => b.size - a.size || b.weight - a.weight)
  if (scale.length > 8) scale.splice(5, scale.length - 8)  // пять крупных и три самых мелких: шкала от заголовка до подписи
  const pool = SAMPLES[ru ? 'ru' : 'en'], took = {}
  const pick = (cls) => { const list = pool[cls]; const i = took[cls] = (took[cls] ?? -1) + 1; return list[i % list.length] + (i >= list.length ? ' ' + (i + 1) : '') }
  const rows = scale.map((t, i) => {
    const lh = /^\d*\.?\d+$/.test(t.lh) ? t.lh : t.lh
    const color = t.size >= 18 || t.weight >= 600 ? 'var(--taste-ink)' : 'var(--taste-ink-soft, var(--taste-ink))'
    const txt = pick(t.upper ? 'label' : t.size >= 30 ? 'big' : t.size >= 18 ? 'mid' : t.size >= 15 ? 'body' : 'small')
    return `  <div class="row"><span style="font: ${t.weight} ${t.size}px/${lh} var(--taste-sans); letter-spacing: ${t.ls === '0' ? '0' : t.ls}${t.upper ? '; text-transform: uppercase' : ''}; color: ${color}">${esc(txt)}</span><span class="label">${esc(role(t, ru))} · ${t.weight} · ${t.size}/${lh} · ${t.ls}${t.upper ? ' · caps' : ''}</span></div>`
  })
  const typeScale = `<template id="type-scale" data-name="Type scale · ${ru ? 'от заголовка до подписи' : 'display to caption'}" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); color: var(--taste-ink); font-family: var(--taste-sans); }
    .row { display: grid; grid-template-columns: 1fr 210px; align-items: baseline; gap: 24px; padding: 14px 28px; border-top: 1px solid var(--taste-line, rgba(127,127,127,.25)); }
    .row:first-child { border-top: 0; padding-top: 28px; }
    .row:last-child { padding-bottom: 28px; }
    .row > span:first-child { overflow-wrap: anywhere; }
    .label { font: 400 12px/16px var(--taste-sans); color: var(--taste-ink-muted, var(--taste-ink)); font-variant-numeric: tabular-nums; }
  </style>
${rows.join('\n')}
</template>`

  const date = new Date().toISOString().slice(0, 10)
  const source = existsSync(src) ? `<template id="source" data-name="Source · ${ru ? 'первый экран' : 'first screen of'} ${esc(host)}" data-w="720">
  <style>
    :host { display: block; background: var(--taste-ground); font-family: var(--taste-sans); color: var(--taste-ink-muted, var(--taste-ink)); }
    .wrap { padding: 16px; }
    img { display: block; width: 100%; height: auto; border-radius: 12px; border: 1px solid var(--taste-line, rgba(127,127,127,.25)); }
    p { margin: 12px 0 0; font-size: 12px; line-height: 1.4; }
  </style>
  <div class="wrap">
    <img src="source.png" alt="${ru ? 'Первый экран сайта-источника' : 'First screen of the source'}, ${d.viewport}×900">
    <p>${d.viewport}×900, ${ru ? 'первый экран, снят замером' : 'first screen, captured'} ${date}. ${ru ? 'Только для сравнения.' : 'For comparison only.'}</p>
  </div>
</template>` : ''

  const canvasVars = dark ? `  :root { --canvas: #141414; --canvas-ink: #8a8a8a; --canvas-ink-strong: #ededed; --canvas-panel: rgba(28,28,28,.92); --canvas-line: rgba(255,255,255,.1); }`
    : `  :root { --canvas: #e9e9ec; --canvas-ink: #6e6e73; }`
  const swaps = (fonts.missing.length ? `${MARK}: ${fonts.missing.join(', ')} ${ru ? 'нет в Google Fonts, выбрать открытую замену' : 'not on Google Fonts, pick an open swap'}. ` : `none: ${[...families.keys(), ...system.keys()].join(', ') || 'system fonts'}${families.size ? ' on Google Fonts' : ''}. `) + 'source.png is the reference: not committed, remove it before sharing'
  const html = `<!doctype html>
<html lang="${ru ? 'ru' : 'en'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Taste · ${esc(host)}</title>
${fonts.found.map(([, u]) => `<link rel="stylesheet" href="${u}">`).join('\n')}
<style>
${canvasVars}
  /* Значения стиля по ролям, сняты замером ${date}. Компоненты берут их отсюда. */
  :root {
${vals.map(([k, v]) => `    --taste-${k}: ${v};`).join('\n')}
  }
</style>
<script src="canvas.js"></script>
</head>
<body>
<!--
TASTE · ${host}
Source:   ${d.url} · captured ${date} at ${d.viewport} px
Feels:    ${MARK}
Rules:    - ${MARK}
Swaps:    ${swaps}
Avoid:    ${MARK}
-->

${source}

${palette}

${fontCards.join('\n\n')}

${typeScale}

${INSERT}

</body>
</html>
`
  if (existsSync(join(out, 'index.html'))) copyFileSync(join(out, 'index.html'), join(out, `index.prezhniy-${date}.html`))
  writeFileSync(join(out, 'index.html'), html)

  // 6. Сводка: всё, что нужно модели, одним выводом
  console.log(`ГОТОВО: ${join(out, 'index.html')}
Каркас: Source, Palette, Fonts, Type scale собраны. Модель пишет шапку (метки ${MARK}) и три компонента на место «ВСТАВИТЬ СЮДА».
Значения в :root (поправь, если замер ошибся в роли):
${vals.map(([k, v]) => `  --taste-${k}: ${v}`).join('\n')}
Шрифты: ${[...fonts.found.map(([f]) => f + ' (Google Fonts, подключён)'), ...[...system.keys()].map((f) => f + ' (системный)')].join(', ') || (fonts.missing.length ? 'в Google Fonts не нашлись' : 'веб-шрифтов нет')}${fonts.missing.length ? '; ' + MARK + ' замена: ' + fonts.missing.join(', ') + ' (выбери открытую в Google Fonts, её <link> в <head>, первой в --taste-sans, строка Swaps)' : ''}
Главный заголовок: ${h1 ? `${h1.family} ${h1.weight} ${h1.size}/${h1.lh} ls ${h1.ls}${h1.upper ? ' caps' : ''}, цвет ${toColor(h1.color)?.hex || h1.color} · «${h1.text}»` : 'не снят'}
Главная кнопка: ${glavnoe?.btn ? (({ text, bg, color, radius, padding, size, weight, border }) => `«${text}» фон ${toColor(bg)?.hex || bg}, текст ${toColor(color)?.hex || color}, радиус ${radius}, поля ${padding}, ${size}px ${weight}, рамка ${border}`)(glavnoe.btn) : 'не найдена'}
Первый экран (одна картинка для Signature): ${src}
Наведение снято картинками: ${join(zamer, 'hover-N-rest.png')} и hover-N-hover.png (N из списка ниже; смотреть одну пару, только если сводки мало)
${hovers ? 'Наведение (элемент · переход):\n' + hovers + '\n' : ''}
Сводка замера:
${digestMd.replace(/\n{3,}/g, '\n\n').trim()}`)
}

// ---------- проверка ----------
function nbsp(file) {
  const t = readFileSync(file, 'utf8'); const m = t.match(/<body[^>]*>/i); if (!m) return 0
  const head = t.slice(0, m.index + m[0].length), body = t.slice(m.index + m[0].length)
  const W = /(?<![\p{L}\p{N}-])(а|и|в|к|о|с|у|я|на|но|по|за|из|от|до|об|во|со|не|для) (?=\S)/giu
  let n = 0
  const parts = body.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>)/i)
  for (let i = 0; i < parts.length; i += 2) {
    parts[i] = parts[i].replace(W, (_, w) => { n++; return w + '\u00a0' }).replace(/(\d) (?=[₽$%])/g, (_, a) => { n++; return a + ' ' })
  }
  writeFileSync(file, head + parts.join(''))
  return n
}

function proverka(dir) {
  const file = dir.endsWith('.html') ? resolve(dir) : join(resolve(dir), 'index.html')
  if (!existsSync(file)) die(1, `Нет файла ${file}`)
  const problems = []
  const html = readFileSync(file, 'utf8')
  const marks = html.split('\n').filter((l) => l.includes(MARK) || l.includes('ВСТАВИТЬ СЮДА')).map((l) => l.trim().slice(0, 100))
  marks.forEach((l) => problems.push('Не заполнено: ' + l))
  if (existsSync(join(dirname(file), 'source.png')) && !existsSync(join(dirname(file), '.gitignore'))) problems.push('Нет .gitignore с source.* рядом с холстом')
  const shots = join(tmpdir(), 'taste-proverka-' + Date.now())
  const r = node([MEASURE, 'check', file, shots], 240)
  const outp = (r.stdout || '') + (r.stderr || '')
  const fix = outp.match(/\nFix:\n([\s\S]*?)(\n\n|$)/)
  const look = outp.match(/\nLook at:\n([\s\S]*?)(\n\n|$)/)
  if (fix) problems.push(...fix[1].split('\n').map((l) => l.replace(/^- /, '')))
  if (r.status !== 0 && !fix && !/No problems/.test(outp)) problems.push('Проверка движка не запустилась (код ' + r.status + '): ' + outp.trim().split('\n').slice(-3).join(' / '))
  // Неразрывные пробелы только на чистом холсте: иначе следующая правка модели не найдёт свой текст.
  if (problems.length) console.log('ИСПРАВИТЬ:\n' + problems.map((p) => '- ' + p).join('\n'))
  else console.log(`No problems. Неразрывных пробелов поставлено: ${nbsp(file)}`)
  if (look) console.log('Посмотреть (не обязательно):\n' + look[1])
  console.log(`Снимки компонентов поштучно: ${shots}`)
  process.exit(problems.length ? 1 : 0)
}

// ---------- запуск ----------
const a = process.argv.slice(2)
const flag = (k) => { const i = a.indexOf(k); if (i < 0) return null; const v = a[i + 1]; a.splice(i, 2); return v }
const has = (k) => { const i = a.indexOf(k); if (i < 0) return false; a.splice(i, 1); return true }
if (a[0] === 'proverka' && a[1]) proverka(a[1])
else {
  const opts = { slug: flag('--slug'), zamer: flag('--zamer'), zanovo: has('--zanovo') }
  if (a.length < 2 || !/^https?:\/\//.test(a[0])) die(1, 'node sobrat.mjs <https://сайт> <папка проекта> [--slug имя] [--zanovo]\nnode sobrat.mjs proverka <папка холста>')
  sobrat(a[0], a[1], opts).catch((e) => die(1, 'Ошибка: ' + e.message))
}
