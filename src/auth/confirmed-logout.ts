import { tr } from "../../shared/text"
// Clear local state only after the server has confirmed session invalidation.
export async function confirmedLogout(send: () => Promise<unknown>, isExpired: (error: unknown) => boolean, clear: () => void) {
  try {
    await send()
  } catch (error) {
    if (!isExpired(error)) throw new Error(tr("Tizimdan chiqish tasdiqlanmadi. Internetni tekshirib, qayta urinib ko‘ring; sessiyangiz hali ochiq bo‘lishi mumkin."))
  }
  clear()
}
