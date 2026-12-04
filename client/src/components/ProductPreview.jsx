import { ArrowRight, Check, Clock3, Laptop, Smartphone } from 'lucide-react'
import { useState } from 'react'

const previews = {
  paused: {
    label: 'Paused on laptop',
    time: '10:42 AM',
    note: 'Your last open thread was the launch narrative.',
    status: 'Local snapshot preview',
  },
  returned: {
    label: 'Back on phone',
    time: '11:06 AM',
    note: 'A clear trail shows what was active before you switched.',
    status: 'Resume point preview',
  },
}

function ProductPreview() {
  const [activePreview, setActivePreview] = useState('paused')
  const preview = previews[activePreview]

  return (
    <div className="product-preview" data-reveal>
      <div className="preview-browser-bar">
        <div className="preview-window-dots"><i /><i /><i /></div>
        <div className="preview-address"><span className="preview-lock">P</span> concept.persisto.example / workspace</div>
        <span className="preview-concept">ILLUSTRATIVE UI</span>
      </div>
      <div className="preview-app">
        <aside className="preview-sidebar">
          <div className="preview-sidebar-brand"><span className="preview-logo-mark"><Check size={12} /></span> Persisto</div>
          <span className="preview-side-label">YOUR SPACE</span>
          <span className="preview-side-link preview-side-link-active"><span className="preview-side-bullet" /> Product brief</span>
          <span className="preview-side-link"><span className="preview-side-bullet preview-bullet-mint" /> Research notes</span>
          <span className="preview-side-link"><span className="preview-side-bullet preview-bullet-amber" /> Planning board</span>
          <div className="preview-sidebar-footer"><span className="preview-profile">A</span><span>Alex Morgan<small>Personal workspace</small></span></div>
        </aside>
        <div className="preview-main">
          <div className="preview-main-top">
            <div className="preview-crumb">Workspace <span>/</span> Product brief</div>
            <div className="preview-device-tabs" role="group" aria-label="Product preview state">
              <button
                type="button"
                  aria-pressed={activePreview === 'paused'}
                className={activePreview === 'paused' ? 'preview-tab preview-tab-active' : 'preview-tab'}
                onClick={() => setActivePreview('paused')}
              ><Laptop size={14} /> Paused</button>
              <button
                type="button"
                  aria-pressed={activePreview === 'returned'}
                className={activePreview === 'returned' ? 'preview-tab preview-tab-active' : 'preview-tab'}
                onClick={() => setActivePreview('returned')}
              ><Smartphone size={14} /> Returned</button>
            </div>
          </div>
          <div className="preview-content">
            <div className="preview-context-line"><span className="preview-context-dot" /> {preview.status}</div>
            <div className="preview-title-row"><div><span className="preview-date">MONDAY | OCTOBER 14</span><h3>{preview.label}</h3></div><span className="preview-time"><Clock3 size={14} /> {preview.time}</span></div>
            <p className="preview-note">{preview.note}</p>
            <div className="preview-document">
              <div className="preview-document-icon"><Check size={14} /></div>
              <div className="preview-document-copy"><strong>Launch narrative</strong><span>Product brief | Draft in progress</span></div>
              <span className="preview-open" aria-hidden="true"><ArrowRight size={15} /></span>
            </div>
            <div className="preview-document preview-document-secondary">
              <div className="preview-document-icon preview-document-icon-muted"><Check size={14} /></div>
              <div className="preview-document-copy"><strong>Research notes</strong><span>Two references | Updated earlier</span></div>
              <span className="preview-saved"><Check size={13} /> Saved</span>
            </div>
          </div>
          <div className="preview-bottom-note"><span><Check size={13} /> Concept interface</span><span>Not connected to a live account</span></div>
        </div>
      </div>
    </div>
  )
}

export default ProductPreview