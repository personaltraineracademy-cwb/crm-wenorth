/**
 * Avisos no sino gerados pelo próprio sistema (sem uma pessoa por trás):
 * lead novo para o responsável e canal de mensagens que caiu. Falha aqui
 * nunca derruba a entrada da mensagem ou do formulário: só fica no log.
 */
import type { createServiceClient } from '@/lib/supabase/service'

type ServiceClient = ReturnType<typeof createServiceClient>

/** Lead novo (WhatsApp, Instagram, formulário): avisa o responsável pelo negócio. */
export async function notifyNewLeadOwner(
  supabase: ServiceClient,
  input: { workspaceId: string; dealId: string | null; leadId: string | null; title: string; body: string }
): Promise<void> {
  try {
    if (!input.dealId) return
    const { data: deal } = await supabase
      .from('deals')
      .select('owner_id')
      .eq('id', input.dealId)
      .eq('workspace_id', input.workspaceId)
      .maybeSingle()
    if (!deal?.owner_id) return
    const { error } = await supabase.from('notifications').insert({
      workspace_id: input.workspaceId,
      user_id: deal.owner_id,
      event_type: 'lead_assigned',
      title: input.title.slice(0, 200),
      body: input.body.slice(0, 500),
      related_deal_id: input.dealId,
      related_lead_id: input.leadId,
    })
    if (error) console.error('[Avisos] Falha ao avisar o responsável pelo lead novo', error.code)
  } catch (error) {
    console.error('[Avisos] Falha ao avisar o responsável pelo lead novo', error instanceof Error ? error.message : error)
  }
}

/** Canal de mensagens caiu: avisa toda a equipe (admins podem reconectar; os demais, chamar um admin). */
export async function notifyChannelDown(
  supabase: ServiceClient,
  input: { workspaceId: string; channelLabel: string; reason: string | null }
): Promise<void> {
  try {
    const { data: members } = await supabase.from('workspace_members').select('user_id, role').eq('workspace_id', input.workspaceId)
    if (!members?.length) return
    const reason = input.reason?.trim() ? `${input.reason.trim()} ` : ''
    const { error } = await supabase.from('notifications').insert(
      members.map((member) => ({
        workspace_id: input.workspaceId,
        user_id: member.user_id,
        event_type: 'channel_disconnected',
        title: `${input.channelLabel} desconectado`.slice(0, 200),
        body: (
          reason +
          (member.role === 'admin'
            ? 'Enquanto estiver assim, mensagens novas não chegam ao CRM. Reconecte em Configurações → Canais.'
            : 'Enquanto estiver assim, mensagens novas não chegam ao CRM. Avise um administrador para reconectar.')
        ).slice(0, 500),
      }))
    )
    if (error) console.error('[Avisos] Falha ao avisar a queda do canal', error.code)
  } catch (error) {
    console.error('[Avisos] Falha ao avisar a queda do canal', error instanceof Error ? error.message : error)
  }
}

/** Aviso só para os administradores (o que só eles podem resolver). */
export async function notifyAdmins(
  supabase: ServiceClient,
  workspaceId: string,
  input: { eventType: string; title: string; body: string }
): Promise<void> {
  try {
    const { data: admins } = await supabase.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'admin')
    if (!admins?.length) return
    const { error } = await supabase.from('notifications').insert(
      admins.map((admin) => ({
        workspace_id: workspaceId,
        user_id: admin.user_id,
        event_type: input.eventType,
        title: input.title.slice(0, 200),
        body: input.body.slice(0, 500),
      }))
    )
    if (error) console.error('[Avisos] Falha ao avisar os administradores', error.code)
  } catch (error) {
    console.error('[Avisos] Falha ao avisar os administradores', error instanceof Error ? error.message : error)
  }
}
