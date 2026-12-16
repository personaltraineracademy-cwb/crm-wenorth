import type { CSSProperties } from 'react'

// Etiquetas antigas guardam o nome da cor; o texto escurece no tema claro e
// clareia no escuro, para ficar legível sobre o fundo translúcido.
const TAG_COLOR_MAP: Record<string, string> = {
  slate:  'bg-slate-500/15 text-slate-700 dark:text-slate-300',
  red:    'bg-red-500/15 text-red-700 dark:text-red-300',
  orange: 'bg-orange-500/15 text-orange-700 dark:text-orange-300',
  amber:  'bg-amber-500/15 text-amber-700 dark:text-amber-300',
  yellow: 'bg-yellow-500/15 text-yellow-700 dark:text-yellow-300',
  green:  'bg-green-500/15 text-green-700 dark:text-green-300',
  teal:   'bg-teal-500/15 text-teal-700 dark:text-teal-300',
  blue:   'bg-blue-500/15 text-blue-700 dark:text-blue-300',
  indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  violet: 'bg-violet-500/15 text-violet-700 dark:text-violet-300',
  pink:   'bg-pink-500/15 text-pink-700 dark:text-pink-300',
}

/**
 * Etiquetas salvas em Configurações guardam a cor em hexadecimal ("#3b82f6");
 * as antigas guardam o nome ("blue"). As duas formas aparecem coloridas.
 * O texto da cor hexadecimal mistura a cor com a tinta do tema (branco no
 * escuro, quase preto no claro).
 */
export function tagStyle(color: string): { className: string; style?: CSSProperties } {
  if (/^#[0-9a-f]{6}$/i.test(color)) {
    return { className: '', style: { background: `${color}26`, color: `color-mix(in srgb, ${color} 55%, rgb(var(--pf-ink)))` } }
  }
  return { className: TAG_COLOR_MAP[color] ?? TAG_COLOR_MAP['slate'] }
}
