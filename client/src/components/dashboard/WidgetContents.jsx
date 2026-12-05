import { ArrowUpRight, Check, Clock3, MoreHorizontal, Plus, SlidersHorizontal, Users } from 'lucide-react'
import { useState } from 'react'

const defaultRevenue = [38, 52, 45, 70, 61, 84, 76]
const defaultTransactions = [
  { id: 'TX-4821', customer: 'Northstar Studio', amount: '$2,480.00', status: 'Complete' },
  { id: 'TX-4819', customer: 'Morrow & Co.', amount: '$840.00', status: 'Processing' },
  { id: 'TX-4816', customer: 'Fieldwork Labs', amount: '$1,260.00', status: 'Complete' },
]
const defaultActivities = [
  { id: 'a1', person: 'Maya Chen', action: 'updated the launch brief', time: '12 min ago', tone: 'blue' },
  { id: 'a2', person: 'Jon Bell', action: 'completed onboarding review', time: '38 min ago', tone: 'mint' },
  { id: 'a3', person: 'Ari Patel', action: 'added 3 research links', time: '1 hr ago', tone: 'amber' },
]

function RevenueWidget({ widget, onChange }) {
  const values = widget.settings?.values ?? defaultRevenue
  const range = widget.settings?.range ?? '7d'
  const labels = range === '24h' ? ['8a', '10a', '12p', '2p', '4p', '6p', '8p'] : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

  return (
    <div className="revenue-widget-content">
      <div className="widget-kpi-row">
        <div><span className="widget-muted-label">GROSS VOLUME</span><strong className="widget-kpi">$48,294</strong></div>
        <span className="widget-change"><ArrowUpRight size={13} /> 8.4%</span>
      </div>
      <div className="chart-controls">
        <span className="chart-legend"><i /> Revenue</span>
        <label className="compact-select-label"><SlidersHorizontal size={13} /><span className="sr-only">Revenue chart range</span>
          <select value={range} onChange={(event) => onChange({ ...widget.settings, range: event.target.value })}>
            <option value="24h">24 hours</option>
            <option value="7d">7 days</option>
            <option value="30d">30 days</option>
          </select>
        </label>
      </div>
      <div className="revenue-chart" role="img" aria-label={`Sample revenue chart for the last ${range}`}>
        <div className="chart-grid-lines"><i /><i /><i /><i /></div>
        <div className="chart-bars">
          {values.map((value, index) => (
            <div className="chart-column" key={`${range}-${index}`}>
              <span className={`chart-bar ${index === 5 ? 'chart-bar-highlight' : ''}`} style={{ height: `${value}%` }} />
              <span className="chart-axis-label">{labels[index]}</span>
            </div>
          ))}
        </div>
      </div>
      <div className="widget-footnote"><span>Sample workspace data</span><span>USD</span></div>
    </div>
  )
}

function AnalyticsWidget({ widget, onChange }) {
  const segment = widget.filters?.segment ?? 'all'
  const total = widget.settings?.total ?? '12,840'

  return (
    <div className="analytics-widget-content">
      <div className="analytics-total-row"><strong>{total}</strong><span><ArrowUpRight size={13} /> 8.4%</span></div>
      <div className="analytics-subtitle">Active users <span>vs. previous period</span></div>
      <div className="analytics-chart-wrap">
        <div className="analytics-ring" role="img" aria-label="Sample user segments: 64 percent returning, 24 percent new, 12 percent inactive">
          <div><Users size={16} /><strong>12.8k</strong><small>total</small></div>
        </div>
        <div className="analytics-legend">
          <span><i className="legend-blue" /> Returning <strong>64%</strong></span>
          <span><i className="legend-mint" /> New <strong>24%</strong></span>
          <span><i className="legend-grey" /> Inactive <strong>12%</strong></span>
        </div>
      </div>
      <label className="widget-filter-control"><span>Segment</span>
        <select value={segment} onChange={(event) => onChange({ ...widget.filters, segment: event.target.value })}>
          <option value="all">All users</option>
          <option value="new">New users</option>
          <option value="returning">Returning</option>
        </select>
      </label>
    </div>
  )
}

