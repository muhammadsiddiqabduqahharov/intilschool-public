import { tr } from "../../shared/text"
/** "Chrome · Windows" instead of a raw User-Agent string. */
export function describeDevice(userAgent: string) {
  if (!userAgent) return tr("Noma’lum qurilma")
  const browser = /Edg\//.test(userAgent) ? "Edge"
    : /OPR\/|Opera/.test(userAgent) ? "Opera"
    : /YaBrowser/.test(userAgent) ? "Yandex"
    : /Firefox\//.test(userAgent) ? "Firefox"
    : /Chrome\//.test(userAgent) ? "Chrome"
    : /Safari\//.test(userAgent) ? "Safari"
    : "Brauzer"
  const system = /iPhone/.test(userAgent) ? "iPhone"
    : /iPad/.test(userAgent) ? "iPad"
    : /Android/.test(userAgent) ? "Android"
    : /Windows/.test(userAgent) ? "Windows"
    : /Mac OS X|Macintosh/.test(userAgent) ? "macOS"
    : /Linux/.test(userAgent) ? "Linux"
    : tr("noma’lum tizim")
  return `${browser} · ${system}`
}
