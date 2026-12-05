import { useEffect, useState } from 'react'
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock3,
  CloudOff,
  GitCompareArrows,
  History,
  Laptop,
  Layers3,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wifi,
} from 'lucide-react'
import Brand from './components/Brand.jsx'
import DeviceScene from './components/DeviceScene.jsx'
import Header from './components/Header.jsx'
import ProductPreview from './components/ProductPreview.jsx'
import SectionHeading from './components/SectionHeading.jsx'
import { Link } from 'react-router-dom'

const currentYear = new Date().getFullYear()

const features = [
  {
    icon: Layers3,
    title: 'The whole working context',
    description:
      'The concept brings open work, recent activity, and the place you paused into one working context.',
    tone: 'blue',
  },
  {
    icon: CloudOff,
    title: 'Ready for offline moments',
    description:
      'An offline-first approach is central to the product direction, including a local snapshot when a connection drops.',
    tone: 'mint',
  },
  {
    icon: GitCompareArrows,
    title: 'Changes you can reason about',
    description:
      'The intended flow makes it easier to compare diverging device states before choosing what to keep.',
    tone: 'amber',
  },
  {
    icon: History,
    title: 'A clear way back',
    description:
      'A proposed recovery timeline makes the last known working state easier to find.',
    tone: 'violet',
  },
]

const steps = [
  {
    number: '01',
    title: 'Capture the moment',
    description:
      'Persisto is designed to gather the context around a session, not just remember a URL.',
  },
  {
    number: '02',
    title: 'Keep your place',
    description:
      'A local snapshot gives interruptions and network changes less power to break your flow.',
  },
  {
    number: '03',
    title: 'Continue elsewhere',
    description:
      'Return on another screen and pick up from a clear view of where you left off.',
  },
]

function FeatureGrid() {
  return (
    <div className="feature-grid">
      {features.map(({ icon: Icon, title, description, tone }, index) => (
        <article className="feature-item" data-reveal key={title}>
          <div className={`feature-icon feature-icon-${tone}`}>
            <Icon size={21} strokeWidth={1.8} aria-hidden="true" />
          </div>
          <div className="feature-copy">
            <span className="feature-index">0{index + 1}</span>
            <h3>{title}</h3>
            <p>{description}</p>
          </div>
          <ArrowUpRight className="feature-arrow" size={18} aria-hidden="true" />
        </article>
      ))}
    </div>
  )
}

function OfflinePanel() {
  return (
    <div className="offline-visual" data-reveal role="img" aria-label="Illustrative offline state">
      <div className="offline-visual-head">
        <span className="offline-window-dots" aria-hidden="true"><i /><i /><i /></span>
        <span>ILLUSTRATIVE CONCEPT</span>
        <span className="offline-badge"><CloudOff size={13} /> Offline</span>
      </div>
      <div className="offline-main">
        <div className="offline-icon-wrap"><Wifi size={21} /></div>
        <p className="offline-label">CONNECTION INTERRUPTED</p>
        <h3>Your place is held.</h3>
        <p className="offline-description">Local snapshot | Product brief | 10:42 AM</p>
      </div>
      <div className="offline-queue">
        <div className="queue-status"><span className="queue-dot" /> Waiting to reconcile</div>
        <span>When you reconnect</span>
      </div>
    </div>
  )
}

function ConflictPreview() {
  const [selected, setSelected] = useState('laptop')

  return (
    <div className="conflict-preview" data-reveal>
      <div className="conflict-preview-top">
        <span className="conflict-chip"><GitCompareArrows size={14} /> STATE COMPARISON</span>
        <span className="conflict-demo-label">Illustrative preview</span>
      </div>
      <p className="conflict-prompt">Two versions of the same workspace.</p>
      <div className="version-list" role="group" aria-label="Choose an illustrative workspace version">
        <button
          className={`version-option ${selected === 'laptop' ? 'is-selected' : ''}`}
          type="button"
          aria-pressed={selected === 'laptop'}
          onClick={() => setSelected('laptop')}
        >
          <span className="version-device"><Laptop size={18} /></span>
          <span className="version-details"><strong>Laptop state</strong><small>Product brief | edited 10:42</small></span>
          <span className="version-check"><Check size={14} /></span>
        </button>
        <button
          className={`version-option ${selected === 'phone' ? 'is-selected' : ''}`}
          type="button"
          aria-pressed={selected === 'phone'}
          onClick={() => setSelected('phone')}
        >
          <span className="version-device"><Smartphone size={18} /></span>
          <span className="version-details"><strong>Phone state</strong><small>Research notes | edited 10:39</small></span>
          <span className="version-check"><Check size={14} /></span>
        </button>
      </div>
      <div className="conflict-preview-foot">
        <span><ShieldCheck size={15} /> Review before restoring</span>
        <span className="selected-state">Selected: {selected === 'laptop' ? 'Laptop' : 'Phone'}</span>
      </div>
    </div>
  )
}

