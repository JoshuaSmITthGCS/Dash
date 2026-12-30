import { useRef, useState } from 'react'

const EDGE = 70
const STEP = 18

const targetAt = (x, y) => document.elementFromPoint?.(x, y)?.closest('[data-drop]')?.dataset.drop ?? null

/**
 * Drag with a mouse or a finger. The browser's own drag and drop does not work on touch screens.
 * ``bind(payload)`` goes on the thing being dragged, and anything with ``data-drop`` can take it.
 * A press that does not move stays an ordinary click.
 */
export function useDrag(onDrop, onClick) {
  const [drag, setDrag] = useState(null)
  const press = useRef(null)
  const moved = useRef(false)
  const bind = (payload) => ({
    onPointerDown: (event) => {
      if (event.button > 0) return
      event.preventDefault() // or the page's text gets selected as the pointer travels
      moved.current = false
      press.current = { payload, x: event.clientX, y: event.clientY }
      event.currentTarget.setPointerCapture?.(event.pointerId)
    },
    onPointerMove: (event) => {
      const start = press.current
      if (!start) return
      const { clientX: x, clientY: y } = event
      if (!moved.current && Math.hypot(x - start.x, y - start.y) < 6) return
      moved.current = true
      // Carrying something to the edge of the screen scrolls the page along with it.
      if (y < EDGE) window.scrollBy?.(0, -STEP)
      else if (y > window.innerHeight - EDGE) window.scrollBy?.(0, STEP)
      setDrag({ payload: start.payload, x, y, over: targetAt(x, y) })
    },
    onPointerUp: (event) => {
      const start = press.current
      press.current = null
      setDrag(null)
      const over = moved.current && targetAt(event.clientX, event.clientY)
      if (start && over) onDrop(start.payload, over)
    },
    onPointerCancel: () => { press.current = null; setDrag(null) },
    onClick: () => {
      if (!moved.current) onClick?.(payload)
      moved.current = false
    },
  })
  return { drag, bind }
}
