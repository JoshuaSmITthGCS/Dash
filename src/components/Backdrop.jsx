import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { usePreferences } from '../lib/PreferencesContext.jsx'
import { useSceneData } from '../lib/sceneData.js'
import { useScenePhoto } from '../lib/scenePhoto.js'
import { lookTokens } from '../lib/looks.js'
import LivingSky from './LivingSky.jsx'
import { drawScene, drawStillLayer, isAnimated } from '../lib/sceneRenderer.js'

const FRAME_MS = 1000 / 24

function readColors(dark) {
  const style = getComputedStyle(document.documentElement)
  const token = (name) => style.getPropertyValue(name).trim()
  return {
    dark,
    canvas: token('--surface-canvas-bg'), ink: token('--text-primary'), accent: token('--accent'),
    skyTop: token('--sky-top'), skyLow: token('--sky-low'), glow: token('--sky-glow'), glow2: token('--sky-glow-2'),
    ridge: token('--sky-ridge'), font: token('--font-body') || 'sans-serif',
  }
}

// The land inside a framed picture is part of the picture, so it does not take the page's color.
const PICTURE_LAND = '#0c1a1b'

/**
 * On every page but Home the picture ends where the page's heading does, so the title always
 * sits in the sky and the content always starts on the ground.
 */
function usePageSkyHeight(ref, fixed, pathname) {
  useLayoutEffect(() => {
    const layer = ref.current
    const main = document.getElementById('main-content')
    if (!layer) return undefined
    layer.style.height = ''
    if (fixed || !main || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => {
      const head = main.querySelector('.page-head, .markets-header, .report-empty-state')
      if (!head) return
      const bottom = head.getBoundingClientRect().bottom - layer.getBoundingClientRect().top
      const next = `${Math.round(bottom + 150)}px`
      if (layer.style.height !== next) layer.style.height = next
    }
    const observer = new ResizeObserver(measure)
    observer.observe(main)
    measure()
    return () => observer.disconnect()
  }, [ref, fixed, pathname])
}

/**
 * The picture behind the page. Full screen on Home, the height of the heading elsewhere. It
 * scrolls away with the page, stops drawing when off screen, and holds still for reduced motion.
 */
export default function Backdrop({ home = false, pathname = '/' }) {
  const layerRef = useRef(null)
  const [noSky, setNoSky] = useState(false)
  const { preferences, resolvedTheme } = usePreferences()
  const scene = useSceneData()
  const photo = useScenePhoto()
  const canvasRef = useRef(null)
  const { layout, backdrop, skyWeather, skyTime, backdropMotion, backdropStrength, palette, accentColor, customAccent, typeface, reducedMotion } = preferences
  const kind = (backdrop === 'photo' && !photo) || (backdrop === 'sky' && noSky) ? 'range' : backdrop
  const showPhoto = kind === 'photo'
  const still = !home || !backdropMotion || reducedMotion === 'on'
    || (reducedMotion === 'system' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches))
  const framed = layout === 'paper'
  usePageSkyHeight(layerRef, home || framed, pathname)

  // The heading and menus sit on the picture, so their color depends on which picture it is.
  useLayoutEffect(() => {
    document.documentElement.dataset.scene = kind
    return () => { delete document.documentElement.dataset.scene }
  }, [kind])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext?.('2d')
    if (!ctx || typeof ResizeObserver === 'undefined') return undefined
    const colors = readColors(resolvedTheme === 'dark')
    // Only Classic publishes the sky tokens; another medium has nothing to draw with.
    if (!colors.skyTop || !colors.canvas) return undefined
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const allowed = home && backdropMotion && isAnimated(kind)
      && reducedMotion !== 'on' && !(reducedMotion === 'system' && media?.matches)
    let still = null
    let frame = 0
    let last = 0
    let visible = true
    let size = { width: 0, height: 0 }

    const paint = (time) => {
      if (size.width) drawScene(ctx, size.width, size.height, { kind, scene, colors, time, still })
    }
    const loop = (now) => {
      if (now - last >= FRAME_MS) { last = now; paint(now / 1000) }
      frame = requestAnimationFrame(loop)
    }
    const restart = () => {
      cancelAnimationFrame(frame)
      frame = allowed && visible && !document.hidden ? requestAnimationFrame(loop) : 0
    }
    const resize = () => {
      const { clientWidth: width, clientHeight: height } = canvas
      if (!width || !height || (width === size.width && height === size.height)) return
      size = { width, height }
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      canvas.width = width * ratio
      canvas.height = height * ratio
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      still = null
      if (allowed) {
        const layer = document.createElement('canvas')
        layer.width = canvas.width
        layer.height = canvas.height
        const layerContext = layer.getContext('2d')
        layerContext.setTransform(ratio, 0, 0, ratio, 0, 0)
        if (drawStillLayer(layerContext, width, height, { kind, scene, colors })) still = layer
      }
      paint(last / 1000)
    }
    const resizeObserver = new ResizeObserver(resize)
    resizeObserver.observe(canvas)
    const visibility = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; restart() })
    visibility?.observe(canvas)
    document.addEventListener('visibilitychange', restart)
    resize()
    restart()
    return () => {
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      visibility?.disconnect()
      document.removeEventListener('visibilitychange', restart)
    }
  }, [kind, home, scene, resolvedTheme, palette, accentColor, customAccent, typeface, backdropMotion, reducedMotion])

  return <div ref={layerRef} className={`backdrop${home ? ' backdrop--home' : ''}`} data-kind={kind} aria-hidden="true"
    style={{ '--backdrop-strength': backdropStrength / 100 }}>
    {showPhoto ? <img src={photo} alt="" />
      : kind === 'sky' ? <LivingSky key={`${layout}-${home}`} home={home} framed={framed} scene={scene} ground={framed ? PICTURE_LAND : lookTokens({ palette, mode: resolvedTheme })['--surface-canvas-bg']}
        weather={skyWeather} time={skyTime} animate={!still} onUnavailable={() => setNoSky(true)} />
        : <canvas ref={canvasRef} />}
  </div>
}
