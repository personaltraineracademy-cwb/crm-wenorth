/**
 * Leitura e escrita de CSV para importar/exportar leads.
 * Arquivo puro (sem React): usado na tela (leitura do arquivo) e no servidor
 * (montagem da exportação).
 */

export type CsvDelimiter = ',' | ';' | '\t'

export type ParsedCsv = {
  headers: string[]
  /** Cada registro com o número da linha do arquivo onde ele começa (1 = cabeçalho). */
  rows: { line: number; cells: string[] }[]
  delimiter: CsvDelimiter
}

// ─── Codificação ──────────────────────────────────────────────────────────────

/**
 * Decodifica o arquivo: tenta UTF-8 estrito; se tiver byte inválido (arquivo
 * salvo como "CSV" pelo Excel no Windows, em ANSI/Latin-1), relê como
 * windows-1252. Tira o BOM do começo.
 */
export function decodeCsvBytes(buffer: ArrayBuffer): { text: string; encoding: 'utf-8' | 'windows-1252' } {
  let text: string
  let encoding: 'utf-8' | 'windows-1252' = 'utf-8'
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    text = new TextDecoder('windows-1252').decode(buffer)
    encoding = 'windows-1252'
  }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)
  return { text, encoding }
}

// ─── Leitura ──────────────────────────────────────────────────────────────────

/** Descobre o separador pela 1ª linha (fora de aspas): o que mais aparece entre ; , e tab. */
export function detectDelimiter(text: string): CsvDelimiter {
  const counts: Record<CsvDelimiter, number> = { ',': 0, ';': 0, '\t': 0 }
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') { i++; continue }
      inQuotes = !inQuotes
      continue
    }
    if (inQuotes) continue
    if (ch === '\n' || ch === '\r') break
    if (ch === ',' || ch === ';' || ch === '\t') counts[ch]++
  }
  if (counts[';'] > counts[','] && counts[';'] >= counts['\t']) return ';'
  if (counts['\t'] > counts[','] && counts['\t'] > counts[';']) return '\t'
  return ','
}

/**
 * Lê o texto inteiro de uma vez, respeitando aspas: campo entre aspas pode ter
 * separador, aspas dobradas ("") e quebra de linha. Linhas totalmente vazias
 * são ignoradas, mas a numeração de linha continua certa.
 */
export function parseCsv(text: string, delimiter: CsvDelimiter = detectDelimiter(text)): ParsedCsv {
  const records: { line: number; cells: string[] }[] = []
  let cells: string[] = []
  let field = ''
  let inQuotes = false
  let line = 1
  let recordLine = 1

  const endField = () => { cells.push(field); field = '' }
  const endRecord = () => {
    endField()
    const isEmpty = cells.every((c) => c.trim() === '')
    if (!isEmpty) records.push({ line: recordLine, cells })
    cells = []
  }

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++ } else { inQuotes = false }
      } else {
        if (ch === '\n') line++
        if (ch === '\r' && text[i + 1] !== '\n') line++
        field += ch
      }
      continue
    }
    if (ch === '"' && field.trim() === '') {
      field = ''
      inQuotes = true
    } else if (ch === delimiter) {
      endField()
    } else if (ch === '\r' || ch === '\n') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      endRecord()
      line++
      recordLine = line
    } else {
      field += ch
    }
  }
  if (field !== '' || cells.length > 0) endRecord()

  const cleaned = records.map((r) => ({
    line: r.line,
    cells: r.cells.map((c) => unprotectCell(c.replace(/\r\n?/g, '\n').trim())),
  }))
  if (cleaned.length === 0) return { headers: [], rows: [], delimiter }
  const [header, ...rows] = cleaned
  return { headers: header.cells, rows, delimiter }
}

/** Desfaz a proteção contra fórmula da nossa exportação ("'=..." → "=..."). */
function unprotectCell(value: string): string {
  return /^'[=+\-@]/.test(value) ? value.slice(1) : value
}

/** Cabeçalho comparável: minúsculas, sem acento, sem espaço/hífen/sublinhado. */
export function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s_\-.*]/g, '')
}

// ─── Escrita ──────────────────────────────────────────────────────────────────

/** BOM UTF-8: faz o Excel abrir os acentos certos. */
export const CSV_BOM = '﻿'

/**
 * Uma célula de CSV segura:
 *  - texto que começa com = + - @ tab ou CR ganha um apóstrofo na frente, para
 *    o Excel/Sheets não executar como fórmula (inclusive telefone "+55...");
 *  - aspas quando tiver separador (; ou ,), aspas ou quebra de linha.
 */
export function csvCell(value: string | number | null | undefined, delimiter: CsvDelimiter = ';'): string {
  if (value === null || value === undefined) return ''
  let str = String(value)
  if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`
  if (str.includes(delimiter) || /[",;\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function csvLine(values: (string | number | null | undefined)[], delimiter: CsvDelimiter = ';'): string {
  return values.map((v) => csvCell(v, delimiter)).join(delimiter)
}
