// The server decodes every upload and rejects anything past this size. The
// browser compressor targets the same number so a picture that passes in the
// form is never refused by the API afterwards.
export const MAX_IMAGE_BYTES = 1_300_000

// Outer guard on the transported data: URL. Base64 grows by 4/3 plus a prefix.
export const MAX_IMAGE_DATA_URL_LENGTH = Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64
