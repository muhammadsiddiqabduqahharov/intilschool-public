import { encryptBackup, decryptBackup } from './backup-crypto'
import { api } from './api'

const chunkSize = 512 * 1024
function base64(bytes: Uint8Array) {
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

export async function downloadRecoveryBackup(currentPassword: string, backupPassword: string) {
  const transfer = await api<{ transferId: string; chunkCount: number; filename: string }>('/backups/recovery-export', { method: 'POST', body: JSON.stringify({ currentPassword }) })
  try {
    const chunks: BlobPart[] = []
    for (let i = 0; i < transfer.chunkCount; i++) {
      const chunk = await api<{ data: string }>(`/backups/transfers/${transfer.transferId}/${i}`)
      chunks.push(Uint8Array.from(atob(chunk.data), (char) => char.charCodeAt(0)))
    }
    const encrypted=await encryptBackup(new Uint8Array(await new Blob(chunks).arrayBuffer()),backupPassword)
    const url = URL.createObjectURL(encrypted)
    const anchor = document.createElement('a')
    anchor.href = url; anchor.download = transfer.filename + ".intil"
    document.body.appendChild(anchor); anchor.click(); anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  } finally { await api(`/backups/transfers/${transfer.transferId}`, { method: 'DELETE' }).catch(() => {}) }
}

export async function restoreBackupFile(file: File, currentPassword: string, confirmation: string, progress: (value: number) => void, backupPassword: string, verifyOnly = false) {
  file = await decryptBackup(file, backupPassword)
  const count = Math.ceil(file.size / chunkSize)
  const transfer = await api<{ transferId: string }>('/backups/upload', { method: 'POST', body: JSON.stringify({ chunkCount: count }) })
  try {
    for (let i = 0; i < count; i++) {
      const bytes = new Uint8Array(await file.slice(i * chunkSize, (i + 1) * chunkSize).arrayBuffer())
      await api(`/backups/transfers/${transfer.transferId}/${i}`, { method: 'PUT', body: JSON.stringify({ data: base64(bytes) }) })
      progress(Math.round((i + 1) / count * 100))
    }
    return await api<{ message: string; checksum?: string }>(verifyOnly ? '/backups/verify' : '/backups/restore', { method: 'POST', body: JSON.stringify({ transferId: transfer.transferId, currentPassword, confirmation }) })
  } catch (error) {
    await api(`/backups/transfers/${transfer.transferId}`, { method: 'DELETE' }).catch(() => {})
    throw error
  }
}
