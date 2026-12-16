'use client'

import { useState } from 'react'
import { ExternalLink } from 'lucide-react'
import { toast } from 'sonner'
import { TabHeader } from './TabHeader'
import { CollapsibleSection } from './CollapsibleSection'
import { FieldRow } from './FieldRow'
import { CustomFieldsInline } from './CustomFieldsInline'
import { DealTagsField } from './DealTagsField'
import type { CustomFieldDefinition, CustomFieldValue, Database } from '@/types/supabase'
import { updateDeal, type CreateDealInput, type DealRow } from '@/lib/actions/deals'
import { upsertCustomFieldValue } from '@/lib/actions/custom-fields'
import { formatMoneyInput, parseMoneyInput } from '@/lib/utils/money'
import { isDayKey } from '@/lib/utils/locale'
import { useFormatters } from '@/components/providers/workspace-locale-provider'
import { DEAL_STATUS_LABELS, TEMPERATURE_OPTIONS, temperatureLabel } from '../deal-labels'

type OtherDeal = Database['public']['Tables']['deals']['Row']
type DealPatch = Partial<CreateDealInput> & Partial<DealRow>

type EditableTextKey =
  | 'title'
  | 'product_name'
  | 'temperature'
  | 'expected_close_date'
  | 'lost_reason'
  | 'utm_source'
  | 'utm_medium'
  | 'utm_campaign'
  | 'utm_content'
  | 'acquisition_channel'
  | 'landing_page_url'
  | 'proposal_url'
  | 'payment_url'
  | 'scheduling_url'
  | 'contract_url'

const URL_KEYS: EditableTextKey[] = ['landing_page_url', 'proposal_url', 'payment_url', 'scheduling_url', 'contract_url']

interface DealInfoTabProps {
  deal: DealRow
  otherDeals: OtherDeal[]
  customFields: CustomFieldDefinition[]
  fieldValues: CustomFieldValue[]
  /** Só admin cria, exclui e gerencia definições de campos personalizados. */
  canManageFields?: boolean
  onRefresh: () => void
  onDealPatch: (patch: Partial<DealRow>) => void
  onOpenDeal: (dealId: string) => void
  onManageFields: () => void
}

function fail(message: string): never {
  toast.error(message)
  throw new Error(message)
}

