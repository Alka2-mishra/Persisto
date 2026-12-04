import Workspace from '../models/Workspace.js'

const demoWidgets = [
  {
    id: 'revenue-main', type: 'revenueChart', title: 'Revenue', size: 'wide', position: 0,
    settings: { range: '7d', unit: 'USD', values: [38, 52, 45, 70, 61, 84, 76] },
    filters: { period: '7d', region: 'all' },
  },
  {
    id: 'users-main', type: 'userAnalytics', title: 'Active users', size: 'medium', position: 1,
    settings: { total: '12,840', change: '+8.4%', segments: [64, 24, 12] },
    filters: { period: '30d' },
  },
  {
    id: 'transactions-main', type: 'transactionTable', title: 'Recent transactions', size: 'wide', position: 2,
    settings: { rows: [
      { id: 'TX-4821', customer: 'Northstar Studio', amount: '$2,480.00', status: 'Complete' },
      { id: 'TX-4819', customer: 'Morrow & Co.', amount: '$840.00', status: 'Processing' },
      { id: 'TX-4816', customer: 'Fieldwork Labs', amount: '$1,260.00', status: 'Complete' },
    ] },
    filters: { status: 'all' },
  },
  {
    id: 'activity-main', type: 'activityFeed', title: 'Team activity', size: 'medium', position: 3,
    settings: { items: [
      { id: 'a1', person: 'Maya Chen', action: 'updated the launch brief', time: '12 min ago', tone: 'blue' },
      { id: 'a2', person: 'Jon Bell', action: 'completed onboarding review', time: '38 min ago', tone: 'mint' },
      { id: 'a3', person: 'Ari Patel', action: 'added 3 research links', time: '1 hr ago', tone: 'amber' },
    ] },
    filters: { period: 'today' },
  },
  {
    id: 'notes-main', type: 'notes', title: 'Working notes', size: 'medium', position: 4,
    settings: { content: 'Launch review\n\n- Confirm first-run sequence\n- Bring research highlights into the brief' },
    filters: {},
  },
  {
    id: 'tasks-main', type: 'taskChecklist', title: 'Next up', size: 'medium', position: 5,
    settings: { items: [
      { id: 't1', label: 'Review launch narrative', done: true },
      { id: 't2', label: 'Share prototype with the team', done: false },
      { id: 't3', label: 'Collect onboarding feedback', done: false },
    ] },
    filters: {},
  },
]

export async function createDemoWorkspace(ownerId) {
  return Workspace.create({
    owner: ownerId,
    name: 'Product operations',
    status: 'active',
    activeTabId: 'overview',
    tabs: [
      { id: 'overview', name: 'Overview', widgets: demoWidgets },
      { id: 'research', name: 'Research', widgets: [] },
    ],
  })
}