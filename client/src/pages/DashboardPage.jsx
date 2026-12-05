import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  CircleHelp,
  Command,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Shapes,
  Sparkles,
  Table2,
  Users,
  X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import Brand from '../components/Brand.jsx'
import WidgetCard from '../components/dashboard/WidgetCard.jsx'
import WorkspaceDialog from '../components/dashboard/WorkspaceDialog.jsx'
import ConflictResolution from '../components/dashboard/ConflictResolution.jsx'
import { StateCaptureService } from '../services/stateCapture.js'
import { connectWorkspaceRealtime } from '../services/workspaceRealtime.js'
import { useWorkspaceStore } from '../store/workspaceStore.js'
import './dashboard.css'

const RecoveryScreen = lazy(() => import('../components/dashboard/RecoveryScreen.jsx'))

const widgetLibrary = [
  { type: 'revenueChart', title: 'Revenue', description: 'Sample revenue over time', icon: BarChart3, size: 'wide', settings: { range: '7d', unit: 'USD', values: [38, 52, 45, 70, 61, 84, 76] }, filters: { period: '7d', region: 'all' } },
  { type: 'userAnalytics', title: 'Active users', description: 'Audience segments and trends', icon: Users, size: 'medium', settings: { total: '12,840', change: '+8.4%', segments: [64, 24, 12] }, filters: { period: '30d', segment: 'all' } },
  { type: 'transactionTable', title: 'Recent transactions', description: 'A filterable sample table', icon: Table2, size: 'wide', settings: { rows: [
    { id: 'TX-4821', customer: 'Northstar Studio', amount: '$2,480.00', status: 'Complete' },
    { id: 'TX-4819', customer: 'Morrow & Co.', amount: '$840.00', status: 'Processing' },
    { id: 'TX-4816', customer: 'Fieldwork Labs', amount: '$1,260.00', status: 'Complete' },
  ] }, filters: { status: 'all' } },
  { type: 'activityFeed', title: 'Team activity', description: 'Recent sample updates', icon: Activity, size: 'medium', settings: { items: [
    { id: 'a1', person: 'Maya Chen', action: 'updated the launch brief', time: '12 min ago', tone: 'blue' },
    { id: 'a2', person: 'Jon Bell', action: 'completed onboarding review', time: '38 min ago', tone: 'mint' },
    { id: 'a3', person: 'Ari Patel', action: 'added 3 research links', time: '1 hr ago', tone: 'amber' },
  ] }, filters: { period: 'today' } },
  { type: 'notes', title: 'Working notes', description: 'A plain-text workspace note', icon: FileText, size: 'medium', settings: { content: '' }, filters: {} },
  { type: 'taskChecklist', title: 'Next up', description: 'A small editable checklist', icon: Check, size: 'medium', settings: { items: [] }, filters: {} },
]

function reorderItems(items, fromIndex, toIndex) {
  if (toIndex < 0 || toIndex >= items.length) return items
  const next = [...items]
  const [item] = next.splice(fromIndex, 1)
  next.splice(toIndex, 0, item)
  return next.map((entry, position) => ({ ...entry, position }))
}

