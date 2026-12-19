import { useEffect, useState } from 'react'
import { SideMenu } from './BlogFrame.jsx'

// 휴대폰 아래 탭바 — 엄지로 바로: 사무실 · 대시보드 · 내 고객 · 업무일지 · 전체 메뉴
const MY_CUSTOMERS = { tm: 'scout', sales: 'sales', lead: 'sales', manager: 'partners' }

export default function MobileBar({ ctx, tab, badges }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [tab])
  useEffect(() => {
    if (!open) return
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [open])
  const cust = MY_CUSTOMERS[ctx.me.role] || 'scout'
  const items = [
    { k: 'hq', n: '사무실', i: '🏢' },
    { k: 'dash', n: '대시보드', i: '📊' },
    { k: cust, n: '내 고객', i: '👥', on: ['scout', 'sales', 'trial', 'partners', 'sheets'] },
    { k: 'journal', n: '업무일지', i: '📝' },
  ]
  const all = Object.values(badges).reduce((a, b) => a + (b || 0), 0)
  const shown = items.reduce((a, it) => a + (badges[it.k] || 0), 0)
  return <>
    <nav className="mbar" aria-label="빠른 메뉴">
      {items.map((it) => {
        const on = !open && (tab === it.k || it.on?.includes(tab))
        return (
          <button type="button" key={it.n} aria-current={on ? 'page' : undefined} onClick={() => { setOpen(false); ctx.go(it.k) }}>
            <span aria-hidden>{it.i}</span>{it.n}{badges[it.k] > 0 && <i className="badge">{badges[it.k]}</i>}
          </button>
        )
      })}
      <button type="button" aria-expanded={open} aria-current={open ? 'page' : undefined} onClick={() => setOpen((v) => !v)}>
        <span aria-hidden>☰</span>전체 메뉴{all - shown > 0 && <i className="badge">{all - shown}</i>}
      </button>
    </nav>
    {open && (
      <div className="mdrawer" role="dialog" aria-label="전체 메뉴" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="mdrawer-in">
          <div className="mdrawer-h"><b>전체 메뉴</b><button type="button" className="x" aria-label="닫기" onClick={() => setOpen(false)}>×</button></div>
          <SideMenu ctx={ctx} tab={tab} badges={badges} go={(k) => { setOpen(false); ctx.go(k) }} />
          <a className="bl-i" href="https://alfs.kr" target="_blank" rel="noopener noreferrer">alfs.kr 홈페이지 ↗</a>
        </div>
      </div>
    )}
  </>
}
