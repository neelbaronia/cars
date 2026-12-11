import { execFileSync } from 'node:child_process'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const WORK_DIR = path.join(ROOT, 'exports', 'sizzle-work-720-v4')
const SOURCE_URL = process.env.SIZZLE_URL || 'http://127.0.0.1:5174'
const RESUME = process.env.SIZZLE_RESUME === '1'
const RECAPTURE = new Set((process.env.SIZZLE_RECAPTURE || '').split(',').filter(Boolean))
const VIEWPORT = { width: 1280, height: 720 }
const PLAYWRIGHT_URL = new URL('../../flight/node_modules/playwright/index.mjs', import.meta.url)
const { chromium } = await import(PLAYWRIGHT_URL.href)

await mkdir(WORK_DIR, { recursive: true })
const existingEntries = new Set(await readdir(WORK_DIR))
for (const entry of existingEntries) {
  if (!RESUME && (entry.endsWith('.webm') || entry === 'outro.png' || entry === 'cars-sizzle-v4-metadata.json')) {
    await rm(path.join(WORK_DIR, entry), { force: true })
  }
}

const metadata = RESUME && existingEntries.has('cars-sizzle-v4-metadata.json')
  ? JSON.parse(await readFile(path.join(WORK_DIR, 'cars-sizzle-v4-metadata.json'), 'utf8'))
  : {
  sourceUrl: SOURCE_URL,
  viewport: VIEWPORT,
  targetDuration: 45,
  commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
  clips: [],
  recordedAt: new Date().toISOString(),
  }
if (RECAPTURE.size > 0) {
  metadata.clips = metadata.clips.filter(({ name }) => !RECAPTURE.has(name))
}
metadata.targetDuration = 45

function cleanText(value) {
  return String(value).replace(/\s+/g, ' ').trim()
}

async function showCaption(page, { kicker, title, subtitle, accent = '#f2c94d' }) {
  await page.evaluate(({ kicker, title, subtitle, accent }) => {
    document.getElementById('sizzle-caption')?.remove()
    const card = document.createElement('aside')
    card.id = 'sizzle-caption'
    card.innerHTML = '<small></small><strong></strong><span></span>'
    card.querySelector('small').textContent = kicker
    card.querySelector('strong').textContent = title
    card.querySelector('span').textContent = subtitle
    Object.assign(card.style, {
      position: 'fixed',
      zIndex: '2147483647',
      top: '158px',
      right: '24px',
      width: '420px',
      display: 'grid',
      gap: '7px',
      padding: '16px 18px 17px',
      borderLeft: `8px solid ${accent}`,
      background: 'rgba(38, 72, 80, .97)',
      boxShadow: '8px 9px 0 rgba(239, 167, 187, .92)',
      color: '#fffaf1',
      pointerEvents: 'none',
    })
    Object.assign(card.querySelector('small').style, {
      color: accent,
      font: '700 11px/1.2 "DM Mono", monospace',
      letterSpacing: '.11em',
      textTransform: 'uppercase',
    })
    Object.assign(card.querySelector('strong').style, {
      font: '800 28px/1.02 Fraunces, Georgia, serif',
      letterSpacing: '-.025em',
      textTransform: 'uppercase',
    })
    Object.assign(card.querySelector('span').style, {
      color: '#d7e5e3',
      font: '600 13px/1.35 "DM Sans", sans-serif',
    })
    const style = document.createElement('style')
    style.id = 'sizzle-cursor-style'
    style.textContent = '* { cursor: none !important; }'
    if (!document.getElementById(style.id)) document.head.append(style)
    document.body.append(card)
  }, { kicker, title, subtitle, accent })
}

async function showTraceState(page, label, detail, color) {
  await page.evaluate(({ label, detail, color }) => {
    let card = document.getElementById('sizzle-trace-state')
    if (!card) {
      card = document.createElement('aside')
      card.id = 'sizzle-trace-state'
      card.innerHTML = '<small>Live trace</small><strong></strong><span></span>'
      Object.assign(card.style, {
        position: 'fixed', zIndex: '2147483646', top: '158px', left: '24px', width: '320px',
        display: 'grid', gap: '5px', padding: '13px 15px', borderLeft: '7px solid var(--trace-color)',
        background: 'rgba(255, 248, 233, .96)', boxShadow: '6px 7px 0 rgba(48, 78, 84, .22)',
        color: '#304e54', pointerEvents: 'none',
      })
      Object.assign(card.querySelector('small').style, {
        font: '700 10px/1.2 "DM Mono", monospace', letterSpacing: '.1em', textTransform: 'uppercase',
      })
      Object.assign(card.querySelector('strong').style, {
        font: '800 23px/1 Fraunces, Georgia, serif', textTransform: 'uppercase',
      })
      Object.assign(card.querySelector('span').style, {
        color: '#5b6f72', font: '600 12px/1.35 "DM Sans", sans-serif',
      })
      document.body.append(card)
    }
    card.style.setProperty('--trace-color', color)
    card.querySelector('small').style.color = color
    card.querySelector('strong').textContent = label
    card.querySelector('span').textContent = detail
  }, { label, detail, color })
}

