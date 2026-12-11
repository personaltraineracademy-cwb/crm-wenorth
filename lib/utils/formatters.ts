import { formatDistanceToNow } from "date-fns";
import { ptBR } from "date-fns/locale";
import { createFormatters, DEFAULT_LOCALE, isDayKey } from "@/lib/utils/locale";

/**
 * Formatadores no padrão do Brasil (Real, horário de Brasília).
 *
 * Dentro da área logada prefira os formatadores do workspace, que respeitam o
 * fuso e a moeda escolhidos nas configurações:
 *   - componentes cliente: useFormatters() de components/providers/workspace-locale-provider
 *   - servidor: getServerFormatters() de lib/supabase/workspace-locale
 * Estas funções ficam para telas públicas e para código sem workspace.
 */
const fallback = createFormatters(DEFAULT_LOCALE);

export function formatCurrency(value: number | null | undefined): string {
  return fallback.currencyValue(value, { cents: "always" });
}

export function formatDate(date: string | Date | null | undefined): string {
  return fallback.date(date);
}

export function formatRelativeDate(date: string | Date): string {
  // Dia puro ('AAAA-MM-DD') não tem hora: compara por dias, sem deslocar o fuso.
  if (isDayKey(date)) return fallback.relative(date);
  return formatDistanceToNow(new Date(date), { addSuffix: true, locale: ptBR });
}
