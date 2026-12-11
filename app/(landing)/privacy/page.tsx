import type { Metadata } from 'next'
import { LegalPage, LEGAL_CONTACT_EMAIL, legalLinkClass } from '@/components/landing/LegalPage'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Política de Privacidade',
  description: 'Como o WeNorth CRM coleta, usa e protege as informações de quem usa o serviço.',
}

export default function PrivacyPolicyPage() {
  return (
    <LegalPage title="Política de Privacidade" updatedAt="8 de dezembro de 2026">
      <section>
        <p>
          Esta Política de Privacidade descreve como o <strong>WeNorth CRM</strong> coleta, usa e protege as
          informações de quem usa o serviço, incluindo as integrações com o Instagram e o WhatsApp.
        </p>
      </section>

      <section>
        <h2>1. Informações que coletamos</h2>
        <p>Ao usar o WeNorth CRM, podemos coletar e processar:</p>
        <ul>
          <li>Dados da conta, como nome e e-mail informados no cadastro.</li>
          <li>
            Dados que a sua empresa cadastra no CRM, como leads, negócios, atividades e anotações. Eles ficam
            separados por workspace e só podem ser acessados por quem participa dele.
          </li>
          <li>
            Ao conectar o Instagram Business: nome de usuário e ID da conta, além das mensagens diretas (DMs)
            recebidas e enviadas, para que apareçam na caixa de conversas do WeNorth CRM.
          </li>
          <li>
            Ao conectar o WhatsApp: o número conectado e as mensagens trocadas, para que apareçam na caixa de
            conversas do WeNorth CRM.
          </li>
        </ul>
      </section>

      <section>
        <h2>2. Como usamos as informações</h2>
        <p>As informações são usadas para:</p>
        <ul>
          <li>Fornecer e manter as funcionalidades do CRM, como o recebimento e a resposta de mensagens.</li>
          <li>Sincronizar as conversas dos canais conectados com o funil de vendas do seu workspace.</li>
          <li>Enviar e-mails do serviço, como convites e lembretes de atividades.</li>
          <li>Melhorar a usabilidade e o desempenho do sistema.</li>
        </ul>
      </section>

      <section>
        <h2>3. Exclusão de dados</h2>
        <p>
          Você controla os seus dados. Um administrador do workspace pode desconectar um canal a qualquer
          momento em <strong>Configurações &gt; Canais de Mensagens</strong>. Ao desconectar, o WeNorth CRM
          apaga o acesso à conta conectada e as conversas e mensagens daquele canal. O passo a passo está na
          página{' '}
          <Link href="/delete-user-data" className={legalLinkClass}>
            Exclusão de dados
          </Link>
          .
        </p>
        <p>
          Também é possível pedir a exclusão por e-mail, em{' '}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className={legalLinkClass}>
            {LEGAL_CONTACT_EMAIL}
          </a>
          . Os dados serão removidos em até 48 horas após a solicitação.
        </p>
      </section>

      <section>
        <h2>4. Compartilhamento de dados</h2>
        <p>
          O WeNorth CRM não vende nem aluga os seus dados ou o conteúdo das suas mensagens. Para funcionar,
          usamos prestadores de serviço que processam dados em nosso nome: hospedagem e banco de dados,
          envio de e-mails, processamento de pagamentos e as plataformas de mensagens que você mesmo conecta
          (Meta, para Instagram e WhatsApp). Eles só recebem o necessário para prestar o serviço.
        </p>
      </section>

      <section>
        <h2>5. Contato</h2>
        <p>
          Em caso de dúvida sobre esta política, escreva para{' '}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className={legalLinkClass}>
            {LEGAL_CONTACT_EMAIL}
          </a>
          .
        </p>
      </section>
    </LegalPage>
  )
}
