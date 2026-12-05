import { Activity, ArrowDown, ArrowUp, BarChart3, GripVertical, MoreHorizontal, Pencil, Table2, Trash2, Users, X } from 'lucide-react'
import { useRef, useState } from 'react'
import WidgetContents from './WidgetContents.jsx'

const widgetMeta = {
  revenueChart: { icon: BarChart3, category: 'FINANCIALS' },
  userAnalytics: { icon: Users, category: 'AUDIENCE' },
  transactionTable: { icon: Table2, category: 'FINANCIALS' },
  activityFeed: { icon: Activity, category: 'TEAM' },
  notes: { icon: Pencil, category: 'PERSONAL' },
  taskChecklist: { icon: X, category: 'PERSONAL' },
}

function WidgetCard({ widget, index, count, onWidgetChange, onRemove, onResize, onMove, onDragStart, onDrop }) {
  const meta = widgetMeta[widget.type] ?? widgetMeta.notes
  const Icon = meta.icon
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState(widget.title)
  const cancelingTitle = useRef(false)

  function commitTitle() {
    if (cancelingTitle.current) {
      cancelingTitle.current = false
      return
    }
    const title = titleDraft.trim().slice(0, 80)
    if (title) onWidgetChange(widget.id, { title })
    else setTitleDraft(widget.title)
    setEditingTitle(false)
  }

  function startDrag(event) {
    if (event.target.closest('button, input, textarea, select')) {
      event.preventDefault()
      return
    }
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', widget.id)
    onDragStart(widget.id)
  }

  return (
    <article
      className={`dashboard-widget ${widget.size === 'wide' ? 'widget-wide' : ''}`}
      draggable
      onDragStart={startDrag}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault()
        const draggedId = event.dataTransfer.getData('text/plain')
        if (draggedId) onDrop(draggedId, widget.id)
      }}
      onDragEnd={() => onDragStart(null)}
    >
      <header className="widget-header">
        <div className="widget-title-wrap">
          <span className="widget-type-icon"><Icon size={15} /></span>
          <div className="widget-title-copy">
            <span className="widget-category">{meta.category}</span>
            {editingTitle ? (
              <input
                className="widget-title-input"
                aria-label={`Widget title for ${widget.title}`}
                autoFocus
                maxLength={80}
                value={titleDraft}
                onChange={(event) => setTitleDraft(event.target.value)}
                onBlur={commitTitle}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    cancelingTitle.current = true
                    setTitleDraft(widget.title)
                    setEditingTitle(false)
                    event.currentTarget.blur()
                  }
                }}
              />
            ) : <h2>{widget.title}</h2>}
          </div>
        </div>
        <div className="widget-actions">
          <span className="widget-drag-hint" title="Drag to reorder"><GripVertical size={16} /></span>
          <button type="button" title={`Edit ${widget.title} title`} aria-label={`Edit ${widget.title} title`} onClick={() => { setTitleDraft(widget.title); setEditingTitle(true) }}><Pencil size={13} /></button>
          <button type="button" title="Move up" aria-label={`Move ${widget.title} up`} disabled={index === 0} onClick={() => onMove(index, index - 1)}><ArrowUp size={14} /></button>
          <button type="button" title="Move down" aria-label={`Move ${widget.title} down`} disabled={index === count - 1} onClick={() => onMove(index, index + 1)}><ArrowDown size={14} /></button>
          <button type="button" title={widget.size === 'wide' ? 'Make half width' : 'Make full width'} aria-label={`${widget.size === 'wide' ? 'Make half width' : 'Make full width'}: ${widget.title}`} onClick={() => onResize(widget.id)}><MoreHorizontal size={15} /></button>
          <button type="button" title={`Remove ${widget.title}`} aria-label={`Remove ${widget.title}`} onClick={() => onRemove(widget.id)}><Trash2 size={14} /></button>
        </div>
      </header>
      <div className="widget-body">
        <WidgetContents
          widget={widget}
          onSettingsChange={(settings) => onWidgetChange(widget.id, { settings })}
          onFiltersChange={(filters) => onWidgetChange(widget.id, { filters })}
        />
      </div>
    </article>
  )
}

export default WidgetCard