function Sidebar({ workspaces, selectedId, query, searchResults, loading, onSearch, onSelect, onCreate, onRename, onDelete, user, onLogout }) {
  const visibleWorkspaces = query ? searchResults : workspaces
  const [openMenuId, setOpenMenuId] = useState(null)

  return (
    <aside className="dashboard-sidebar">
      <div className="dashboard-sidebar-top"><Brand /><button className="workspace-switcher" type="button"><span className="workspace-avatar">P</span><span>Personal space<small>Workspace plan</small></span><ChevronDown size={14} /></button></div>
      <div className="sidebar-search-wrap"><Search size={15} /><input aria-label="Search workspaces" placeholder="Search workspaces" value={query} onChange={(event) => onSearch(event.target.value)} /><kbd>/</kbd></div>
      <div className="sidebar-section-heading"><span>YOUR WORKSPACES</span><button type="button" title="Create workspace" aria-label="Create workspace" onClick={onCreate}><Plus size={15} /></button></div>
      <div className="workspace-list" aria-label="Workspace list">
        {loading && <div className="sidebar-loading"><span className="loading-dot" /> Searching</div>}
        {!loading && visibleWorkspaces.map((workspace) => (
          <div className={`workspace-list-row ${workspace._id === selectedId ? 'workspace-row-active' : ''}`} key={workspace._id}>
            <button type="button" className="workspace-select" onClick={() => onSelect(workspace._id)}>
              <span className="workspace-row-icon"><LayoutDashboard size={14} /></span>
              <span className="workspace-row-name">{workspace.name}</span>
            </button>
            <div className="workspace-row-actions">
              <button className="workspace-more" type="button" aria-label={`Manage ${workspace.name}`} title={`Manage ${workspace.name}`} aria-expanded={openMenuId === workspace._id} onClick={() => setOpenMenuId((id) => id === workspace._id ? null : workspace._id)}><MoreHorizontal size={15} /></button>
              {openMenuId === workspace._id && <div className="workspace-more-menu" role="menu">
                <button type="button" role="menuitem" onClick={() => { setOpenMenuId(null); onRename(workspace) }}>Rename</button>
                <button type="button" role="menuitem" onClick={() => { setOpenMenuId(null); onDelete(workspace) }}>Delete</button>
              </div>}
            </div>
          </div>
        ))}
        {!loading && query && visibleWorkspaces.length === 0 && <p className="workspace-search-empty">No matching workspaces.</p>}
      </div>
      <button className="sidebar-create" type="button" onClick={onCreate}><Plus size={15} /> New workspace</button>
      <div className="sidebar-lower">
        <button type="button"><CircleHelp size={15} /> Help center <ArrowUpRight size={13} /></button>
        <div className="sidebar-profile">
          <span className="profile-avatar">{user?.name?.slice(0, 1).toUpperCase() ?? 'P'}</span>
          <span className="profile-copy">{user?.name ?? 'Persisto user'}<small>{user?.email}</small></span>
          <button type="button" aria-label="Sign out" title="Sign out" onClick={onLogout}><LogOut size={15} /></button>
        </div>
      </div>
    </aside>
  )
}

