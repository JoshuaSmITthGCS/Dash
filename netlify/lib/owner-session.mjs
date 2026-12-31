/**
 * Whether a verified Firebase token belongs to someone who signed in themselves.
 *
 * The site used to hand every visitor a custom token for the owner's account. Those sessions keep
 * renewing until they are revoked, so a custom token is no longer proof of anything here.
 */
export const signedInDirectly = (token) => {
  const provider = token?.firebase?.sign_in_provider
  return Boolean(provider) && provider !== 'custom'
}

export function allowedEmails(value = process.env.REFRESH_ALLOWED_EMAILS) {
  return new Set((value || '').split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))
}

export const isAllowedOwner = (token, emails = allowedEmails()) =>
  signedInDirectly(token) && Boolean(token.email) && emails.has(token.email.toLowerCase())