function TransactionsWidget({ widget, onChange }) {
  const filter = widget.filters?.status ?? 'all'
  const transactions = widget.settings?.rows ?? defaultTransactions
  const visibleRows = transactions.filter((row) => filter === 'all' || row.status.toLowerCase() === filter)

  return (
    <div className="transactions-widget-content">
      <div className="widget-inline-toolbar">
        <span>{visibleRows.length} records <span className="widget-muted-dot" /> Sample data</span>
        <label><span className="sr-only">Filter transactions by status</span>
          <select value={filter} onChange={(event) => onChange({ ...widget.filters, status: event.target.value })}>
            <option value="all">All status</option>
            <option value="complete">Complete</option>
            <option value="processing">Processing</option>
          </select>
        </label>
      </div>
      <div className="table-scroll">
        <table className="transaction-table">
          <thead><tr><th>Transaction</th><th>Customer</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {visibleRows.map((row) => (
              <tr key={row.id}>
                <td className="transaction-id">{row.id}</td>
                <td>{row.customer}</td>
                <td className="transaction-amount">{row.amount}</td>
                <td><span className={`transaction-status transaction-${row.status.toLowerCase()}`}>{row.status}</span></td>
              </tr>
            ))}
            {visibleRows.length === 0 && <tr><td className="table-empty" colSpan="4">No transactions match this filter.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="widget-footnote"><span>Showing {visibleRows.length} of {transactions.length}</span><button type="button" className="widget-inline-action">View all <ArrowUpRight size={13} /></button></div>
    </div>
  )
}

function ActivityWidget({ widget }) {
  const items = widget.settings?.items ?? defaultActivities

  return (
    <div className="activity-widget-content">
      {items.map((item) => (
        <div className="activity-item" key={item.id}>
          <span className={`activity-avatar activity-${item.tone}`}>{item.person.split(' ').map((part) => part[0]).join('')}</span>
          <div className="activity-copy"><p><strong>{item.person}</strong> {item.action}</p><span><Clock3 size={11} /> {item.time}</span></div>
          <MoreHorizontal size={15} className="activity-more" aria-hidden="true" />
        </div>
      ))}
      <button className="widget-inline-action activity-all" type="button">View activity <ArrowUpRight size={13} /></button>
    </div>
  )
}

function NotesWidget({ widget, onChange }) {
  const content = widget.settings?.content ?? ''

  return (
    <div className="notes-widget-content">
      <div className="notes-callout"><span className="notes-pin" /><span>Private to this workspace</span></div>
      <textarea
        aria-label="Workspace notes"
        value={content}
        onChange={(event) => onChange({ ...widget.settings, content: event.target.value })}
        placeholder="Capture a thought or a useful next step..."
        maxLength={3000}
      />
      <div className="widget-footnote"><span>Changes save as you type</span><span>{content.length}/3000</span></div>
    </div>
  )
}

function TasksWidget({ widget, onChange }) {
  const items = widget.settings?.items ?? []
  const completed = items.filter((item) => item.done).length
  const [draftTask, setDraftTask] = useState('')

  function toggleTask(taskId) {
    onChange({
      ...widget.settings,
      items: items.map((item) => item.id === taskId ? { ...item, done: !item.done } : item),
    })
  }

  function addTask() {
    const label = draftTask.trim()
    if (!label || items.length >= 100) return
    onChange({ ...widget.settings, items: [...items, { id: crypto.randomUUID(), label, done: false }] })
    setDraftTask('')
  }

  return (
    <div className="tasks-widget-content">
      <div className="tasks-progress"><span>{completed} of {items.length} complete</span><div><i style={{ width: `${items.length ? completed / items.length * 100 : 0}%` }} /></div></div>
      <div className="task-list">
        {items.map((item) => (
          <label className={`task-row ${item.done ? 'task-done' : ''}`} key={item.id}>
            <input type="checkbox" checked={item.done} onChange={() => toggleTask(item.id)} />
            <span className="task-check"><Check size={12} /></span>
            <span>{item.label}</span>
          </label>
        ))}
      </div>
      <form className="add-task-form" onSubmit={(event) => { event.preventDefault(); addTask() }}>
        <input aria-label="New task" value={draftTask} onChange={(event) => setDraftTask(event.target.value)} maxLength={200} placeholder="Write a next step" />
        <button className="widget-inline-action add-task" type="submit" disabled={!draftTask.trim() || items.length >= 100}><Plus size={14} /> Add task</button>
      </form>
    </div>
  )
}

function WidgetContents({ widget, onSettingsChange, onFiltersChange }) {
  switch (widget.type) {
    case 'revenueChart':
      return <RevenueWidget widget={widget} onChange={onSettingsChange} />
    case 'userAnalytics':
      return <AnalyticsWidget widget={widget} onChange={onFiltersChange} />
    case 'transactionTable':
      return <TransactionsWidget widget={widget} onChange={onFiltersChange} />
    case 'activityFeed':
      return <ActivityWidget widget={widget} />
    case 'notes':
      return <NotesWidget widget={widget} onChange={onSettingsChange} />
    case 'taskChecklist':
      return <TasksWidget widget={widget} onChange={onSettingsChange} />
    default:
      return null
  }
}

export default WidgetContents