function DashboardPage() {
  const user = useWorkspaceStore((state) => state.user)
  const workspaces = useWorkspaceStore((state) => state.workspaces)
  const loading = useWorkspaceStore((state) => state.loading)
  const loadWorkspaces = useWorkspaceStore((state) => state.loadWorkspaces)
  const createWorkspace = useWorkspaceStore((state) => state.createWorkspace)
  const updateWorkspace = useWorkspaceStore((state) => state.updateWorkspace)
  const saveWorkspaceCapture = useWorkspaceStore((state) => state.saveWorkspaceCapture)
  const loadWorkspace = useWorkspaceStore((state) => state.loadWorkspace)
  const activateWorkspace = useWorkspaceStore((state) => state.activateWorkspace)
  const loadRecovery = useWorkspaceStore((state) => state.loadRecovery)
  const restoreRecoverySnapshot = useWorkspaceStore((state) => state.restoreRecoverySnapshot)
  const deleteWorkspace = useWorkspaceStore((state) => state.deleteWorkspace)
  const logoutRequest = useWorkspaceStore((state) => state.logout)
  const searchWorkspaces = useWorkspaceStore((state) => state.searchWorkspaces)
  const online = useWorkspaceStore((state) => state.online)
  const syncStatus = useWorkspaceStore((state) => state.syncStatus)
  const pendingOperations = useWorkspaceStore((state) => state.pendingOperations)
  const conflicts = useWorkspaceStore((state) => state.conflicts)
  const resolveConflict = useWorkspaceStore((state) => state.resolveConflict)
  const startOfflineSync = useWorkspaceStore((state) => state.startOfflineSync)
  const syncPending = useWorkspaceStore((state) => state.syncPending)
  const realtimeStatus = useWorkspaceStore((state) => state.realtimeStatus)
  const realtimeDevices = useWorkspaceStore((state) => state.realtimeDevices)
  const setRealtimeStatus = useWorkspaceStore((state) => state.setRealtimeStatus)
  const setRealtimeDevices = useWorkspaceStore((state) => state.setRealtimeDevices)
  const updateRealtimeDevice = useWorkspaceStore((state) => state.updateRealtimeDevice)
  const reconcileRealtimeWorkspace = useWorkspaceStore((state) => state.reconcileRealtimeWorkspace)
  const navigate = useNavigate()
  const [selectedId, setSelectedId] = useState(null)
  const [draftWorkspace, setDraftWorkspace] = useState(null)
  const [selectedWidgetIds, setSelectedWidgetIds] = useState([])
  const [recoveryData, setRecoveryData] = useState(null)
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [scrollPosition, setScrollPosition] = useState(0)
  const [searchResults, setSearchResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [dialog, setDialog] = useState(null)
  const [dialogError, setDialogError] = useState('')
  const [dialogBusy, setDialogBusy] = useState(false)
  const [pageError, setPageError] = useState('')
  const [saveState, setSaveState] = useState('saved')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [draggedId, setDraggedId] = useState(null)
  const selectedIdRef = useRef(selectedId)
  const restoredWorkspaceIds = useRef(new Set())
  const recoveryPromptShown = useRef(false)
  const scrollSampleTimer = useRef(null)
  const [captureService] = useState(() => new StateCaptureService({
      onSchedule: async (state) => {
        await saveWorkspaceCapture(state.workspace.id, state)
      },
      onCapture: async () => {},
      onDirtyChange: (dirty) => setSaveState((current) => dirty ? 'saving' : current === 'error' ? current : 'saved'),
      onError: (error) => {
        setSaveState('error')
        setPageError(error.message)
      },
    }))

  useEffect(() => { selectedIdRef.current = selectedId }, [selectedId])

  useEffect(() => {
    const onScroll = () => {
      if (scrollSampleTimer.current) return
      scrollSampleTimer.current = setTimeout(() => {
        scrollSampleTimer.current = null
        setScrollPosition(window.scrollY)
      }, 300)
    }
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      window.removeEventListener('scroll', onScroll)
      clearTimeout(scrollSampleTimer.current)
    }
  }, [])

  useEffect(() => {
    loadWorkspaces().then((items) => {
      if (items.length && !selectedIdRef.current) {
        const preferred = useWorkspaceStore.getState().preferredWorkspaceId
        setSelectedId(items.find((item) => item._id === preferred)?._id ?? items[0]._id)
      }
    }).catch((error) => setPageError(error.message))
  }, [loadWorkspaces])

  useEffect(() => {
    if (selectedId) void activateWorkspace(selectedId)
  }, [selectedId, activateWorkspace])

  useEffect(() => {
    if (!selectedId) return undefined
    let active = true
    loadRecovery(selectedId).then((data) => {
      if (!active || !data) return
      setRecoveryData(data)
      if (!recoveryPromptShown.current) {
        recoveryPromptShown.current = true
        setRecoveryOpen(true)
      }
    }).catch((error) => { if (active) setPageError(error.message) })
    return () => { active = false }
  }, [selectedId, loadRecovery])

  useEffect(() => startOfflineSync(), [startOfflineSync, user?.id])

  useEffect(() => {
    if (!selectedId || restoredWorkspaceIds.current.has(selectedId)) return
    let active = true
    loadWorkspace(selectedId).then((detail) => {
      if (!active) return
      restoredWorkspaceIds.current.add(selectedId)
      if (!detail.captureState) return
      const restored = captureService.restore(detail.captureState)
      setSelectedId(restored.ui.activeWorkspaceId)
      setSelectedWidgetIds(restored.ui.selectedWidgetIds)
      setQuery(restored.ui.searchQuery)
      setSidebarOpen(restored.ui.sidebarOpen)
      const y = restored.ui.scrollPositions.window
      if (Number.isFinite(y)) requestAnimationFrame(() => window.scrollTo(0, y))
    }).catch((error) => { if (active) setPageError(error.message) })
    return () => { active = false }
  }, [selectedId, loadWorkspace, captureService])

  useEffect(() => {
    let active = true
    const timer = setTimeout(() => {
      searchWorkspaces(query)
        .then((results) => { if (active) setSearchResults(results) })
        .catch((error) => { if (active) setPageError(error.message) })
        .finally(() => { if (active) setSearching(false) })
    }, 140)
    return () => { active = false; clearTimeout(timer) }
  }, [query, searchWorkspaces])

  const savedWorkspace = workspaces.find((workspace) => workspace._id === selectedId)
  const workspace = draftWorkspace?._id === selectedId ? draftWorkspace : savedWorkspace
  const workspaceId = workspace?._id
  const knownWorkspaceVersion = useRef(workspace?.syncVersion ?? 0)
  useEffect(() => { knownWorkspaceVersion.current = workspace?.syncVersion ?? 0 }, [workspace?.syncVersion])

  useEffect(() => {
    if (!workspaceId || !restoredWorkspaceIds.current.has(selectedId)) return undefined
    let active = true
    let disconnect = null
    setRealtimeDevices([])
    setRealtimeStatus('connecting')
    connectWorkspaceRealtime({
      workspaceId,
      knownVersion: knownWorkspaceVersion.current,
      onStatus: setRealtimeStatus,
      onDevices: setRealtimeDevices,
      onDeviceConnected: (device) => updateRealtimeDevice(device, true),
      onDeviceDisconnected: (device) => updateRealtimeDevice(device, false),
      onWorkspace: (remoteWorkspace) => {
        void reconcileRealtimeWorkspace(remoteWorkspace).then((result) => {
          if (!active || !result?.workspace || result.conflict) return
          setDraftWorkspace((draft) => draft?._id === remoteWorkspace._id ? result.workspace : draft)
        }).catch((error) => setPageError(error.message))
      },
    }).then((close) => {
      if (!active) close()
      else disconnect = close
    }).catch((error) => {
      if (active) {
        setRealtimeStatus('error')
        setPageError(error.message)
      }
    })
    return () => {
      active = false
      disconnect?.()
      setRealtimeStatus('disconnected')
    }
  }, [workspaceId, selectedId, reconcileRealtimeWorkspace, setRealtimeStatus, setRealtimeDevices, updateRealtimeDevice])

  const activeTab = workspace?.tabs?.find((tab) => tab.id === workspace.activeTabId) ?? workspace?.tabs?.[0]
  const widgets = useMemo(() => [...(activeTab?.widgets ?? [])].sort((a, b) => a.position - b.position), [activeTab])
  const visibleWidgetIds = useMemo(() => widgets.map((widget) => `${activeTab?.id}:${widget.id}`), [widgets, activeTab?.id])
  const capturedWidgetIds = useMemo(() => selectedWidgetIds.length && selectedWidgetIds.every((id) => visibleWidgetIds.includes(id))
    ? selectedWidgetIds
    : visibleWidgetIds, [selectedWidgetIds, visibleWidgetIds])
  const existingTypes = new Set(widgets.map((widget) => widget.type))
  const availableWidgets = widgetLibrary.filter((widget) => !existingTypes.has(widget.type))

  useEffect(() => {
    if (!workspace || !restoredWorkspaceIds.current.has(selectedId)) return
    captureService.schedule(workspace, {
      activeWorkspaceId: selectedId,
      selectedWidgetIds: capturedWidgetIds,
      searchQuery: query,
      scrollPositions: { window: scrollPosition },
      sidebarOpen,
    })
  }, [workspace, selectedId, activeTab?.id, widgets, capturedWidgetIds, query, scrollPosition, sidebarOpen, captureService])

  useEffect(() => () => { void captureService.flush().catch(() => {}) }, [captureService])

  if (!user) return <Navigate to="/login" replace />

  function applyRecoveredUi(ui) {
    if (!ui) return
    setSelectedWidgetIds(ui.selectedWidgetIds ?? [])
    setQuery(ui.searchQuery ?? '')
    setSidebarOpen(ui.sidebarOpen !== false)
    const y = ui.scrollPositions?.window
    if (Number.isFinite(y)) requestAnimationFrame(() => window.scrollTo(0, y))
  }

  async function continueFromLatest(snapshot) {
    applyRecoveredUi(snapshot?.ui)
    setRecoveryOpen(false)
  }

  async function openRecoveryTimeline() {
    if (!selectedId) return
    try {
      const data = await loadRecovery(selectedId)
      if (data) { setRecoveryData(data); setRecoveryOpen(true) }
    } catch (error) {
      setPageError(error.message)
    }
  }

  async function restorePreviousSnapshot(snapshot) {
    const restored = await restoreRecoverySnapshot(selectedId, snapshot)
    setDraftWorkspace(null)
    applyRecoveredUi(restored.ui)
    setRecoveryOpen(false)
    void loadRecovery(selectedId).then(setRecoveryData)
  }

  function commit(changes) {
    if (!workspace) return
    const next = { ...workspace, ...changes }
    setDraftWorkspace(next)
    setSaveState('saving')
    setPageError('')
    const workspaceId = next._id
    void updateWorkspace(workspaceId, {
      name: next.name,
      status: next.status,
      tabs: next.tabs,
      activeTabId: next.activeTabId,
    }).then(() => {
      if (!captureService.dirty) setSaveState('saved')
    }).catch((error) => {
      setSaveState('error')
      setPageError(error.message)
    })
  }

  function updateActiveWidgets(nextWidgets) {
    const tabs = workspace.tabs.map((tab) => tab.id === activeTab.id ? { ...tab, widgets: nextWidgets.map((widget, position) => ({ ...widget, position })) } : tab)
    commit({ tabs })
  }

  function updateWidget(widgetId, changes) {
    updateActiveWidgets(widgets.map((widget) => widget.id === widgetId ? { ...widget, ...changes } : widget))
  }

  function addWidget(template) {
    const widget = {
      id: crypto.randomUUID(),
      type: template.type,
      title: template.title,
      size: template.size,
      position: widgets.length,
      settings: structuredClone(template.settings),
      filters: structuredClone(template.filters),
    }
    updateActiveWidgets([...widgets, widget])
    setPickerOpen(false)
  }

  function switchTab(tabId) {
    commit({ activeTabId: tabId })
  }

  function addTab() {
    if (workspace.tabs.length >= 10) return
    const tab = { id: crypto.randomUUID(), name: `View ${workspace.tabs.length + 1}`, widgets: [] }
    commit({ tabs: [...workspace.tabs, tab], activeTabId: tab.id })
  }

  function reorderWidgets(draggedWidgetId, targetWidgetId) {
    const from = widgets.findIndex((widget) => widget.id === draggedWidgetId)
    const to = widgets.findIndex((widget) => widget.id === targetWidgetId)
    if (from === -1 || to === -1 || from === to) return
    const next = [...widgets]
    const [dragged] = next.splice(from, 1)
    next.splice(to, 0, dragged)
    updateActiveWidgets(next)
    setDraggedId(null)
  }

  function openDialog(mode, item = null) {
    setDialogError('')
    setDialog({ mode, workspace: item })
  }

  async function flushPending() {
    await captureService.flush()
    await syncPending()
  }

  async function submitDialog(value) {
    setDialogBusy(true)
    setDialogError('')
    try {
      if (dialog.mode === 'create') {
        const created = await createWorkspace(value)
        setSelectedId(created._id)
        setDraftWorkspace(null)
      } else if (dialog.mode === 'rename') {
        await flushPending()
        const renamed = await updateWorkspace(dialog.workspace._id, { name: value })
        if (selectedId === renamed._id) setDraftWorkspace(renamed)
      } else if (dialog.mode === 'delete') {
        await flushPending()
        await deleteWorkspace(dialog.workspace._id)
        if (selectedId === dialog.workspace._id) {
          setDraftWorkspace(null)
          setSelectedId(workspaces.find((item) => item._id !== dialog.workspace._id)?._id ?? null)
        }
      }
      setDialog(null)
    } catch (error) {
      setDialogError(error.message)
    } finally {
      setDialogBusy(false)
    }
  }

  async function logout() {
    await flushPending()
    await logoutRequest()
    navigate('/', { replace: true })
  }

  const saveLabel = saveState === 'saving' ? 'Saving changes' : saveState === 'error' ? 'Save failed' : 'All changes saved'

  return (
    <div className={`dashboard-shell ${sidebarOpen ? '' : 'dashboard-sidebar-closed'}`}>
      {sidebarOpen && <Sidebar
        workspaces={workspaces}
        selectedId={selectedId}
        query={query}
        searchResults={searchResults}
        loading={searching}
        onSearch={(value) => { setQuery(value); setSearching(true) }}
        onSelect={(id) => { setSelectedId(id); setDraftWorkspace(null); setPageError('') }}
        onCreate={() => openDialog('create')}
        onRename={(item) => openDialog('rename', item)}
        onDelete={(item) => openDialog('delete', item)}
        user={user}
        onLogout={logout}
      />}
      <main className="dashboard-main">
        <header className="dashboard-topbar">
          <div className="dashboard-breadcrumb"><span>Workspaces</span><span className="breadcrumb-slash">/</span><strong>{workspace?.name ?? 'Your workspace'}</strong></div>
          <div className="dashboard-top-actions">
            <span className={`save-indicator save-${saveState}`}><i /> {saveLabel}</span>
            <span className={`sync-indicator ${online ? 'sync-online' : 'sync-offline'}`} aria-live="polite">
              {online ? (syncStatus === 'syncing' ? 'Syncing' : syncStatus === 'conflict' ? 'Sync conflict' : syncStatus === 'auth-required' ? 'Sign in to sync' : pendingOperations || syncStatus === 'pending' ? `${pendingOperations || 1} queued` : 'Synced') : 'Offline · saved locally'}
            </span>
            <span className={`realtime-indicator realtime-${realtimeStatus}`} title={`Realtime ${realtimeStatus}`}><i />{realtimeStatus === 'connected' ? `Live · ${realtimeDevices.length} device${realtimeDevices.length === 1 ? '' : 's'}` : realtimeStatus === 'connecting' ? 'Connecting' : 'Reconnecting'}</span>
            <button type="button" className="topbar-icon" title="Workspace recovery timeline" aria-label="Open workspace recovery timeline" onClick={() => void openRecoveryTimeline()}><History size={16} /></button>
            <button type="button" className="topbar-icon" title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'} aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'} onClick={() => setSidebarOpen((open) => !open)}>{sidebarOpen ? <PanelLeftClose size={17} /> : <PanelLeftOpen size={17} />}</button>
            <button type="button" className="topbar-avatar" title={user?.email}>{user?.name?.slice(0, 1).toUpperCase() ?? 'P'}</button>
          </div>
        </header>
        <div className="dashboard-content">
          {recoveryOpen && recoveryData && <Suspense fallback={null}><RecoveryScreen
            recovery={recoveryData}
            workspaceName={recoveryData.workspace?.name ?? workspace?.name ?? 'Workspace'}
            onContinue={continueFromLatest}
            onRestore={restorePreviousSnapshot}
            onClose={() => setRecoveryOpen(false)}
          /></Suspense>}
          <ConflictResolution conflicts={conflicts} workspaces={workspaces} onResolve={resolveConflict} />
          {pageError && <div className="dashboard-alert" role="alert"><span>{pageError}</span><button type="button" aria-label="Dismiss message" onClick={() => setPageError('')}><X size={15} /></button></div>}
          {loading && !workspace ? (
            <div className="dashboard-loading"><span className="large-spinner" />Loading your workspace</div>
          ) : !workspace ? (
            <section className="dashboard-empty">
              <span className="empty-dashboard-icon"><LayoutDashboard size={24} /></span>
              <p className="workspace-eyebrow">YOUR WORKSPACE</p>
              <h1>A place for work in progress.</h1>
              <p>Create a workspace to bring your notes, tasks, and dashboard context together.</p>
              <button type="button" className="primary-action" onClick={() => openDialog('create')}><Plus size={16} /> Create workspace</button>
            </section>
          ) : (
            <>
              <section className="workspace-heading">
                <div>
                  <div className="workspace-eyebrow-row"><span className="workspace-eyebrow">WORKSPACE</span><span className="heading-separator" /><span className="sample-data-label"><Sparkles size={12} /> Sample data</span></div>
                  <h1>{workspace.name}</h1>
                  <p>Your working context, arranged for the way today is unfolding.</p>
                </div>
                <div className="workflow-control">
                  <span className={`workflow-dot workflow-${workspace.status}`} />
                  <label><span className="sr-only">Current workflow status</span>
                    <select value={workspace.status} onChange={(event) => commit({ status: event.target.value })}>
                      <option value="active">In progress</option>
                      <option value="paused">Paused</option>
                      <option value="syncing">Reviewing changes</option>
                    </select>
                  </label>
                  <ChevronDown size={13} />
                </div>
              </section>

              <div className="workspace-tabs-bar">
                <div className="workspace-tabs" role="tablist" aria-label="Workspace views">
                  {workspace.tabs.map((tab) => (
                    <button className={tab.id === activeTab?.id ? 'workspace-tab workspace-tab-active' : 'workspace-tab'} type="button" role="tab" aria-selected={tab.id === activeTab?.id} key={tab.id} onClick={() => switchTab(tab.id)}>{tab.name}<span>{tab.widgets.length}</span></button>
                  ))}
                  <button className="add-tab-button" type="button" aria-label="Add workspace tab" title="Add workspace tab" disabled={workspace.tabs.length >= 10} onClick={addTab}><Plus size={15} /></button>
                </div>
                <div className="view-toolbar">
                  <span className="widget-count"><Shapes size={14} /> {widgets.length} widgets</span>
                  <div className="add-widget-wrap">
                    <button className="primary-action add-widget-button" type="button" aria-expanded={pickerOpen} onClick={() => setPickerOpen((open) => !open)}><Plus size={16} /> Add widget</button>
                    {pickerOpen && (
                      <div className="widget-picker" role="dialog" aria-label="Add a dashboard widget">
                        <div className="widget-picker-head"><strong>Widget library</strong><button type="button" aria-label="Close widget library" onClick={() => setPickerOpen(false)}><X size={15} /></button></div>
                        {availableWidgets.map((item) => {
                          const Icon = item.icon
                          return <button className="widget-picker-option" type="button" key={item.type} onClick={() => addWidget(item)}><span><Icon size={16} /></span><span><strong>{item.title}</strong><small>{item.description}</small></span><Plus size={15} /></button>
                        })}
                        {availableWidgets.length === 0 && <p className="widget-library-empty">All available widgets are on this tab.</p>}
                      </div>
                    )}
                  </div>
                  <button className="toolbar-more" type="button" title="Workspace options" aria-label="Workspace options" onClick={() => openDialog('rename', workspace)}><MoreHorizontal size={17} /></button>
                </div>
              </div>

              {widgets.length ? (
                <div className="widget-grid" aria-label={`${activeTab.name} dashboard widgets`}>
                  {widgets.map((widget, index) => (
                    <div className={`widget-grid-cell ${draggedId === widget.id ? 'widget-dragging' : ''}`} key={widget.id}>
                      <WidgetCard
                        widget={widget}
                        index={index}
                        count={widgets.length}
                        onWidgetChange={updateWidget}
                        onRemove={(id) => updateActiveWidgets(widgets.filter((item) => item.id !== id))}
                        onResize={(id) => updateWidget(id, { size: widgets.find((item) => item.id === id).size === 'wide' ? 'medium' : 'wide' })}
                        onMove={(from, to) => updateActiveWidgets(reorderItems(widgets, from, to))}
                        onDragStart={setDraggedId}
                        onDrop={reorderWidgets}
                      />
                    </div>
                  ))}
                  <button className="add-widget-empty" type="button" onClick={() => setPickerOpen(true)}><Plus size={17} /><span>Add another widget</span></button>
                </div>
              ) : (
                <div className="empty-tab-state">
                  <span><LayoutDashboard size={21} /></span>
                  <h2>This view is ready for work.</h2>
                  <p>Add a widget to shape this workspace around what you need.</p>
                  <button className="secondary-action" type="button" onClick={() => setPickerOpen(true)}><Plus size={15} /> Add a widget</button>
                </div>
              )}
              <footer className="dashboard-footnote"><span><Command size={13} /> Workspace state is saved as you edit.</span><span>Sample data is for demonstration.</span></footer>
            </>
          )}
        </div>
      </main>
      {dialog && <WorkspaceDialog mode={dialog.mode} workspace={dialog.workspace} busy={dialogBusy} error={dialogError} onClose={() => setDialog(null)} onSubmit={submitDialog} />}
    </div>
  )
}

export default DashboardPage
