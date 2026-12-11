import type { Metadata } from 'next'
import { LegalPage, LEGAL_CONTACT_EMAIL, legalLinkClass } from '@/components/landing/LegalPage'

export const metadata: Metadata = {
  title: 'Exclusão de dados',
  description: 'Como desconectar um canal e pedir a exclusão dos dados armazenados no WeNorth CRM.',
}

export default function DeleteUserDataPage() {
  return (
    <LegalPage title="Instruções para exclusão de dados do usuário" updatedAt="8 de dezembro de 2026">
      <section>
        <p>
          O <strong>WeNorth CRM</strong> tem integração com o Instagram e o WhatsApp para a empresa conversar
          com seus leads. Em conformidade com as regras da Meta, estas são as instruções para excluir as
          informações guardadas no sistema que estejam ligadas ao seu perfil.
        </p>
      </section>

      <section>
        <h2>Como desconectar o canal e remover os dados pelo painel</h2>
        <ol>
          <li>
            Entre na sua conta do <strong>WeNorth CRM</strong>. Só administradores do workspace podem
            desconectar canais.
          </li>
          <li>
            No menu, abra <strong>Configurações</strong> e depois <strong>Canais de Mensagens</strong>.
          </li>
          <li>
            Localize o cartão de conexão do <strong>Instagram</strong> (ou do <strong>WhatsApp</strong>).
          </li>
          <li>
            Clique no botão <strong>&ldquo;Desconectar&rdquo;</strong>.
          </li>
          <li>
            Ao desconectar, o WeNorth CRM apaga o acesso à conta conectada e as conversas e mensagens daquele
            canal.
          </li>
        </ol>
      </section>

      <section>
        <h2>Como pedir a remoção dos dados por e-mail</h2>
        <p>
          Se preferir que os dados sejam excluídos sem precisar entrar no painel, envie um e-mail para{' '}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className={legalLinkClass}>
            {LEGAL_CONTACT_EMAIL}
          </a>{' '}
          com o assunto <strong>&ldquo;Solicitação de exclusão de dados&rdquo;</strong>, informando o seu nome
          de usuário do Instagram (@seu_usuario) ou o número do WhatsApp conectado.
        </p>
        <p>
          Removeremos os registros de mensagens e as informações do canal em até <strong>48 horas</strong> e
          confirmaremos por e-mail.
        </p>
      </section>
    </LegalPage>
  )
}
