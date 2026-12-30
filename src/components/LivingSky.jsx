import { useEffect, useRef } from 'react'
import { createSky } from '../lib/skyRenderer.js'
import { moodFor, skyHour, useDayMove } from '../lib/skyMood.js'

export const HOME_LAND = 0.3
const PAGE_LAND = 0.22
const FRAME_MS = 1000 / 24
// The shader is priced per pixel, so large and high-density screens draw smaller and scale up.
const MAX_PIXELS = 1_000_000

export const PAPER_LAND = 0.24

const channels = (hex) => [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255)

/** The moving sky. Calls `onUnavailable` where WebGL is missing so the page can draw another backdrop. */
export default function LivingSky({ home, framed = false, scene, ground, weather, time, animate, onUnavailable }) {
  const canvasRef = useRef(null)
  const day = useDayMove()
  const settings = useRef({})
  settings.current = { mood: moodFor(weather ? day : null), time }
  const redraw = useRef(null)
  const failed = useRef(onUnavailable)
  failed.current = onUnavailable

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || typeof ResizeObserver === 'undefined') return undefined
    const shapes = [scene?.portfolio, ...(scene?.ridges || []).map((row) => row.shape)].filter(Boolean)
    const sky = createSky(canvas, shapes, { land: framed ? PAPER_LAND : home ? HOME_LAND : PAGE_LAND, ground: channels(ground), aside: !home && !framed })
    if (!sky) { failed.current?.(); return undefined }
    let frame = 0
    let last = 0
    let visible = true
    let mood = settings.current.mood
    const paint = (now) => {
      // Weather eases in rather than cutting, but only while the sky is moving anyway.
      mood = animate ? mood + (settings.current.mood - mood) * 0.05 : settings.current.mood
      sky.draw({ hour: skyHour(settings.current.time), mood, time: 31 + now / 1000 })
    }
    const loop = (now) => {
      if (now - last >= FRAME_MS) { last = now; paint(now) }
      frame = requestAnimationFrame(loop)
    }
    const restart = () => {
      cancelAnimationFrame(frame)
      frame = animate && visible && !document.hidden ? requestAnimationFrame(loop) : 0
    }
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height) return
      const scale = Math.min(window.devicePixelRatio || 1, Math.sqrt(MAX_PIXELS / (width * height)))
      sky.resize(width * scale, height * scale)
      paint(last)
    }
    redraw.current = () => paint(last)
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    const visibility = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; restart() })
    visibility?.observe(canvas)
    const lost = (event) => { event.preventDefault(); failed.current?.() }
    canvas.addEventListener('webglcontextlost', lost)
    document.addEventListener('visibilitychange', restart)
    // A still sky has to keep up with the clock too.
    const clock = setInterval(() => { if (!frame) paint(last) }, 120_000)
    resize()
    restart()
    return () => {
      cancelAnimationFrame(frame)
      clearInterval(clock)
      resizeObserver.disconnect()
      visibility?.disconnect()
      canvas.removeEventListener('webglcontextlost', lost)
      document.removeEventListener('visibilitychange', restart)
      redraw.current = null
      sky.dispose()
    }
  }, [home, framed, scene, ground, animate])

  useEffect(() => { redraw.current?.() }, [day, weather, time])

  return <canvas ref={canvasRef} />
}
