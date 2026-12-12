import sharp from 'sharp'
import { MAX_IMAGE_BYTES } from '../../shared/image-limits'

export async function validatedEvidence(value: string) {
  if (!value) return ''
  const match = value.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/)
  if (!match) throw new Error('INVALID_IMAGE')
  const bytes = Buffer.from(match[2], 'base64')
  if (bytes.length > MAX_IMAGE_BYTES) throw new Error('INVALID_IMAGE')
  const image = sharp(bytes, { limitInputPixels: 16_000_000, animated: false })
  const info = await image.metadata()
  if (info.format !== match[1] || (info.pages ?? 1) > 1) throw new Error('INVALID_IMAGE')
  // Decode/re-encode strips metadata and rejects bytes that merely spoof a MIME label.
  const clean = await image.rotate().resize(1600,1600,{fit:'inside',withoutEnlargement:true}).webp({quality:85}).toBuffer()
  return `data:image/webp;base64,${clean.toString('base64')}`
}

