# Public demo and owner sign-in

Anyone who opens the site without signing in gets the whole app with a made-up portfolio. They can
add, sell, edit and delete; it all happens in their own tab and a reload resets it. The owner signs
in at `/sign-in` with a one-time emailed link and sees the real account. The device stays signed in
until they sign out in Settings. A password works too.

The emailed link needs two settings in Firebase, under Authentication: Sign-in method >
Email/Password > **Email link (passwordless sign-in)** on, and the site's address in Settings >
Authorized domains. An address without an account is refused and nothing is kept for it.

## How it stays separate

- `FirebaseAuthContext.jsx` gives signed-out visitors `DEMO_USER`. It has no token, so it cannot
  call Firestore or a Netlify function as anyone.
- Hooks import Firestore calls from `src/lib/cloudStore.js`. Anything under the demo uid goes to an
  in-memory store (`src/lib/demo/demoStore.js`); every other path goes to Firestore.
- The sample investor is in `src/lib/demo/demoData.js`. Keep its tickers inside `portfolio_symbols`
  (`pipeline/config/advisor_universe.json`) so they always have a price history. A test checks this.
- Data refreshes, live quotes, push alerts and Fidelity orders are switched off in the demo.

## Switching over from the old open session

The site used to sign every visitor in as the owner through `solo-session.mjs`. Deleting that
function is not enough: earlier Netlify deploys keep their own copy of it at their own addresses,
and sessions already handed out renew themselves. Do these in order after the change is live:

1. Deploy the rules: `firebase deploy --only firestore:rules`. They refuse custom-token sessions.
2. Replace the service account key. In Google Cloud, create a new key for the Firebase service
   account, put it in `FIREBASE_SERVICE_ACCOUNT_JSON` in Netlify, in the GitHub Actions secrets,
   and in `.env.local` on the computer that runs the order bot. Redeploy the site, check that it
   works, then delete the old key. This is what disables the old copies of the function.
3. On `/sign-in`, choose "Use a password instead" and set a new password from the emailed link. This also ends every existing session. Do it
   last, because an old session could change the password until the old key is gone. If the link
   says password sign-in is off, turn on Email/Password under Authentication in Firebase.
4. Open the site in a private window. It should say Demo.

## What is still public

The repository and the site still contain the owner's real August 2026 Fidelity positions:
`public/holdings/fidelity-2026-08-25.json`, `src/lib/referencePortfolio.js` and
`src/lib/referenceCashFlows.js`. The demo never shows them, but anyone can open the files.