export function DealInfoTab({
  deal,
  otherDeals,
  customFields,
  fieldValues,
  canManageFields = false,
  onRefresh,
  onDealPatch,
  onOpenDeal,
  onManageFields,
}: DealInfoTabProps) {
  const fmt = useFormatters()
  const [hideEmpty, setHideEmpty] = useState(false)
  // O negócio desta aba no momento em que o salvar começou. Se o usuário
  // trocar de negócio no meio, a resposta não é aplicada no negócio errado.
  const dealId = deal.id

  async function persist(patch: DealPatch) {
    const res = await updateDeal(dealId, patch)
    if (res.error) fail(res.error)
    onDealPatch(patch)
    toast.success('Negócio atualizado')
    onRefresh()
  }

  async function handleUpdateField(key: EditableTextKey, raw: string) {
    const text = raw.trim()
    if (key === 'title' && !text) fail('O nome do negócio é obrigatório.')
    if (key === 'expected_close_date' && text && !isDayKey(text)) fail('Data inválida.')
    if (URL_KEYS.includes(key) && text && /\s/.test(text)) fail('Link inválido: não use espaços.')

    // Campo vazio = limpar (gravar nulo).
    await persist({ [key]: text || null } as DealPatch)
  }

  async function handleUpdateValue(raw: string) {
    const parsed = parseMoneyInput(raw)
    if (!parsed.ok) fail(parsed.error)
    await persist({ value: parsed.value })
  }

  async function handleUpdateCustomField(fieldId: string, value: string) {
    const res = await upsertCustomFieldValue(fieldId, dealId, value)
    if (res.error) fail(res.error)
    toast.success('Campo atualizado')
    onRefresh()
  }

  return (
    <div className="flex h-full flex-col bg-background">
      <TabHeader
        title="Campos de negócio"
        hideEmpty={hideEmpty}
        onToggleHideEmpty={() => setHideEmpty(!hideEmpty)}
        onManageFields={canManageFields ? onManageFields : undefined}
      />

      <div className="flex-1 overflow-y-auto scrollbar-none">
        <CollapsibleSection title="Informações Gerais">
          <FieldRow label="Nome do negócio" value={deal.title} onSave={(value) => handleUpdateField('title', value)} hideIfEmpty={hideEmpty} />
          {!(hideEmpty && deal.tags.length === 0) && (
            <DealTagsField dealId={dealId} tags={deal.tags} onChange={(tags) => onDealPatch({ tags })} />
          )}
          <FieldRow
            label="Valor"
            type="money"
            value={formatMoneyInput(deal.value)}
            displayValue={deal.value != null ? fmt.currencyValue(deal.value) : null}
            onSave={handleUpdateValue}
            hideIfEmpty={hideEmpty}
          />
          <FieldRow label="Status" value={DEAL_STATUS_LABELS[deal.status] ?? deal.status} readOnly hideIfEmpty={hideEmpty} />
          <FieldRow label="Produto/Serviço" value={deal.product_name} onSave={(value) => handleUpdateField('product_name', value)} hideIfEmpty={hideEmpty} />
          <FieldRow
            label="Temperatura"
            type="select"
            options={TEMPERATURE_OPTIONS}
            value={deal.temperature}
            displayValue={deal.temperature ? temperatureLabel(deal.temperature) : null}
            onSave={(value) => handleUpdateField('temperature', value)}
            hideIfEmpty={hideEmpty}
          />
          <FieldRow
            label="Previsão de Fechamento"
            type="date"
            value={deal.expected_close_date}
            displayValue={deal.expected_close_date ? fmt.date(deal.expected_close_date) : null}
            onSave={(value) => handleUpdateField('expected_close_date', value)}
            hideIfEmpty={hideEmpty}
          />
          {deal.due_date && (
            <FieldRow label="Prazo" value={deal.due_date} displayValue={fmt.date(deal.due_date)} readOnly hideIfEmpty={hideEmpty} />
          )}
          <FieldRow label="Motivo da Perda" value={deal.lost_reason} onSave={(value) => handleUpdateField('lost_reason', value)} hideIfEmpty={hideEmpty} />
          <FieldRow label="Data de Criação" value={deal.created_at} displayValue={fmt.date(deal.created_at)} readOnly hideIfEmpty={hideEmpty} />
        </CollapsibleSection>

        <CollapsibleSection title="UTM" defaultOpen={false}>
          <FieldRow label="UTM Source" value={deal.utm_source} onSave={(value) => handleUpdateField('utm_source', value)} hideIfEmpty={hideEmpty} />
          <FieldRow label="UTM Medium" value={deal.utm_medium} onSave={(value) => handleUpdateField('utm_medium', value)} hideIfEmpty={hideEmpty} />
          <FieldRow label="UTM Campaign" value={deal.utm_campaign} onSave={(value) => handleUpdateField('utm_campaign', value)} hideIfEmpty={hideEmpty} />
          <FieldRow label="UTM Content" value={deal.utm_content} onSave={(value) => handleUpdateField('utm_content', value)} hideIfEmpty={hideEmpty} />
          <FieldRow label="Canal de Aquisição" value={deal.acquisition_channel} onSave={(value) => handleUpdateField('acquisition_channel', value)} hideIfEmpty={hideEmpty} />
        </CollapsibleSection>

        <CollapsibleSection title="Links" defaultOpen={false}>
          <FieldRow label="Landing Page" value={deal.landing_page_url} onSave={(value) => handleUpdateField('landing_page_url', value)} type="url" hideIfEmpty={hideEmpty} />
          <FieldRow label="Proposta" value={deal.proposal_url} onSave={(value) => handleUpdateField('proposal_url', value)} type="url" hideIfEmpty={hideEmpty} />
          <FieldRow label="Link de Pagamento" value={deal.payment_url} onSave={(value) => handleUpdateField('payment_url', value)} type="url" hideIfEmpty={hideEmpty} />
          <FieldRow label="Link de Agendamento" value={deal.scheduling_url} onSave={(value) => handleUpdateField('scheduling_url', value)} type="url" hideIfEmpty={hideEmpty} />
          <FieldRow label="Contrato" value={deal.contract_url} onSave={(value) => handleUpdateField('contract_url', value)} type="url" hideIfEmpty={hideEmpty} />
        </CollapsibleSection>

        <CollapsibleSection title="Outros negócios deste contato">
          <div className="flex flex-col">
            {otherDeals.length === 0 ? (
              <div className="p-5 text-center text-[11px] italic text-muted-foreground">
                Nenhum outro negócio para este contato.
              </div>
            ) : (
              otherDeals.map((otherDeal) => (
                <div
                  key={otherDeal.id}
                  className="flex items-center justify-between border-b border-border/5 px-5 py-3 transition-colors hover:bg-muted/5"
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[12px] font-bold text-foreground">{otherDeal.title}</span>
                    <span className="text-[11px] text-muted-foreground">
                      {DEAL_STATUS_LABELS[otherDeal.status] ?? otherDeal.status} · {otherDeal.value != null ? fmt.currencyValue(otherDeal.value) : 'Sem valor'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenDeal(otherDeal.id)}
                    className="rounded-lg p-2 text-brand-light transition-colors hover:bg-brand-light/10"
                    title="Abrir negócio"
                    aria-label={`Abrir o negócio ${otherDeal.title}`}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </CollapsibleSection>

        <CustomFieldsInline
          entityType="deal"
          fields={customFields}
          fieldValues={fieldValues}
          hideEmpty={hideEmpty}
          canManage={canManageFields}
          onSaveValue={handleUpdateCustomField}
          onRefresh={onRefresh}
        />
      </div>
    </div>
  )
}