async function ensureScene(page, label) {
  await page.locator('canvas').first().waitFor({ state: 'visible', timeout: 15_000 })
  await page.waitForTimeout(650)
  const fallback = page.getByText('Retry 3D view')
  if (await fallback.isVisible().catch(() => false)) throw new Error(`${label}: WebGL fallback is visible`)
}

async function captureClip(browser, spec) {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    colorScheme: 'light',
    recordVideo: { dir: WORK_DIR, size: VIEWPORT },
  })
  const page = await context.newPage()
  const video = page.video()
  let contextClosed = false
  const createdAt = performance.now()
  const consoleErrors = []
  page.on('console', (message) => {
    if (message.type() === 'error' || message.text().includes('Context Lost')) consoleErrors.push(message.text())
  })
  page.on('pageerror', (error) => consoleErrors.push(error.message))

  try {
    await page.goto(`${SOURCE_URL}/#${spec.hash}`, { waitUntil: 'networkidle' })
    if (spec.hash === 'engine') await page.waitForTimeout(900)
    else await ensureScene(page, spec.name)
    await spec.setup?.(page)
    await page.waitForTimeout(700)
    await showCaption(page, spec.caption)
    await page.waitForTimeout(350)
    await spec.beforeCapture?.(page)

    const trimStart = (performance.now() - createdAt) / 1000
    const actionStarted = performance.now()
    await spec.perform?.(page)
    const remainder = spec.duration * 1000 - (performance.now() - actionStarted)
    if (remainder > 0) await page.waitForTimeout(remainder)
    await page.waitForTimeout(350)

    if (await page.getByText('Retry 3D view').isVisible().catch(() => false)) {
      throw new Error(`${spec.name}: WebGL context was lost during capture`)
    }
    const rawName = `raw-${spec.name}.webm`
    await context.close()
    contextClosed = true
    const temporaryPath = await video.path()
    await rename(temporaryPath, path.join(WORK_DIR, rawName))

    metadata.clips.push({
      name: spec.name,
      file: rawName,
      trimStart: Number(trimStart.toFixed(3)),
      duration: spec.duration,
      caption: {
        kicker: cleanText(spec.caption.kicker),
        title: cleanText(spec.caption.title),
        subtitle: cleanText(spec.caption.subtitle),
      },
      consoleErrors,
    })
    metadata.clips.sort((left, right) => (
      clips.findIndex(({ name }) => name === left.name)
      - clips.findIndex(({ name }) => name === right.name)
    ))
    await writeFile(
      path.join(WORK_DIR, 'cars-sizzle-v4-metadata.json'),
      `${JSON.stringify(metadata, null, 2)}\n`,
    )
    process.stdout.write(`captured ${spec.name} (${spec.duration.toFixed(1)}s)\n`)
  } catch (error) {
    if (!contextClosed) await context.close().catch(() => {})
    throw error
  }
}

