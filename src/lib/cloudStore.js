import * as firestore from 'firebase/firestore'
import { DEMO_UID } from './demo/demoAccount.js'
import {
  DemoRef, demoChild, demoCollection, demoDoc, demoListen, demoRead, demoWrite,
} from './demo/demoStore.js'

/**
 * The one door to saved data. Everything under the demo visitor's uid stays in memory; every
 * other path goes to Firestore unchanged. Hooks import these instead of `firebase/firestore`,
 * so no screen has to know which kind of account it is showing.
 */
const isDemo = (ref) => ref instanceof DemoRef
const isDemoPath = (segments) => segments[1] === DEMO_UID

export const collection = (parent, ...segments) =>
  (isDemoPath(segments) ? demoCollection(...segments) : firestore.collection(parent, ...segments))

export function doc(parent, ...segments) {
  if (isDemo(parent)) return demoChild(parent, ...segments)
  return isDemoPath(segments) ? demoDoc(...segments) : firestore.doc(parent, ...segments)
}

export const getDoc = async (ref) => (isDemo(ref) ? demoRead(ref) : firestore.getDoc(ref))
export const getDocs = async (ref) => (isDemo(ref) ? demoRead(ref) : firestore.getDocs(ref))

export const onSnapshot = (ref, onNext, onError) =>
  (isDemo(ref) ? demoListen(ref, onNext) : firestore.onSnapshot(ref, onNext, onError))

export async function setDoc(ref, data, options) {
  if (isDemo(ref)) return demoWrite([{ kind: 'set', ref, data, merge: options?.merge }])
  return options ? firestore.setDoc(ref, data, options) : firestore.setDoc(ref, data)
}

export async function updateDoc(ref, data) {
  if (isDemo(ref)) return demoWrite([{ kind: 'set', ref, data, merge: true }])
  return firestore.updateDoc(ref, data)
}

export async function deleteDoc(ref) {
  return isDemo(ref) ? demoWrite([{ kind: 'delete', ref }]) : firestore.deleteDoc(ref)
}

/** Adds to a number already stored at `ref`, without reading it first. */
export const incrementField = (ref, field, amount) => updateDoc(ref, {
  [field]: isDemo(ref) ? { demoIncrement: amount } : firestore.increment(amount),
})

export function writeBatch(db) {
  const operations = []
  let batch = null
  const real = () => (batch ??= firestore.writeBatch(db))
  return {
    set(ref, data, options) {
      if (isDemo(ref)) operations.push({ kind: 'set', ref, data, merge: options?.merge })
      else if (options) real().set(ref, data, options)
      else real().set(ref, data)
    },
    delete(ref) {
      if (isDemo(ref)) operations.push({ kind: 'delete', ref })
      else real().delete(ref)
    },
    async commit() {
      if (operations.length) demoWrite(operations)
      if (batch) await batch.commit()
    },
  }
}
