import { demoDocuments } from './demoData.js'

/**
 * A tiny in-memory stand-in for the parts of Firestore this app uses. It lives in one browser
 * tab and never touches the network or browser storage.
 */
let documents = null
const listeners = new Set()

const store = () => (documents ??= new Map(Object.entries(demoDocuments())))
const copy = (value) => (value === undefined ? undefined : globalThis.structuredClone(value))

export class DemoRef {
  constructor(kind, path) {
    this.kind = kind
    this.path = path
    this.id = path.slice(path.lastIndexOf('/') + 1)
  }
}

export const demoCollection = (...segments) => new DemoRef('collection', segments.join('/'))
export const demoDoc = (...segments) => new DemoRef('doc', segments.join('/'))
export const demoChild = (collection, id = crypto.randomUUID()) => new DemoRef('doc', `${collection.path}/${id}`)

function documentSnapshot(ref) {
  const data = copy(store().get(ref.path))
  return { id: ref.id, ref, exists: () => data !== undefined, data: () => data }
}

function collectionSnapshot(ref) {
  const prefix = `${ref.path}/`
  const docs = [...store().keys()]
    .filter((path) => path.startsWith(prefix) && !path.slice(prefix.length).includes('/'))
    .map((path) => documentSnapshot(new DemoRef('doc', path)))
  return { docs, size: docs.length, empty: !docs.length, forEach: (visit) => docs.forEach(visit) }
}

export const demoRead = (ref) => (ref.kind === 'doc' ? documentSnapshot(ref) : collectionSnapshot(ref))

export function demoListen(ref, onNext) {
  const listener = { ref, onNext, active: true }
  listeners.add(listener)
  // Firestore never answers in the same tick, and callers rely on having the unsubscribe first.
  globalThis.queueMicrotask(() => { if (listener.active) onNext(demoRead(ref)) })
  return () => { listener.active = false; listeners.delete(listener) }
}

const applied = (current, updates) => {
  const next = { ...current }
  for (const [key, value] of Object.entries(updates)) {
    if (value?.demoIncrement !== undefined) next[key] = (Number(next[key]) || 0) + value.demoIncrement
    else if (value !== undefined) next[key] = copy(value)
  }
  return next
}

/** Applies `[{ kind: 'set' | 'delete', ref, data, merge }]` as one change. */
export function demoWrite(operations) {
  for (const { kind, ref, data, merge } of operations) {
    if (kind === 'delete') store().delete(ref.path)
    else store().set(ref.path, applied(merge ? store().get(ref.path) : {}, data))
  }
  const touched = ({ ref }) => operations.some((operation) => operation.ref.path === ref.path
    || operation.ref.path.startsWith(`${ref.path}/`))
  for (const listener of [...listeners]) {
    if (touched(listener)) globalThis.queueMicrotask(() => { if (listener.active) listener.onNext(demoRead(listener.ref)) })
  }
}

export function resetDemoStore() {
  documents = null
}
