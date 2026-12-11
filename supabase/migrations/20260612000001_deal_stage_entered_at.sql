-- "Tempo na etapa" real para os cards da pipeline.
--
-- Antes a UI usava updated_at como aproximação, mas qualquer edição do negócio
-- (valor, título, tag...) zerava o relógio — a métrica mentia. Esta coluna só
-- muda quando o negócio troca de etapa (moveDeal) ou é criado.

alter table public.deals
  add column if not exists stage_entered_at timestamptz not null default now();

-- Backfill: melhor aproximação disponível para os negócios existentes.
update public.deals
  set stage_entered_at = updated_at
  where stage_entered_at > updated_at;
