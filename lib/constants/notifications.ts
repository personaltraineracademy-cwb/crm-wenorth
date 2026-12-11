/**
 * Avisos por e-mail que o sistema REALMENTE envia hoje.
 *
 * Só entra aqui o que tem envio de verdade (a tela de preferências mostra esta
 * lista). Hoje é só o lembrete de atividade (cron app/api/cron/activity-reminders).
 * Quando um novo envio for implementado, acrescente o tipo aqui; o banco já
 * aceita: lead_assigned, deal_stage_changed, deal_due_soon, member_invited, member_joined.
 */
export const EVENT_TYPES = [
  {
    key: 'activity_reminder',
    label: 'Lembrete de atividade',
    description: 'E-mail no horário do lembrete que você definiu numa atividade atribuída a você.',
    group: 'Negócios',
  },
] as const

export type EventTypeKey = (typeof EVENT_TYPES)[number]['key']