const clips = [
  {
    name: 'engine-hook', hash: 'engine', duration: 2.5,
    caption: {
      kicker: 'Fuel · force · motion',
      title: 'How a car works',
      subtitle: 'From one drop of fuel to a moving machine.',
    },
  },
  {
    name: 'engine-burn', hash: 'engine', duration: 4.5,
    setup: async (page) => {
      await page.locator('button').filter({ hasText: 'FORCE + HEAT' }).click()
    },
    caption: {
      kicker: '01 · Engine mechanics',
      title: 'A controlled burn becomes rotation',
      subtitle: 'Pressure pushes the piston. The connecting rod turns the crank.',
    },
  },
  {
    name: 'four-cylinder', hash: 'motion', duration: 3.5,
    setup: async (page) => {
      await page.locator('[data-part-id="engine"]').click()
      await page.locator('.motion-cylinder-summary').waitFor({ state: 'visible' })
    },
    caption: {
      kicker: 'Inline-four · firing 1–3–4–2',
      title: 'Four cylinders stagger the push',
      subtitle: 'One power event every 180° keeps crankshaft torque steadier.',
    },
  },
  {
    name: 'whole-drivetrain', hash: 'motion', duration: 3.5,
    setup: async (page) => {
      await page.locator('input[type="range"]').first().fill('76')
    },
    perform: async (page) => {
      for (const part of ['metering', 'engine', 'gearbox', 'shaft', 'tires']) {
        await page.locator(`[data-part-id="${part}"]`).hover()
        await page.waitForTimeout(620)
      }
    },
    caption: {
      kicker: '02 · One live mechanical chain',
      title: 'Engine → gears → shaft → tires → road',
      subtitle: 'Torque matters only when the tires can push against the ground.',
    },
  },
  {
    name: 'gear-shift', hash: 'motion', duration: 5.5,
    setup: async (page) => {
      await page.locator('[data-part-id="gearbox"]').click()
      await page.locator('.motion-shift-deck').waitFor({ state: 'visible' })
      await page.addStyleTag({ content: `
        .gearbox-study-label, .gear-ratio-lane { display: none !important; }
        .motion-shift-deck { transform: scale(.86); transform-origin: top left; }
        .demo-pane--motion canvas {
          width: 72% !important; height: 72% !important;
          transform: scale(1.3889); transform-origin: top left;
        }
        @keyframes sizzle-gear-camera {
          from { transform: scale(1.3889); }
          to { transform: scale(1.46); }
        }
        .sizzle-gear-recording .demo-pane--motion canvas {
          animation: sizzle-gear-camera 5.5s ease-in-out both;
        }
      ` })
      await page.waitForTimeout(750)
      await page.mouse.move(1200, 680)
      await page.locator('input[type="range"]').first().fill('100')
      await page.waitForTimeout(20_000)
      await page.evaluate(() => {
        const nativeSetTimeout = window.setTimeout.bind(window)
        window.setTimeout = (callback, delay = 0, ...args) => (
          nativeSetTimeout(callback, Number(delay) * 0.55, ...args)
        )
      })
    },
    beforeCapture: async (page) => {
      await page.evaluate(() => document.documentElement.classList.add('sizzle-gear-recording'))
    },
    perform: async (page) => {
      const secondGear = page.getByRole('button', { name: 'Shift to gear 2' })
      await page.waitForTimeout(250)
      await secondGear.hover()
      await page.waitForTimeout(700)
      await secondGear.evaluate((button) => button.click())
      await page.waitForTimeout(1900)
      await page.mouse.move(1200, 680)
    },
    caption: {
      kicker: 'G1 · A + B → G2 · A + C',
      title: 'Same road speed. Lower engine rpm.',
      subtitle: 'Release one holding path, clamp the taller ratio—then see why an early downshift can over-rev.',
      accent: '#b99be0',
    },
  },
  {
    name: 'differential', hash: 'motion', duration: 5,
    setup: async (page) => {
      await page.locator('[data-part-id="differential"]').click()
      await page.locator('.motion-differential-deck').waitFor({ state: 'visible' })
      await page.addStyleTag({ content: `
        .differential-study-label { display: none !important; }
        .motion-differential-deck { transform: scale(.88); transform-origin: top left; }
      ` })
    },
    perform: async (page) => {
      await page.waitForTimeout(650)
      await page.getByRole('button', { name: /Left turn/i }).click()
    },
    caption: {
      kicker: 'Open differential · carrier = average',
      title: 'Inner wheel slower. Outer wheel faster.',
      subtitle: 'The spider gears allow the axle speeds to split by equal amounts.',
      accent: '#f2c94d',
    },
  },
  {
    name: 'simulator-drive', hash: 'simulator', duration: 4.5,
    perform: async (page) => {
      await page.keyboard.down('w')
      await page.waitForTimeout(2600)
      await page.keyboard.down('d')
      await page.waitForTimeout(900)
      await page.keyboard.up('d')
      await page.keyboard.up('w')
    },
    caption: {
      kicker: '03 · Full car simulator',
      title: 'Now drive the whole machine',
      subtitle: 'The same engine, gearing, steering, grip, and braking stay live.',
      accent: '#77bdd2',
    },
  },
  {
    name: 'simulator-trace', hash: 'simulator', duration: 12,
    setup: async (page) => {
      const traceControls = page.locator('.system-filter')
      await traceControls.getByRole('button', { name: 'Live inputs', exact: true }).click()
      await page.locator('.simulator-controls input[type="range"]').fill('88')
      await page.addStyleTag({ content: `
        .lab-layout--cake-box { grid-template-columns: minmax(0, 1fr) !important; }
        .lab-layout--cake-box > .lesson-pane, .sim-command-trace { display: none !important; }
      ` })
      await showTraceState(page, 'Live inputs', 'Driver commands light their mechanical paths.', '#76569b')
      await page.waitForTimeout(700)
      await page.evaluate(() => document.activeElement?.blur())
      await page.keyboard.down('ArrowUp')
      await page.waitForTimeout(850)
      await page.keyboard.up('ArrowUp')
      await page.keyboard.down('ArrowRight')
      await page.waitForTimeout(350)
      await page.keyboard.up('ArrowRight')
      await page.keyboard.down('w')
      await page.waitForTimeout(6000)
      await page.keyboard.up('w')
    },
    perform: async (page) => {
      const traceControls = page.locator('.system-filter')
      const activateTrace = async (name, detail, color) => {
        await traceControls.locator('button').filter({ hasText: name }).evaluate((button) => button.click())
        await showTraceState(page, name, detail, color)
      }
      await page.keyboard.down('w')
      await page.waitForTimeout(1500)
      await activateTrace('Fuel', 'Tank → pump → rail → injectors.', '#d2a51f')
      await page.waitForTimeout(2000)
      await activateTrace('Drivetrain', 'Crank → gearbox → shaft → rear wheels.', '#76569b')
      await page.waitForTimeout(2500)
      await activateTrace('Steering', 'Wheel → rack → tie rods → front wheels.', '#2f9a96')
      await page.keyboard.down('a')
      await page.waitForTimeout(2500)
      await page.keyboard.up('a')
      await activateTrace('Hydraulics', 'Pedal → master cylinder → four calipers.', '#287f98')
      await page.keyboard.up('w')
      await page.keyboard.down('s')
      await page.waitForTimeout(2000)
      await page.keyboard.up('s')
      await activateTrace('All traces', 'Every live system, together.', '#efa7bb')
      await page.waitForTimeout(1500)
    },
    caption: {
      kicker: 'Aerial x-ray · live city drive',
      title: 'Pull it apart. Toggle every system.',
      subtitle: 'Fuel, drivetrain, steering, and hydraulics light up in quick succession.',
      accent: '#efa7bb',
    },
  },
]

