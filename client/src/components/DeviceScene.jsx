import { ArrowUpRight, Check, Circle, FileText, MoreHorizontal, Plus, Search, Smartphone } from 'lucide-react'

function DeviceScene() {
  return (
    <div className="device-scene" data-reveal role="img" aria-label="Illustrative Persisto workspace preview across laptop and phone">
      <div className="scene-caption"><span className="scene-caption-dot" /> PRODUCT CONCEPT</div>
      <div className="scene-halo" />
      <div className="device-laptop">
        <div className="laptop-screen">
          <div className="app-topbar">
            <div className="app-brand"><span className="app-brand-mark"><Circle size={11} /></span> Persisto</div>
            <div className="app-search"><Search size={12} /> <span>Find a workspace</span></div>
            <div className="app-user">A</div>
          </div>
          <div className="app-workspace">
            <aside className="app-sidebar">
              <span className="sidebar-label">WORKSPACES</span>
              <span className="sidebar-item sidebar-item-active"><FileText size={13} /> Product brief</span>
              <span className="sidebar-item"><Circle size={12} /> Research</span>
              <span className="sidebar-item"><Circle size={12} /> Planning</span>
              <div className="sidebar-bottom"><Plus size={12} /> New workspace</div>
            </aside>
            <div className="app-canvas">
              <div className="canvas-heading"><span>MONDAY, OCTOBER 14</span><MoreHorizontal size={15} /></div>
              <h3>Product brief</h3>
              <p className="canvas-subtitle">A focused place for the work in progress.</p>
              <div className="canvas-card canvas-card-blue">
                <span className="canvas-card-kicker">PICK UP HERE</span>
                <strong>Launch narrative</strong>
                <span className="canvas-card-small">Last active | 10:42 AM</span>
                <span className="canvas-card-arrow"><ArrowUpRight size={14} /></span>
              </div>
              <div className="canvas-row">
                <span className="canvas-row-icon"><Check size={12} /></span>
                <span>Outline the first-run experience</span>
                <span className="canvas-row-time">10:18</span>
              </div>
              <div className="canvas-row canvas-row-muted">
                <span className="canvas-row-icon"><Circle size={12} /></span>
                <span>Review open research tabs</span>
                <span className="canvas-row-time">09:54</span>
              </div>
            </div>
          </div>
        </div>
        <div className="laptop-base"><span /></div>
      </div>
      <div className="sync-bridge" aria-hidden="true"><span className="sync-bridge-dot" /></div>
      <div className="phone-device">
        <div className="phone-island" />
        <div className="phone-screen">
          <div className="phone-status"><span>9:41</span><span className="phone-status-icons">● ◔</span></div>
          <div className="phone-greeting">YOUR WORKSPACE <span className="phone-avatar">A</span></div>
          <h3>Good morning.</h3>
          <p className="phone-subtitle">Pick up where you paused.</p>
          <div className="phone-resume-card">
            <span className="phone-card-mark"><FileText size={13} /></span>
            <span className="phone-card-label">CONTINUE</span>
            <strong>Product brief</strong>
            <span className="phone-card-small">Laptop | 10:42 AM</span>
            <span className="phone-card-button"><ArrowUpRight size={14} /></span>
          </div>
          <div className="phone-recent-label">RECENT CONTEXT</div>
          <div className="phone-recent-row"><span className="phone-recent-dot" /> Launch narrative</div>
          <div className="phone-recent-row"><span className="phone-recent-dot phone-recent-dot-mint" /> Research notes</div>
          <div className="phone-nav"><span className="phone-nav-active"><Circle size={13} /></span><span><Circle size={13} /></span><span><Smartphone size={13} /></span></div>
        </div>
      </div>
      <div className="scene-mini-note"><span className="mini-note-icon"><Check size={13} /></span><span>One working context<br /><strong>Across your screens</strong></span></div>
    </div>
  )
}

export default DeviceScene