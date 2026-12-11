import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { ImageResponse } from 'next/og'

export const runtime = 'nodejs'
export const alt = 'WeNorth CRM: funil de vendas, leads e conversas em um só lugar'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

/**
 * Imagem de compartilhamento (Open Graph, 1200×630). Só texto e cores da marca,
 * sem imagem externa: o logo vem de public/brand/wenorth-icon.svg.
 */
export default async function OpengraphImage() {
  const svg = await readFile(path.join(process.cwd(), 'public', 'brand', 'wenorth-icon.svg'))
  const logo = `data:image/svg+xml;base64,${svg.toString('base64')}`

  return new ImageResponse(
    (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          padding: '0 96px',
          background: '#050606',
          color: '#f4f6f5',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', marginBottom: 48 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logo} width={88} height={88} alt="" style={{ borderRadius: 20 }} />
          <div style={{ display: 'flex', marginLeft: 28, fontSize: 52, fontWeight: 700 }}>
            WeNorth
            <span style={{ marginLeft: 14, color: '#4cc397' }}>CRM</span>
          </div>
        </div>
        <div style={{ display: 'flex', fontSize: 76, fontWeight: 800, lineHeight: 1.1, letterSpacing: -2 }}>
          Organize suas vendas.
        </div>
        <div
          style={{
            display: 'flex',
            fontSize: 76,
            fontWeight: 800,
            lineHeight: 1.1,
            letterSpacing: -2,
            color: '#4cc397',
          }}
        >
          Sem complicação.
        </div>
        <div style={{ display: 'flex', marginTop: 40, fontSize: 32, color: '#d6dbd9' }}>
          Funil de vendas, leads e conversas em um só lugar.
        </div>
      </div>
    ),
    { ...size }
  )
}