const browser = await chromium.launch({
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

try {
  for (const clip of clips) {
    if (RESUME && !RECAPTURE.has(clip.name) && metadata.clips.some(({ name }) => name === clip.name)
      && existingEntries.has(`raw-${clip.name}.webm`)) {
      process.stdout.write(`reusing ${clip.name}\n`)
      continue
    }
    let lastError
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        await captureClip(browser, clip)
        lastError = null
        break
      } catch (error) {
        lastError = error
        process.stdout.write(`retrying ${clip.name} after attempt ${attempt}: ${error.message}\n`)
        await new Promise((resolve) => setTimeout(resolve, 900))
      }
    }
    if (lastError) throw lastError
  }
} finally {
  await browser.close()
}

const outroBrowser = await chromium.launch({ headless: true })
try {
  const outro = await outroBrowser.newPage({ viewport: VIEWPORT })
  await outro.setContent(`<!doctype html><html><head><style>
    *{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;overflow:hidden}
    body{display:grid;place-items:center;background:#27464f;color:#fffaf1;font-family:Arial,sans-serif}
    body:before,body:after{content:"";position:fixed;width:430px;height:115px;transform:rotate(-8deg)}
    body:before{top:-34px;left:-80px;background:#e6543f}body:after{right:-90px;bottom:-36px;background:#77bdd2}
    main{position:relative;width:920px;padding:70px 80px;border:2px solid rgba(255,250,241,.32);text-align:center}
    main:before{content:"";position:absolute;top:-18px;right:72px;width:190px;height:20px;background:#f2c94d}
    small{display:block;margin-bottom:18px;color:#f2c94d;font:700 17px/1 monospace;letter-spacing:.16em;text-transform:uppercase}
    h1{max-width:800px;margin:0 auto 22px;font:800 64px/.94 Georgia,serif;letter-spacing:-.04em;text-transform:uppercase}
    p{margin:0;color:#d7e5e3;font-size:23px;font-weight:700}b{color:#efa7bb}
    footer{margin-top:40px;font:700 15px/1.4 monospace;letter-spacing:.08em;text-transform:uppercase}
  </style></head><body><main><small>Fuel · force · motion</small><h1>Explore every moving part</h1><p>Drive the lesson at <b>cars.nbaronia.com</b></p><footer>github.com/neelbaronia/cars</footer></main></body></html>`)
  await outro.screenshot({ path: path.join(WORK_DIR, 'outro.png') })
  await outro.close()
} finally {
  await outroBrowser.close()
}

await writeFile(
  path.join(WORK_DIR, 'cars-sizzle-v4-metadata.json'),
  `${JSON.stringify(metadata, null, 2)}\n`,
)
process.stdout.write(`wrote ${path.join(WORK_DIR, 'cars-sizzle-v4-metadata.json')}\n`)
