interface PipeFlowLogoProps {
  /** Mantido por compatibilidade: o visual é o mesmo nos dois casos. */
  variant?: 'sidebar' | 'default'
  /** Só a marca "W", sem o nome — usado na sidebar colapsada. */
  compact?: boolean
}

/** Logotipo do WeNorth CRM: ícone "W" + nome escrito com a fonte do sistema. */
export function PipeFlowLogo({ compact = false }: PipeFlowLogoProps) {
  return (
    <div className="flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/wenorth-icon.svg"
        alt="WeNorth CRM"
        width={36}
        height={36}
        className="h-9 w-9 flex-shrink-0 rounded-xl select-none"
      />

      {!compact && (
        <div className="flex flex-col leading-none">
          <span className="text-[17px] font-bold tracking-tight text-brand-light select-none">WeNorth</span>
          <span className="text-[10px] font-medium tracking-[0.06em] text-slate uppercase mt-1">CRM</span>
        </div>
      )}
    </div>
  )
}
