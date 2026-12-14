// The photograph upload limits, in one place for the two things that apply them: the upload
// middleware (./media-validation) and Admin's upload box (medusa-config.ts).

export const MB = 1024 * 1024

export const UPLOAD_LIMITS = {
  bytes_per_file: 10 * MB,
  px_per_side: 8_000,
  pixels: 40_000_000,
  files: 12,
  batch_bytes: 50 * MB,
} as const
