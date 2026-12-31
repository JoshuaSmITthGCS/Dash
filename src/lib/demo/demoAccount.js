/**
 * The account every signed-out visitor sees. It has no Firebase session, so there is no token
 * that could reach the owner's data. `cloudStore.js` recognises this uid and keeps its reads and
 * writes in memory, which means a visitor can try every form and a reload puts it all back.
 */
export const DEMO_UID = 'demo-visitor'

export const DEMO_USER = Object.freeze({
  uid: DEMO_UID,
  isDemo: true,
  email: null,
  getIdToken: () => Promise.reject(new Error('The demo has no cloud session.')),
})

export const DEMO_REFRESH_MESSAGE = 'Data refreshes are switched off in the demo. It shows the latest published prices.'
