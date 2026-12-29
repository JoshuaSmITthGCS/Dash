import { useSyncExternalStore } from 'react'

// The reader's own backdrop photo. Resized in the browser and kept on this device only; it is
// never uploaded, which is also why a look code cannot carry it to another device.
const STORAGE_KEY = 'valuesignal.scene-photo.v1'
const MAX_EDGE = 1920
const MAX_CHARS = 1_800_000
const listeners = new Set()

const read = () => { try { return localStorage.getItem(STORAGE_KEY) || '' } catch { return '' } }
let current = null
const snapshot = () => { if (current === null) current = read(); return current }

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useScenePhoto() {
  return useSyncExternalStore(subscribe, snapshot, () => '')
}

function publish(next) {
  current = next
  listeners.forEach((listener) => listener())
}

export function clearScenePhoto() {
  try { localStorage.removeItem(STORAGE_KEY) } catch { /* storage can be unavailable */ }
  publish('')
}

function loadImage(url) {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('That file could not be read as a picture. Try a JPEG or PNG.'))
    image.src = url
  })
}

export async function saveScenePhoto(file) {
  const url = URL.createObjectURL(file)
  try {
    const image = await loadImage(url)
    for (const [edge, quality] of [[MAX_EDGE, 0.82], [1440, 0.76], [1080, 0.7]]) {
      const scale = Math.min(1, edge / Math.max(image.naturalWidth, image.naturalHeight))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(image.naturalWidth * scale)
      canvas.height = Math.round(image.naturalHeight * scale)
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      const data = canvas.toDataURL('image/jpeg', quality)
      if (data.length > MAX_CHARS) continue
      try {
        localStorage.setItem(STORAGE_KEY, data)
        publish(data)
        return
      } catch { /* over quota: try the next size down */ }
    }
    throw new Error('There is not enough space on this device to keep that photo.')
  } finally { URL.revokeObjectURL(url) }
}
