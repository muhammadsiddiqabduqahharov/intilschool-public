const FORMULA_PREFIX = /^[=+\-@\t\r]/

/** Neutralizes spreadsheet formula injection and applies RFC-4180 CSV quoting. */
export function csvCell(value: unknown): string {
  let text = value == null ? "" : value instanceof Date ? value.toISOString() : String(value)
  if (FORMULA_PREFIX.test(text)) text = `'${text}`
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** Builds a UTF-8 BOM CSV payload compatible with Microsoft Excel and Google Sheets. */
export function buildCsv(headers: readonly string[], rows: readonly (readonly unknown[])[]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","))
  return `\uFEFF${lines.join("\r\n")}\r\n`
}

function safeFilename(filename: string) {
  return filename.replace(/[^a-zA-Z0-9._-]/g, "_")
}

export function csvResponse(filename: string, headers: readonly string[], rows: readonly (readonly unknown[])[]) {
  return new Response(buildCsv(headers, rows), {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename(filename)}"`,
      "Cache-Control": "no-store",
    },
  })
}

export function jsonDownloadResponse(filename: string, payload: unknown) {
  return new Response(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="${safeFilename(filename)}"`,
      "Cache-Control": "no-store",
    },
  })
}
