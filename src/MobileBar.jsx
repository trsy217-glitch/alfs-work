import { useEffect, useState } from 'react'
import { SideMenu } from './BlogFrame.jsx'
import { CUSTOMER_TABS, customerHome } from './org.js'

// 휴대폰 아래 탭바 — 엄지로 바로: 오늘 할 일 · 고객 · 업무일지 · 일정 · 전체 메뉴
export default function MobileBar({ ctx, tab, badges }) {
  const [open, setOpen] = useState(false)
  useEffect(() => setOpen(false), [tab])
  useEffect(() => {
    if (!open) return
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [open])
  const cust = customerHome(ctx.me.role)
  const items = [
    { k: 'today', n: '오늘 할 일', i: '✅' },
    { k: cust, n: '고객', i: '👥', on: CUSTOMER_TABS },
    { k: 'journal', n: '업무일지', i: '📝' },
    { k: 'schedule', n: '일정', i: '📅' },
  ]
  const badgeOf = (it) => (it.on ? it.on.reduce((a, k) => a + (badges[k] || 0), 0) : (badges[it.k] || 0))
  return <>
    <nav className="mbar" aria-label="빠른 메뉴">
      {items.map((it) => {
        const on = !open && (tab === it.k || it.on?.includes(tab))
        const b = badgeOf(it)
        return (
          <button type="button" key={it.n} aria-current={on ? 'page' : undefined} onClick={() => { setOpen(false); ctx.go(it.k) }}>
            <span aria-hidden>{it.i}</span>{it.n}{b > 0 && <i className="badge">{b}</i>}
          </button>
        )
      })}
      <button type="button" aria-expanded={open} aria-current={open ? 'page' : undefined} onClick={() => setOpen((v) => !v)}>
        <span aria-hidden>☰</span>전체 메뉴
      </button>
    </nav>
    {open && (
      <div className="mdrawer" role="dialog" aria-label="전체 메뉴" onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
        <div className="mdrawer-in">
          <div className="mdrawer-h"><b>전체 메뉴</b><button type="button" className="x" aria-label="닫기" onClick={() => setOpen(false)}>×</button></div>
          <SideMenu ctx={ctx} tab={tab} badges={badges} go={(k) => { setOpen(false); ctx.go(k) }} moreDefault />
          <a className="bl-i" href="https://alfs.kr" target="_blank" rel="noopener noreferrer">alfs.kr 홈페이지 ↗</a>
        </div>
      </div>
    )}
  </>
}
