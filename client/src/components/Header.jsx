import { ArrowUpRight, Menu, X } from 'lucide-react'
import { useState } from 'react'
import Brand from './Brand.jsx'

const links = [
  { label: 'How it works', href: '#how' },
  { label: 'Features', href: '#features' },
  { label: 'Offline-first', href: '#offline' },
  { label: 'Pricing', href: '#pricing' },
]

function Header() {
  const [menuOpen, setMenuOpen] = useState(false)

  function closeMenu() {
    setMenuOpen(false)
  }

  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav className={`primary-nav ${menuOpen ? 'nav-open' : ''}`} id="main-navigation" aria-label="Main navigation">
          {links.map((link) => (
            <a href={link.href} key={link.href} onClick={closeMenu}>{link.label}</a>
          ))}
          <a className="nav-mobile-cta" href="#product" onClick={closeMenu}>Explore the product <ArrowUpRight size={16} /></a>
        </nav>
        <a className="header-cta" href="#product">Explore the product <ArrowUpRight size={16} /></a>
        <button
          className="menu-toggle"
          type="button"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="main-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
      </div>
    </header>
  )
}

export default Header