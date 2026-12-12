import { MAX_IMAGE_BYTES } from "../../shared/image-limits"

import { tr } from "../../shared/text"
const allowedImageTypes = new Set(["image/jpeg", "image/png", "image/webp"])

type PrepareImageOptions = {
  maxDimension?: number
  maxSourceBytes?: number
  maxBytes?: number
  quality?: number
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error(tr("Rasm natijasini o‘qib bo‘lmadi.")))
    reader.readAsDataURL(blob)
  })
}

async function loadImage(file: File) {
  if ("createImageBitmap" in window) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
    return {
      source: bitmap as CanvasImageSource,
      width: bitmap.width,
      height: bitmap.height,
      dispose: () => bitmap.close(),
    }
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error(tr("Tanlangan fayl yaroqli rasm emas.")))
      element.src = objectUrl
    })
    return {
      source: image as CanvasImageSource,
      width: image.naturalWidth,
      height: image.naturalHeight,
      dispose: () => URL.revokeObjectURL(objectUrl),
    }
  } catch (error) {
    URL.revokeObjectURL(objectUrl)
    throw error
  }
}

export async function prepareImageUpload(file: File, options: PrepareImageOptions = {}) {
  const {
    maxDimension = 1400,
    maxSourceBytes = 10 * 1024 * 1024,
    maxBytes = MAX_IMAGE_BYTES,
    quality = 0.82,
  } = options

  if (!allowedImageTypes.has(file.type)) throw new Error(tr("Faqat JPG, PNG yoki WebP rasm yuklang."))
  if (file.size > maxSourceBytes) throw new Error(tr("Rasm hajmi 10 MB dan oshmasligi kerak."))

  let decoded: Awaited<ReturnType<typeof loadImage>>
  try {
    decoded = await loadImage(file)
  } catch {
    throw new Error(tr("Tanlangan fayl yaroqli rasm emas."))
  }

  try {
    const scale = Math.min(1, maxDimension / Math.max(decoded.width, decoded.height))
    const canvas = document.createElement("canvas")
    canvas.width = Math.max(1, Math.round(decoded.width * scale))
    canvas.height = Math.max(1, Math.round(decoded.height * scale))
    const context = canvas.getContext("2d", { alpha: false })
    if (!context) throw new Error(tr("Brauzer rasmni qayta ishlay olmadi."))

    context.fillStyle = "#ffffff"
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height)

    const encode = (level: number) => new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => blob ? resolve(blob) : reject(new Error(tr("Rasmni siqib bo‘lmadi."))),
        "image/jpeg",
        level,
      )
    })

    // Step the quality down rather than failing outright: the byte budget here
    // is the same one the API enforces, so anything returned is accepted there.
    let output = await encode(quality)
    for (const level of [0.7, 0.58, 0.45]) {
      if (output.size <= maxBytes) break
      output = await encode(level)
    }
    if (output.size > maxBytes) {
      throw new Error(tr("Rasm siqilgandan keyin ham katta. Kichikroq rasm tanlang."))
    }
    return await blobToDataUrl(output)
  } finally {
    decoded.dispose()
  }
}