function RecoveryTimeline() {
  const events = [
    { time: '10:42', title: 'Product brief', detail: 'Last active on laptop', color: 'blue' },
    { time: '10:18', title: 'Research notes', detail: 'Two tabs in progress', color: 'mint' },
    { time: '09:54', title: 'Planning board', detail: 'Last checkpoint', color: 'amber' },
  ]

  return (
    <div className="timeline-card" data-reveal>
      <div className="timeline-card-header">
        <div><span className="mini-label">ILLUSTRATIVE SESSION</span><h3>Today, so far</h3></div>
        <button type="button" className="timeline-filter" aria-label="Current day">Today <ArrowDown size={13} /></button>
      </div>
      <div className="timeline-events">
        {events.map((event, index) => (
          <div className={`timeline-event timeline-${event.color}`} key={event.time}>
            <div className="timeline-track"><span className="timeline-node" />{index < events.length - 1 && <span className="timeline-line" />}</div>
            <time>{event.time}</time>
            <div className="timeline-event-copy"><strong>{event.title}</strong><span>{event.detail}</span></div>
            {index === 0 && <span className="timeline-latest">LATEST</span>}
          </div>
        ))}
      </div>
      <div className="timeline-footer"><Clock3 size={15} /> A clearer trail back to your work</div>
    </div>
  )
}

function PricingNote() {
  return (
    <section className="pricing-section" id="pricing" aria-labelledby="pricing-title">
      <div className="section-inner pricing-inner" data-reveal>
        <div>
          <span className="eyebrow eyebrow-dark"><span className="eyebrow-mark" /> SIMPLE BY DESIGN</span>
          <h2 id="pricing-title">Pricing is taking shape.</h2>
          <p>We are working out a plan that respects the way people actually work. Details are coming later.</p>
        </div>
        <Link className="button button-dark" to="/register">Open your workspace <ArrowUpRight size={17} /></Link>
      </div>
    </section>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <div className="footer-main">
        <div className="footer-brand-block">
          <Brand />
          <p>Your Work. Your State.<br />Always in Sync.</p>
        </div>
        <div className="footer-links">
          <a href="#how">How it works</a>
          <a href="#features">Features</a>
          <a href="#offline">Offline-first</a>
          <a href="#pricing">Pricing</a>
        </div>
        <a className="back-to-top" href="#top">Back to top <ArrowUpRight size={15} /></a>
      </div>
      <div className="footer-bottom">
        <span>Copyright {currentYear} Persisto</span>
        <span>Make room for interrupted work.</span>
      </div>
    </footer>
  )
}

