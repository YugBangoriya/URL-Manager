// Completes an address for opening only. The saved text is never changed.
// example.com  -> https://example.com
// me@site.com  -> mailto:me@site.com
// Anything else is returned exactly as it is.
const EMAIL = /^[^\s@/:]+@[^\s@/:]+\.[a-z]{2,}$/i
const WEBSITE = /^([a-z0-9\u00a1-\uffff-]+\.)+[a-z\u00a1-\uffff]{2,}(:\d+)?([/?#]\S*)?$/i

export function fullAddress(value) {
  const v = String(value ?? '').trim()
  if (EMAIL.test(v)) return 'mailto:' + v
  if (WEBSITE.test(v)) return 'https://' + v
  return value
}
