export function readCookie(cookieHeader, name) {
  const prefix = `${name}=`
  const item = cookieHeader?.split(';').map((part) => part.trim()).find((part) => part.startsWith(prefix))
  if (!item) return null
  try {
    return decodeURIComponent(item.slice(prefix.length))
  } catch {
    return null
  }
}
