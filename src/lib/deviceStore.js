import { useCallback, useState } from 'react'

function read(key, fallback) {
  try {
    const stored = JSON.parse(localStorage.getItem(key))
    return stored ?? fallback
  } catch { return fallback }
}

/**
 * State kept in this browser only. Notes and saved screens stay off the cloud on purpose: the
 * site signs every visitor in to the same workspace, so anything stored there is not private.
 */
export function useDeviceStore(key, fallback) {
  const [value, setValue] = useState(() => read(key, fallback))
  const save = useCallback((next) => {
    setValue(next)
    try { localStorage.setItem(key, JSON.stringify(next)); return true } catch { return false }
  }, [key])
  return [value, save]
}

/** Today as the reader's own calendar has it, so "today's" pick does not flip mid-evening. */
export function localDay(now = new Date()) {
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}
