const BRAND = '#0e5a3c'

/**
 * Fundo animado das telas de auth.
 * Evoca o movimento em espiral do "P" da marca WeNorth CRM:
 * anéis concêntricos fluindo, dois grupos girando em sentidos opostos
 * e o símbolo da marca grande e difuso ao fundo.
 */
export function FlowBackground() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
      {/* Base */}
      <div className="absolute inset-0 bg-[rgb(var(--pf-bunker))]" />

      {/* Glow verde central (respira) */}
      <div className="absolute left-1/2 top-1/2 h-[820px] w-[820px] -translate-x-1/2 -translate-y-1/2">
        <div className="auth-flow-breathe absolute inset-0 rounded-full bg-[radial-gradient(circle,hsl(158_50%_53%/0.16),transparent_62%)] blur-2xl" />
      </div>
      <div className="absolute -right-40 -top-40 h-[460px] w-[460px] rounded-full bg-[hsl(140_70%_50%/0.06)] blur-3xl" />
      <div className="absolute -bottom-40 -left-32 h-[420px] w-[420px] rounded-full bg-[hsl(158_50%_53%/0.05)] blur-3xl" />

      {/* Símbolo da marca, grande e difuso, girando */}
      <svg
        className="auth-flow-spin absolute left-1/2 top-1/2 h-[1100px] w-[1100px] -translate-x-1/2 -translate-y-1/2 opacity-[0.04]"
        viewBox="0 0 604.6 743.85"
        fill="none"
      >
        <path
          fill={BRAND}
          d="M256.15,400.09c9.06,22.94,27.45,42.25,49.7,55.08,51.82,29.9,113.42,20.65,159.43-15.72,44.24-34.98,69.1-87.8,68.72-144.51-.76-110.92-83.26-203.14-192.17-220.35C195.54,51.47,71.18,163.43,71.28,309.53l.23,318.18c.02,26.15,19.61,45.55,44.28,46.67,25.08,1.14,47.27-18.36,47.38-45.06l.59-151.37c22.25,21.03,44.12,40.01,70.8,54.08l.18,86.9c.04,17.95-2.76,34.44-8.96,50.92-19.19,51.02-69.76,80.23-123.72,72.87C38.34,734.04-.06,682.74,0,618.71l.28-314.64C.41,163.09,104.59,33.85,242.38,6.11c122.74-24.71,245.91,26.86,314.61,131.07,76.25,115.66,61.9,275.28-50.31,360.02-52.5,39.65-118.23,55.39-182.19,41.48-89.99-19.56-152.78-97.51-154.7-189.17-.51-24.33-1.44-46,4.99-69.54,13.2-48.35,49.08-87.08,98.75-99.38,51.1-12.66,106.09,7.26,136.83,49.68,26.25,36.24,31.25,82.05,10.42,122.52-30.62,59.48-107.5,79.65-162.53,46.2l-2.1,1.1ZM256.9,397.62c-.62-1.22-2.31-.79-2.16.71l2.16-.71Z"
        />
      </svg>

      {/* Anéis concêntricos fluindo (sentido horário) */}
      <svg
        className="auth-flow-spin absolute left-1/2 top-1/2 h-[760px] w-[760px] -translate-x-1/2 -translate-y-1/2"
        viewBox="0 0 400 400"
        fill="none"
      >
        <g stroke={BRAND} strokeLinecap="round" fill="none">
          <circle className="auth-flow-line" cx="200" cy="200" r="60" strokeOpacity="0.22" strokeWidth="1.5" />
          <circle className="auth-flow-line--slow" cx="200" cy="200" r="110" strokeOpacity="0.16" strokeWidth="1.2" />
          <circle className="auth-flow-line" cx="200" cy="200" r="165" strokeOpacity="0.12" strokeWidth="1" />
          <circle className="auth-flow-line--slow" cx="200" cy="200" r="198" strokeOpacity="0.08" strokeWidth="1" />
        </g>
      </svg>

      {/* Arcos contra-girando (sentido anti-horário) */}
      <svg
        className="auth-flow-spin-rev absolute left-1/2 top-1/2 h-[980px] w-[980px] -translate-x-1/2 -translate-y-1/2"
        viewBox="0 0 400 400"
        fill="none"
      >
        <g stroke={BRAND} strokeLinecap="round" fill="none">
          <path className="auth-flow-line" d="M200 60 A140 140 0 0 1 340 200" strokeOpacity="0.18" strokeWidth="1.4" />
          <path className="auth-flow-line--slow" d="M200 340 A140 140 0 0 1 60 200" strokeOpacity="0.14" strokeWidth="1.2" />
          <path className="auth-flow-line" d="M95 95 A148 148 0 0 1 305 95" strokeOpacity="0.10" strokeWidth="1" />
        </g>
      </svg>

      {/* Grid de pontos verde, bem sutil */}
      <div
        className="absolute inset-0 opacity-[0.06]"
        style={{
          backgroundImage: `radial-gradient(circle, ${BRAND} 1px, transparent 1px)`,
          backgroundSize: '30px 30px',
        }}
      />

      {/* Vinheta — escurece bordas, foca no centro */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_35%,rgb(var(--pf-bunker))_85%)]" />
    </div>
  )
}
