/**
 * Troca de plano pela equipe: motivos, prazos e textos. Puro e sem imports de
 * servidor: serve na tela, na ação e nos testes. Quem garante as regras é o
 * banco (platform_set_plan); isto existe para a pessoa entender antes de clicar.
 */

export type Plan = 'free' | 'pro'

export const PLAN_LABEL: Record<Plan, string> = { free: 'Grátis', pro: 'Pro' }

export const GRANT_REASONS = [
  { value: 'pago_por_fora', label: 'Pagou por fora (Pix, boleto, contrato)' },
  { value: 'cortesia', label: 'Cortesia' },
  { value: 'teste', label: 'Período de teste' },
  { value: 'parceria', label: 'Parceria' },
  { value: 'compensacao', label: 'Compensação por um problema' },
  { value: 'outro', label: 'Outro motivo' },
] as const

export const REMOVE_REASONS = [
  { value: 'fim_do_acordo', label: 'Acabou o acordo ou o pagamento' },
  { value: 'pedido_do_cliente', label: 'O cliente pediu' },
  { value: 'engano', label: 'Foi liberado por engano' },
  { value: 'outro', label: 'Outro motivo' },
] as const

export type PlanReason = (typeof GRANT_REASONS)[number]['value'] | (typeof REMOVE_REASONS)[number]['value']

export const NOTE_MAX = 500

export function reasonsFor(plan: Plan) {
  return plan === 'pro' ? GRANT_REASONS : REMOVE_REASONS
}

export function reasonLabel(value: string | null): string | null {
  if (!value) return null
  return [...GRANT_REASONS, ...REMOVE_REASONS].find((r) => r.value === value)?.label ?? value
}

export const DURATIONS = [
  { value: '7', label: '7 dias' },
  { value: '30', label: '30 dias' },
  { value: '90', label: '90 dias' },
  { value: '365', label: '1 ano' },
  { value: 'date', label: 'Escolher a data' },
  { value: 'none', label: 'Sem prazo' },
] as const

export type Duration = (typeof DURATIONS)[number]['value']

export interface Usage {
  leads: number
  /** Membros + convites que ainda valem. */
  people: number
  /** Canais conectados. */
  channels: number
}

export interface PlanLimits {
  leads: number
  people: number
  channels: number
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * O que a conta deixa de poder fazer ao voltar para o Grátis. Nada é apagado: o
 * banco só recusa o que passar do limite daqui para a frente.
 */
export function downgradeEffects(usage: Usage, limits: PlanLimits): string[] {
  const effects: string[] = []
  if (usage.leads >= limits.leads) {
    effects.push(
      `Tem ${plural(usage.leads, 'lead', 'leads')} e o Grátis vai até ${limits.leads}: contato novo do WhatsApp e dos formulários deixa de virar lead.`
    )
  }
  if (usage.people >= limits.people) {
    effects.push(
      usage.people > limits.people
        ? `Tem ${plural(usage.people, 'pessoa', 'pessoas')} e o Grátis vai até ${limits.people}: ninguém é removido, mas não dá para convidar mais.`
        : `Já tem ${plural(usage.people, 'pessoa', 'pessoas')}, o máximo do Grátis: não dá para convidar mais.`
    )
  }
  if (usage.channels > limits.channels) {
    effects.push(
      `Tem ${plural(usage.channels, 'canal conectado', 'canais conectados')} e o Grátis permite ${limits.channels}: os atuais continuam, mas se um cair não dá para religar.`
    )
  }
  return effects
}
