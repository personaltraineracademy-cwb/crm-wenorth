import { NextRequest, NextResponse } from 'next/server'
import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe/client'
import { handleStripeEvent } from '@/lib/stripe/webhooks'

// Runtime Node: o corpo chega cru (sem transformação), condição para a
// verificação HMAC da assinatura do Stripe.
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  // Sem assinatura não é o Stripe: 400 sempre, mesmo sem o segredo configurado.
  const signature = req.headers.get('stripe-signature')
  if (!signature) {
    return NextResponse.json({ error: 'Assinatura ausente' }, { status: 400 })
  }

  const secret = process.env.STRIPE_WEBHOOK_SECRET
  if (!secret) {
    console.error('[stripe webhook] STRIPE_WEBHOOK_SECRET não configurado')
    // 500: o Stripe reenvia quando a configuração for corrigida.
    return NextResponse.json({ error: 'Webhook não configurado' }, { status: 500 })
  }

  // Corpo cru, exatamente como enviado: é sobre ele que a assinatura é calculada.
  const body = await req.text()

  let event: Stripe.Event
  try {
    event = stripe.webhooks.constructEvent(body, signature, secret)
  } catch {
    return NextResponse.json({ error: 'Assinatura inválida' }, { status: 400 })
  }

  try {
    await handleStripeEvent(event)
  } catch (err) {
    // Falha no Stripe ou no banco: 500 para o Stripe tentar de novo (o
    // tratamento é idempotente, então reprocessar não duplica nada).
    console.error('[stripe webhook] falha ao processar', event.type, event.id, err instanceof Error ? err.message : err)
    return NextResponse.json({ error: 'Falha ao processar o evento' }, { status: 500 })
  }

  return NextResponse.json({ received: true })
}
