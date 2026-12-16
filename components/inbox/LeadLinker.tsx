'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import {
  Phone,
  Mail,
  ExternalLink,
  MessageCircle,
  Loader2,
  User,
  ChevronRight,
  ChevronDown,
  Building2,
  Pencil,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createInboxContact, getConversationLeadContact, type Conversation } from '@/lib/actions/inbox'
import { getDealForPanel, updateDeal, type DealPanelData } from '@/lib/actions/deals'
import { updateLead } from '@/lib/actions/leads'
import { getPipelines, type PipelineWithStages } from '@/lib/actions/pipelines'
import { conversationPhoneDigits } from '@/lib/channels/conversation-phone'
import { cn } from '@/lib/utils/cn'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import { useFormatters } from '@/components/providers/workspace-locale-provider'

interface LeadLinkerProps {
  conversation: Conversation
  onLinked: (leadId: string, dealId?: string) => void
}

type SectionKey = 'contato' | 'negocio' | 'historico' | 'conversas'

const SECTIONS: { key: SectionKey; label: string }[] = [
  { key: 'contato',   label: 'Contato' },
  { key: 'negocio',   label: 'Negócio' },
  { key: 'historico', label: 'Histórico' },
  { key: 'conversas', label: 'Conversas' },
]

export function LeadLinker({ conversation, onLinked }: LeadLinkerProps) {
  const fmt = useFormatters()
  const [leadContact, setLeadContact] = useState<{ phone: string | null; email: string | null; instagram: string | null } | null>(null)
  const [loading, setLoading] = useState(false)
  const [name, setName] = useState(conversation.contact_name || '')
  const [pipelines, setPipelines] = useState<PipelineWithStages[]>([])
  const [selectedPipelineId, setSelectedPipelineId] = useState('')
  const [selectedStageId, setSelectedStageId] = useState('')
  const [dealData, setDealData] = useState<DealPanelData | null>(null)
  const [dealLoading, setDealLoading] = useState(false)
  const [updatingStatus, setUpdatingStatus] = useState(false)
  const [savingField, setSavingField] = useState<null | 'title' | 'value' | 'pipeline' | 'stage' | 'name'>(null)
  // Edição inline (negócio + contato)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [editingValue, setEditingValue] = useState(false)
  const [valueDraft, setValueDraft] = useState('')
  const [editingName, setEditingName] = useState(false)
  const [nameDraft, setNameDraft] = useState('')
  // "Contato" aberto por padrão
  const [openSection, setOpenSection] = useState<SectionKey | null>('contato')

  // Pipelines sempre carregados — usados tanto no formulário de criação
  // quanto nos selects de funil/etapa do negócio já vinculado.
  useEffect(() => {
    getPipelines()
      .then((data) => {
        setPipelines(data)
        if (!conversation.lead_id && data.length > 0) {
          setSelectedPipelineId(data[0].id)
          const first = data[0].stages.find(s => s.status_kind === 'open') ?? data[0].stages[0]
          if (first) setSelectedStageId(first.id)
        }
      })
      .catch(() => {})
  }, [conversation.lead_id])

  // Mantém o nome editável em sincronia quando troca de conversa.
  useEffect(() => {
    setName(conversation.contact_name || '')
    setEditingName(false)
  }, [conversation.id, conversation.contact_name])

  const handlePipelineChange = (pipelineId: string) => {
    setSelectedPipelineId(pipelineId)
    const pipeline = pipelines.find(p => p.id === pipelineId)
    const first = pipeline?.stages.find(s => s.status_kind === 'open') ?? pipeline?.stages[0]
    setSelectedStageId(first?.id ?? '')
  }

  useEffect(() => {
    if (!conversation.deal_id) {
      setDealData(null)
      return
    }
    setDealLoading(true)
    getDealForPanel(conversation.deal_id)
      .then(d => setDealData(d))
      .catch(() => {})
      .finally(() => setDealLoading(false))
  }, [conversation.deal_id])

  // Telefone e e-mail do lead (para Ligar / E-mail).
  useEffect(() => {
    setLeadContact(null)
    if (!conversation.lead_id) return
    let cancelled = false
    getConversationLeadContact(conversation.lead_id)
      .then((res) => {
        if (!cancelled && res.data) setLeadContact(res.data)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [conversation.lead_id])

  /** Relê o negócio: mudar status ou etapa pode mover o negócio (o banco ajusta etapa e status juntos). */
  const reloadDeal = async () => {
    if (!conversation.deal_id) return
    try {
      const fresh = await getDealForPanel(conversation.deal_id)
      if (fresh) setDealData(fresh)
    } catch {
      // Mantém o que está na tela.
    }
  }

  const toggleSection = (s: SectionKey) =>
    setOpenSection(prev => (prev === s ? null : s))

  const handleStatusChange = async (status: 'open' | 'won' | 'lost') => {
    if (!conversation.deal_id || updatingStatus || dealData?.status === status) return
    setUpdatingStatus(true)
    const prev = dealData
    setDealData(d => (d ? { ...d, status } : d))
    const res = await updateDeal(conversation.deal_id, { status })
    if (res.error) {
      toast.error(res.error)
      setDealData(prev)
    } else {
      await reloadDeal()
    }
    setUpdatingStatus(false)
  }

  // ── Edição inline do negócio (otimista) ──
  const saveDealField = async (
    field: 'title' | 'value' | 'pipeline' | 'stage',
    patch: Parameters<typeof updateDeal>[1],
    optimistic: Partial<DealPanelData>
  ) => {
    if (!conversation.deal_id) return
    const prev = dealData
    setSavingField(field)
    setDealData(d => (d ? { ...d, ...optimistic } : d))
    const res = await updateDeal(conversation.deal_id, patch)
    if (res.error) {
      toast.error(res.error)
      setDealData(prev)
    } else if (field === 'pipeline' || field === 'stage') {
      await reloadDeal()
    }
    setSavingField(null)
  }

  const commitTitle = async () => {
    setEditingTitle(false)
    const t = titleDraft.trim()
    if (!dealData || !t || t === dealData.title) return
    await saveDealField('title', { title: t }, { title: t })
  }

  const commitValue = async () => {
    setEditingValue(false)
    if (!dealData) return
    const parsed = parseMoneyInput(valueDraft)
    if (!parsed.ok) {
      toast.error(parsed.error)
      return
    }
    const v = parsed.value ?? 0
    if (v === (dealData.value ?? 0)) return
    await saveDealField('value', { value: v }, { value: v })
  }

  const statusForStage = (kind: string | null | undefined): 'open' | 'won' | 'lost' => {
    if (kind === 'won' || kind === 'lost') return kind
    return 'open'
  }

  const changePipeline = async (pipelineId: string) => {
    if (!dealData || pipelineId === dealData.pipeline_id) return
    const pipeline = pipelines.find(p => p.id === pipelineId)
    const first = pipeline?.stages.find(s => s.status_kind === 'open') ?? pipeline?.stages[0]
    if (!first) {
      toast.error('Este funil não tem etapas.')
      return
    }
    await saveDealField(
      'pipeline',
      { pipeline_id: pipelineId, stage_id: first.id },
      {
        pipeline_id: pipelineId,
        pipeline_name: pipeline?.name ?? null,
        stage_id: first.id,
        stage_name: first.name,
        status: statusForStage(first.status_kind),
      }
    )
  }

  const changeStage = async (stageId: string) => {
    if (!dealData || stageId === dealData.stage_id) return
    const pipeline = pipelines.find(p => p.id === dealData.pipeline_id)
    const stage = pipeline?.stages.find(s => s.id === stageId)
    await saveDealField(
      'stage',
      { stage_id: stageId },
      {
        stage_id: stageId,
        stage_name: stage?.name ?? dealData.stage_name,
        status: stage ? statusForStage(stage.status_kind) : dealData.status,
      }
    )
  }

  // ── Edição inline do nome do contato (otimista) ──
  const commitName = async () => {
    setEditingName(false)
    const t = nameDraft.trim()
    if (!conversation.lead_id || !t || t === name) return
    const prev = name
    setName(t)
    setSavingField('name')
    const res = await updateLead(conversation.lead_id, { name: t })
    if (res.error) {
      toast.error(res.error)
      setName(prev)
    }
    setSavingField(null)
  }

  const handleCreate = async () => {
    if (!name.trim()) return toast.error('Informe o nome do contato.')
    if (!selectedPipelineId) return toast.error('Selecione um funil.')
    if (!selectedStageId) return toast.error('Selecione uma etapa.')
    setLoading(true)
    try {
      const res = await createInboxContact({
        conversationId: conversation.id,
        name: name.trim(),
        phone: conversation.provider_thread_id,
        pipelineId: selectedPipelineId,
        stageId: selectedStageId,
      })
      if (res.leadId) onLinked(res.leadId, res.dealId)
      if (res.error) {
        toast.error(res.error)
        return
      }
      toast.success('Lead e negócio criados.')
    } catch {
      toast.error('Não foi possível criar o lead. Tente de novo.')
    } finally {
      setLoading(false)
    }
  }

  const isInstagramConversation = conversation.provider === 'instagram'
  const selectedPipeline = pipelines.find(p => p.id === selectedPipelineId)
  const stages = selectedPipeline?.stages ?? []

  // No lead linked — show creation form
  if (!conversation.lead_id) {
    return (
      <div className="flex flex-col h-full border-l border-ink/5 bg-[rgb(var(--pf-bg-soft))]">
        <div className="p-5 border-b border-ink/5">
          <div className="flex items-center gap-2 text-yellow-400 mb-1.5">
            <User className="w-4 h-4" />
            <span className="text-[14px] font-semibold">Novo contato</span>
          </div>
          <p className="text-[13px] text-slate">Crie o lead e escolha em qual funil o negócio será registrado.</p>
        </div>
        <div className="p-5 space-y-4">
          <div className="space-y-2">
            <Label className="text-[12px] text-slate uppercase tracking-wider font-semibold">Nome</Label>
            <Input
              value={name}
              onChange={e => setName(e.target.value)}
              className="bg-ink/[0.03] border-ink/10 text-[14px] h-10"
              placeholder="Ex: João Silva"
            />
          </div>
          <div className="space-y-2">
            <Label className="text-[12px] text-slate uppercase tracking-wider font-semibold">
              {isInstagramConversation ? 'Instagram' : 'Telefone'}
            </Label>
            <div className="flex items-center gap-2 px-3 h-10 bg-ink/5 border border-ink/10 rounded-lg text-[13px] text-slate">
              {isInstagramConversation ? (
                <MessageCircle className="w-3.5 h-3.5 text-slate flex-shrink-0" />
              ) : (
                <Phone className="w-3.5 h-3.5 text-slate flex-shrink-0" />
              )}
              <span className="truncate">
                {isInstagramConversation
                  ? conversation.contact_handle
                    ? `@${conversation.contact_handle.replace(/^@/, '')}`
                    : 'Sem @ conhecido'
                  : conversationPhoneDigits(conversation)
                    ? `+${conversationPhoneDigits(conversation)}`
                    : 'O WhatsApp não informou o número'}
              </span>
            </div>
          </div>
          <div className="space-y-2">
            <Label className="text-[12px] text-slate uppercase tracking-wider font-semibold">Funil</Label>
            {pipelines.length === 0 ? (
              <div className="flex items-center gap-2 h-10 px-3 bg-ink/5 border border-ink/10 rounded-lg text-[13px] text-slate">
                <Loader2 className="w-3 h-3 animate-spin" /> Carregando…
              </div>
            ) : (
              <div className="relative">
                <select
                  value={selectedPipelineId}
                  onChange={e => handlePipelineChange(e.target.value)}
                  className="w-full h-10 appearance-none bg-[rgb(var(--pf-bunker))] border border-ink/10 rounded-lg px-3 pr-8 text-[14px] text-geyser focus:outline-none focus:border-ink/20"
                >
                  {pipelines.map(p => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate pointer-events-none" />
              </div>
            )}
          </div>
          {stages.length > 0 && (
            <div className="space-y-2">
              <Label className="text-[12px] text-slate uppercase tracking-wider font-semibold">Etapa</Label>
              <div className="relative">
                <select
                  value={selectedStageId}
                  onChange={e => setSelectedStageId(e.target.value)}
                  className="w-full h-10 appearance-none bg-[rgb(var(--pf-bunker))] border border-ink/10 rounded-lg px-3 pr-8 text-[14px] text-geyser focus:outline-none focus:border-ink/20"
                >
                  {stages.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <ChevronDown className="absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate pointer-events-none" />
              </div>
            </div>
          )}
          <Button
            onClick={handleCreate}
            disabled={loading || !name.trim() || !selectedPipelineId || !selectedStageId}
            className="w-full h-10 text-[14px] mt-2"
          >
            {loading && <Loader2 className="w-3.5 h-3.5 animate-spin mr-2" />}
            {loading ? 'Salvando…' : 'Criar lead e negócio'}
          </Button>
        </div>
      </div>
    )
  }

  const isWhatsApp = conversation.provider.includes('whatsapp')
  const providerLabel = isWhatsApp ? 'WhatsApp' : 'Instagram'
  // No Instagram o ID da conversa não é telefone: usa o telefone do cadastro do lead.
  // No WhatsApp por QR code o número pode não ter sido informado (contato identificado por LID).
  const conversationPhone = conversationPhoneDigits(conversation)
  const phone = isWhatsApp ? (conversationPhone ? `+${conversationPhone}` : leadContact?.phone ?? null) : leadContact?.phone ?? null
  const phoneDigits = phone?.replace(/[^\d+]/g, '') ?? ''
  const email = leadContact?.email ?? null
  const instagramHandle = (conversation.contact_handle || leadContact?.instagram || '').replace(/^@/, '')
  const dealHref = conversation.deal_id ? `/pipeline?deal=${conversation.deal_id}` : `/leads/${conversation.lead_id}`

  return (
    <div className="flex flex-col h-full border-l border-ink/5 bg-[rgb(var(--pf-bg-soft))] overflow-y-auto scrollbar-thin scrollbar-thumb-white/10 scrollbar-track-transparent">

      {/* ── Contact header ── */}
      <div className="p-5 border-b border-ink/[0.07]">
        {/* Avatar + name */}
        <div className="flex items-center gap-3.5 mb-4">
          <div className="w-14 h-14 rounded-full bg-surface-strong flex items-center justify-center flex-shrink-0 overflow-hidden ring-1 ring-ink/10">
            {conversation.contact_avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={conversation.contact_avatar_url} alt="" className="w-full h-full object-cover" />
            ) : (
              <span className="text-geyser font-bold text-[20px]">
                {(conversation.contact_name || conversation.provider_thread_id).charAt(0).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            {editingName ? (
              <input
                autoFocus
                value={nameDraft}
                onChange={e => setNameDraft(e.target.value)}
                onBlur={commitName}
                onKeyDown={e => {
                  if (e.key === 'Enter') commitName()
                  if (e.key === 'Escape') setEditingName(false)
                }}
                className="w-full bg-ink/[0.04] border border-brand-light/40 rounded-lg px-2 py-1 text-[16px] font-bold text-heading focus:outline-none"
                placeholder="Nome do contato"
              />
            ) : (
              <button
                type="button"
                onClick={() => { setNameDraft(name || conversation.contact_name || ''); setEditingName(true) }}
                className="group/name flex items-center gap-1.5 max-w-full text-left"
                title="Editar nome"
              >
                <span className="font-bold text-[16px] text-heading truncate leading-snug">
                  {name || conversation.contact_name || conversation.provider_thread_id}
                </span>
                {savingField === 'name'
                  ? <Loader2 className="w-3 h-3 text-slate animate-spin flex-shrink-0" />
                  : <Pencil className="w-3 h-3 text-slate opacity-0 group-hover/name:opacity-100 transition-opacity flex-shrink-0" />}
              </button>
            )}
            <span className="inline-flex items-center gap-1.5 mt-1 text-[12px] text-emerald-400 font-semibold">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              {providerLabel}
            </span>
          </div>
        </div>

        {/* Phone shown directly */}
        {phone && (
          <div className="flex items-center gap-2 mb-4 px-3 py-2.5 rounded-xl bg-ink/[0.03] border border-ink/[0.06]">
            <Phone className="w-3.5 h-3.5 text-slate flex-shrink-0" />
            <span className="text-[13px] text-geyser font-medium truncate">{phone}</span>
          </div>
        )}

        {/* Quick action buttons */}
        <div className="flex items-center gap-2">
          {phoneDigits && (
            <a
              href={`tel:${phoneDigits}`}
              className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-xl bg-ink/[0.04] hover:bg-ink/[0.08] text-slate hover:text-geyser transition-colors text-[12px] font-medium border border-ink/[0.06]"
              title="Ligar"
            >
              <Phone className="w-3.5 h-3.5" />
              Ligar
            </a>
          )}
          {email && (
            <a
              href={`mailto:${encodeURIComponent(email)}`}
              className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-xl bg-ink/[0.04] hover:bg-ink/[0.08] text-slate hover:text-geyser transition-colors text-[12px] font-medium border border-ink/[0.06]"
              title={`Enviar e-mail para ${email}`}
            >
              <Mail className="w-3.5 h-3.5" />
              E-mail
            </a>
          )}
          <Link
            href={`/leads/${conversation.lead_id}`}
            className="flex-1 flex items-center justify-center gap-1.5 h-9 rounded-xl bg-ink/[0.04] hover:bg-ink/[0.08] text-slate hover:text-geyser transition-colors text-[12px] font-medium border border-ink/[0.06]"
            title="Abrir no CRM"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            CRM
          </Link>
          {isWhatsApp && conversationPhone && (
            <a
              href={`https://wa.me/${conversationPhone}`}
              target="_blank"
              rel="noreferrer"
              className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-ink/[0.04] hover:bg-emerald-500/15 text-slate hover:text-emerald-400 transition-colors border border-ink/[0.06]"
              title="WhatsApp Web"
            >
              <MessageCircle className="w-4 h-4" />
            </a>
          )}
        </div>
      </div>

      {/* ── Deal section ── */}
      <div className="border-b border-ink/[0.07] p-5">
        <p className="text-[11px] font-bold text-slate uppercase tracking-[0.12em] mb-3">
          Negócio vinculado
        </p>

        {dealLoading ? (
          <div className="flex items-center gap-2 text-slate text-[13px]">
            <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…
          </div>
        ) : dealData ? (
          <div className="space-y-3.5">
            {/* Título editável */}
            <div className="flex items-start gap-2.5">
              <Building2 className="w-4 h-4 text-slate mt-1.5 flex-shrink-0" />
              <div className="min-w-0 flex-1">
                {editingTitle ? (
                  <input
                    autoFocus
                    value={titleDraft}
                    onChange={e => setTitleDraft(e.target.value)}
                    onBlur={commitTitle}
                    onKeyDown={e => {
                      if (e.key === 'Enter') commitTitle()
                      if (e.key === 'Escape') setEditingTitle(false)
                    }}
                    className="w-full bg-ink/[0.04] border border-brand-light/40 rounded-lg px-2 py-1 text-[14px] font-semibold text-geyser focus:outline-none"
                    placeholder="Título do negócio"
                  />
                ) : (
                  <button
                    type="button"
                    onClick={() => { setTitleDraft(dealData.title); setEditingTitle(true) }}
                    className="group/title flex items-center gap-1.5 max-w-full text-left"
                    title="Editar título"
                  >
                    <span className="text-[14px] font-semibold text-geyser truncate leading-snug">
                      {dealData.title}
                    </span>
                    {savingField === 'title'
                      ? <Loader2 className="w-3 h-3 text-slate animate-spin flex-shrink-0" />
                      : <Pencil className="w-3 h-3 text-slate opacity-0 group-hover/title:opacity-100 transition-opacity flex-shrink-0" />}
                  </button>
                )}
              </div>
            </div>

            {/* Funil + Etapa editáveis */}
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate uppercase tracking-wider">Funil</label>
                <div className="relative">
                  <select
                    value={dealData.pipeline_id ?? ''}
                    onChange={e => changePipeline(e.target.value)}
                    disabled={savingField === 'pipeline' || pipelines.length === 0}
                    className="w-full h-9 appearance-none bg-[rgb(var(--pf-bunker))] border border-ink/10 rounded-lg pl-2.5 pr-7 text-[12.5px] text-geyser focus:outline-none focus:border-brand-light/50 disabled:opacity-60 truncate"
                  >
                    {!dealData.pipeline_id && <option value="">—</option>}
                    {pipelines.map(p => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                  {savingField === 'pipeline'
                    ? <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate animate-spin" />
                    : <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate pointer-events-none" />}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-[10px] font-bold text-slate uppercase tracking-wider">Etapa</label>
                <div className="relative">
                  <select
                    value={dealData.stage_id ?? ''}
                    onChange={e => changeStage(e.target.value)}
                    disabled={savingField === 'stage' || savingField === 'pipeline'}
                    className="w-full h-9 appearance-none bg-[rgb(var(--pf-bunker))] border border-ink/10 rounded-lg pl-2.5 pr-7 text-[12.5px] text-geyser focus:outline-none focus:border-brand-light/50 disabled:opacity-60 truncate"
                  >
                    {!dealData.stage_id && <option value="">—</option>}
                    {(pipelines.find(p => p.id === dealData.pipeline_id)?.stages ?? []).map(s => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                  {savingField === 'stage'
                    ? <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-slate animate-spin" />
                    : <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate pointer-events-none" />}
                </div>
              </div>
            </div>

            {/* Valor editável */}
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-slate uppercase tracking-wider">Valor</label>
              {editingValue ? (
                <div className="flex items-center gap-1.5 h-9 px-2.5 bg-ink/[0.04] border border-brand-light/40 rounded-lg">
                  <span className="text-[13px] text-slate flex-shrink-0">{fmt.currencySymbol}</span>
                  <input
                    autoFocus
                    inputMode="decimal"
                    value={valueDraft}
                    onChange={e => setValueDraft(e.target.value)}
                    onBlur={commitValue}
                    onKeyDown={e => {
                      if (e.key === 'Enter') commitValue()
                      if (e.key === 'Escape') setEditingValue(false)
                    }}
                    className="w-full bg-transparent text-[15px] font-bold text-heading tabular-nums focus:outline-none"
                    placeholder="0,00"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setValueDraft(dealData.value != null ? formatMoneyInput(dealData.value) : '')
                    setEditingValue(true)
                  }}
                  className="group/value flex items-center gap-1.5 h-9 px-2.5 w-full text-left rounded-lg hover:bg-ink/[0.03] transition-colors"
                  title="Editar valor"
                >
                  <span className="text-[15px] font-bold text-geyser tabular-nums">
                    {fmt.currencyValue(dealData.value ?? 0)}
                  </span>
                  {savingField === 'value'
                    ? <Loader2 className="w-3 h-3 text-slate animate-spin" />
                    : <Pencil className="w-3 h-3 text-slate opacity-0 group-hover/value:opacity-100 transition-opacity" />}
                </button>
              )}
            </div>

            {/* Status pills */}
            <div className="flex gap-2 pt-0.5">
              {(['won', 'lost', 'open'] as const).map(s => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={dealData.status === s}
                  onClick={() => handleStatusChange(s)}
                  disabled={updatingStatus}
                  className={cn(
                    'flex-1 h-8 rounded-xl text-[12.5px] font-semibold transition-all',
                    dealData.status === s
                      ? s === 'won'
                        ? 'bg-emerald-500/20 text-emerald-400 ring-1 ring-emerald-500/40'
                        : s === 'lost'
                          ? 'bg-red-500/20 text-red-400 ring-1 ring-red-500/40'
                          : 'bg-blue-500/20 text-blue-400 ring-1 ring-blue-500/40'
                      : 'bg-ink/5 text-slate hover:bg-ink/10 hover:text-geyser'
                  )}
                >
                  {s === 'won' ? 'Ganho' : s === 'lost' ? 'Perdido' : 'Aberto'}
                </button>
              ))}
            </div>
          </div>
        ) : conversation.deal_id ? (
          // A conversa tem negócio, mas ele é de outra pessoa (membro só vê os próprios).
          <p className="text-[13px] leading-5 text-slate">
            O negócio desta conversa está com outra pessoa da equipe. Peça a um administrador para passar o lead para você
            (no lead, em Responsável): os negócios em aberto vão junto.
          </p>
        ) : (
          <div>
            <p className="text-[13px] text-slate mb-3">Nenhum negócio vinculado.</p>
            <Link href={`/leads/${conversation.lead_id}`}>
              <Button
                variant="outline"
                size="sm"
                className="w-full text-[13px] h-9 bg-ink/[0.03] border-ink/10 hover:bg-ink/5"
              >
                Abrir o lead e criar negócio
              </Button>
            </Link>
          </div>
        )}
      </div>

      {/* ── Accordion sections ── */}
      <div className="flex-1">
        {SECTIONS.map(({ key, label }) => (
          <div key={key} className="border-b border-ink/[0.06] last:border-0">
            <button
              type="button"
              aria-expanded={openSection === key}
              onClick={() => toggleSection(key)}
              className="flex items-center justify-between w-full px-5 py-4 text-left hover:bg-ink/[0.02] transition-colors"
            >
              <span className="text-[14px] font-medium text-geyser">{label}</span>
              <ChevronRight
                className={cn(
                  'w-4 h-4 text-slate transition-transform duration-200',
                  openSection === key && 'rotate-90'
                )}
              />
            </button>
            {openSection === key && (
              <div className="px-5 pb-4 text-[13px] text-slate space-y-3">
                {key === 'contato' && (
                  <>
                    {phone && (
                      <div className="flex items-center gap-2.5">
                        <Phone className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                        <span>{phone}</span>
                      </div>
                    )}
                    {email && (
                      <div className="flex items-center gap-2.5">
                        <Mail className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                        <span className="truncate">{email}</span>
                      </div>
                    )}
                    {!isWhatsApp && instagramHandle && (
                      <div className="flex items-center gap-2.5">
                        <MessageCircle className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                        <span>@{instagramHandle}</span>
                      </div>
                    )}
                    <Link
                      href={`/leads/${conversation.lead_id}`}
                      className="flex items-center gap-2 hover:text-geyser transition-colors mt-1"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Ver perfil completo
                    </Link>
                  </>
                )}
                {key === 'negocio' && (
                  <Link
                    href={dealData ? dealHref : `/leads/${conversation.lead_id}`}
                    className="flex items-center gap-2 hover:text-geyser transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    {dealData ? 'Ver negócio no funil' : 'Criar negócio no CRM'}
                  </Link>
                )}
                {key === 'historico' && (
                  <p>Histórico de atividades disponível no perfil do lead.</p>
                )}
                {key === 'conversas' && (
                  <p>Esta conversa está aberta na caixa de entrada.</p>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
