import { useEffect } from 'react'
import { Link, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import Brand from './components/Brand.jsx'
import LandingPage from './App.jsx'
import AuthPage from './pages/AuthPage.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import { useWorkspaceStore } from './store/workspaceStore.js'

function ProfilePage() {
  const user = useWorkspaceStore((state) => state.user)
  const logout = useWorkspaceStore((state) => state.logout)
  const navigate = useNavigate()
  return <main className="profile-page">
    <header className="profile-header"><Brand /><Link to="/app">Open workspace</Link></header>
    <section className="profile-card" aria-labelledby="profile-title">
      <span className="eyebrow eyebrow-dark">YOUR ACCOUNT</span>
      <h1 id="profile-title">Profile</h1>
      <dl><div><dt>Name</dt><dd>{user?.name}</dd></div><div><dt>Email</dt><dd>{user?.email}</dd></div><div><dt>Member since</dt><dd>{user?.createdAt ? new Date(user.createdAt).toLocaleDateString() : '—'}</dd></div></dl>
      <button className="auth-submit" type="button" onClick={async () => { await logout(); navigate('/', { replace: true }) }}>Sign out</button>
    </section>
  </main>
}

function Protected({ children }) {
  const user = useWorkspaceStore((state) => state.user)
  const ready = useWorkspaceStore((state) => state.sessionReady)
  if (!ready) return <main className="profile-page" aria-live="polite">Loading your account…</main>
  return user ? children : <Navigate to="/login" replace />
}

function Router() {
  const restoreSession = useWorkspaceStore((state) => state.restoreSession)
  const setSessionReady = useWorkspaceStore((state) => state.setSessionReady)
  useEffect(() => { restoreSession().finally(() => setSessionReady(true)) }, [restoreSession, setSessionReady])
  return <Routes>
    <Route path="/" element={<LandingPage />} />
    <Route path="/login" element={<AuthPage />} />
    <Route path="/register" element={<AuthPage />} />
    <Route path="/profile" element={<Protected><ProfilePage /></Protected>} />
    <Route path="/app" element={<Protected><DashboardPage /></Protected>} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
}

export default Router
