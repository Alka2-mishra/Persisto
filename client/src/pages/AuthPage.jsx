import { ArrowLeft, ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import Brand from '../components/Brand.jsx'
import AuthField from '../components/AuthField.jsx'
import { useWorkspaceStore } from '../store/workspaceStore.js'

function AuthPage() {
  const location = useLocation()
  const [mode, setMode] = useState(location.pathname === '/register' ? 'register' : 'login')
  const [displayName, setDisplayName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const user = useWorkspaceStore((state) => state.user)
  const authenticate = useWorkspaceStore((state) => state.authenticate)
  const navigate = useNavigate()

  if (user) return <Navigate to="/app" replace />

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await authenticate(mode, { email, password, ...(mode === 'register' ? { name: displayName } : {}) })
      navigate('/app', { replace: true })
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-backdrop" aria-hidden="true"><span /><span /><span /></div>
      <header className="auth-header">
        <Brand />
        <Link className="auth-back-link" to="/"><ArrowLeft size={15} /> Back to Persisto</Link>
      </header>
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-panel-top">
          <span className="auth-lock"><LockKeyhole size={18} /></span>
          <span className="auth-overline">PERSISTO WORKSPACE</span>
        </div>
        <h1 id="auth-title">{mode === 'login' ? 'Welcome back.' : 'Make a little room.'}</h1>
        <p className="auth-intro">{mode === 'login' ? 'Sign in to pick up where you left off.' : 'Create an account to explore your sample workspace.'}</p>
        <div className="auth-mode-switch" role="group" aria-label="Account action">
          <button type="button" className={mode === 'login' ? 'auth-mode-active' : ''} aria-pressed={mode === 'login'} onClick={() => { setMode('login'); setError('') }}>Sign in</button>
          <button type="button" className={mode === 'register' ? 'auth-mode-active' : ''} aria-pressed={mode === 'register'} onClick={() => { setMode('register'); setError('') }}>Create account</button>
        </div>
        <form className="auth-form" onSubmit={submit}>
          {mode === 'register' && (
            <AuthField label="Your name">
              <input autoComplete="name" maxLength={60} required value={displayName} onChange={(event) => setDisplayName(event.target.value)} placeholder="Alex Morgan" />
            </AuthField>
          )}
          <AuthField label="Email address">
            <input autoComplete="email" type="email" maxLength={254} required value={email} onChange={(event) => setEmail(event.target.value)} placeholder="you@example.com" />
          </AuthField>
          <AuthField label="Password">
            <span className="password-field">
              <input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} type={showPassword ? 'text' : 'password'} minLength={8} maxLength={72} required value={password} onChange={(event) => setPassword(event.target.value)} placeholder="At least 8 characters" />
              <button type="button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? <EyeOff size={17} /> : <Eye size={17} />}</button>
            </span>
            {mode === 'register' && <small className="auth-field-hint">Use at least 8 characters (maximum 72 bytes).</small>}
          </AuthField>
          {error && <p className="auth-error" role="alert">{error}</p>}
          <button className="auth-submit" type="submit" disabled={busy}>
            {busy ? 'Please wait...' : mode === 'login' ? 'Sign in to workspace' : 'Create account'}
            {!busy && <ArrowRight size={17} />}
          </button>
        </form>
        <p className="auth-safety">Your workspace data is private to your account.</p>
      </section>
      <footer className="auth-footer"><span>Persisto</span><span>Your Work. Your State. Always in Sync.</span></footer>
    </main>
  )
}

export default AuthPage