function App() {
  useEffect(() => {
    document.documentElement.classList.add('has-reveal')
    const revealObserver = new IntersectionObserver((entries, observer) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible')
          observer.unobserve(entry.target)
        }
      })
    }, { threshold: 0.12 })

    document.querySelectorAll('[data-reveal]').forEach((element) => revealObserver.observe(element))
    return () => revealObserver.disconnect()
  }, [])

  return (
    <>
      <Header />
      <main>
        <section className="hero-section" id="top" aria-labelledby="hero-title">
          <div className="hero-layout">
            <div className="hero-copy">
              <span className="eyebrow eyebrow-light"><span className="eyebrow-mark" /> A PRODUCT CONCEPT FOR CONTINUITY</span>
              <h1 id="hero-title">Your work.<br />Right where<br /><span>you left it.</span></h1>
              <p className="hero-description">A product concept for picking up where you left off across devices, interruptions, and changing connections.</p>
              <div className="hero-actions">
                <Link className="button button-primary" to="/register">Open your workspace <ArrowUpRight size={17} /></Link>
                <a className="text-link text-link-light" href="#how">See how it works <ArrowRight size={16} /></a>
              </div>
              <div className="hero-footnote"><span className="footnote-rule" /> Your Work. Your State. Always in Sync.</div>
            </div>
            <DeviceScene />
          </div>
          <a className="hero-scroll" href="#how"><span>SCROLL TO EXPLORE</span><ArrowDown size={15} /></a>
        </section>

        <section className="how-section section-padding" id="how" aria-labelledby="how-title">
          <div className="section-inner">
            <SectionHeading
              eyebrow="A LITTLE MORE CONTINUITY"
              title="Less setup. More picking up."
              description="A simpler way to return to the work already in motion, wherever the next moment happens."
              id="how-title"
            />
            <div className="steps-grid">
              {steps.map((step) => (
                <article className="step-item" data-reveal key={step.number}>
                  <span className="step-number">{step.number}</span>
                  <div className="step-rule" />
                  <h3>{step.title}</h3>
                  <p>{step.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="features-section section-padding" id="features" aria-labelledby="features-title">
          <div className="section-inner">
            <SectionHeading
              eyebrow="DESIGNED FOR THE IN-BETWEEN"
              title="The details around your work matter."
              description="Persisto is being shaped around the moments that make starting again feel harder than it should."
              id="features-title"
            />
            <FeatureGrid />
          </div>
        </section>

        <section className="offline-section section-padding" id="offline" aria-labelledby="offline-title">
          <div className="section-inner offline-layout">
            <div className="offline-copy" data-reveal>
              <span className="eyebrow eyebrow-light"><span className="eyebrow-mark" /> BUILT FOR THE REAL WORLD</span>
              <h2 id="offline-title">Offline does not have to mean starting over.</h2>
              <p>When a connection disappears, your next thought should not have to. Persisto is being designed around a local snapshot that can be reconciled when you are back online.</p>
              <div className="offline-points">
                <div><Check size={16} /><span>Local context stays close</span></div>
                <div><RefreshCw size={16} /><span>Reconnection is part of the plan</span></div>
              </div>
            </div>
            <OfflinePanel />
          </div>
        </section>

        <section className="conflict-section section-padding" id="conflicts" aria-labelledby="conflict-title">
          <div className="section-inner conflict-layout">
            <div className="conflict-copy" data-reveal>
              <span className="eyebrow eyebrow-dark"><span className="eyebrow-mark" /> WHEN STATES DIVERGE</span>
              <h2 id="conflict-title">A clear choice beats a quiet overwrite.</h2>
              <p>If two devices move forward differently, the design should help you compare the context and choose what comes next.</p>
              <a className="text-link text-link-dark" href="#timeline">See the recovery timeline <ArrowRight size={16} /></a>
            </div>
            <ConflictPreview />
          </div>
        </section>

        <section className="timeline-section section-padding" id="timeline" aria-labelledby="timeline-title">
          <div className="section-inner timeline-layout">
            <div className="timeline-copy" data-reveal>
              <span className="eyebrow eyebrow-dark"><span className="eyebrow-mark" /> A WAY BACK THROUGH THE DAY</span>
              <h2 id="timeline-title">Find the moment you meant to return to.</h2>
              <p>The recovery timeline concept makes recent working context easier to scan, so getting back in is a choice, not a reconstruction project.</p>
              <div className="timeline-note"><span className="timeline-note-icon"><History size={17} /></span><span>Illustrative preview<br /><strong>No live account connected</strong></span></div>
            </div>
            <RecoveryTimeline />
          </div>
        </section>

        <section className="product-section section-padding" id="product" aria-labelledby="product-title">
          <div className="section-inner">
            <SectionHeading
              eyebrow="A CLOSER LOOK"
              title="A calmer way back into your work."
              description="An early product direction, shown as a visual concept. Create an account to save your workspace."
              id="product-title"
              light
            />
            <ProductPreview />
          </div>
        </section>

        <PricingNote />
      </main>
      <Footer />
    </>
  )
}

export default App
