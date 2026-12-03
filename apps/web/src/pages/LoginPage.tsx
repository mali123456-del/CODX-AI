import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../hooks'

type FormMode = 'login' | 'register'

export default function LoginPage() {
  const navigate = useNavigate()
  const { login, register, isLoggingIn, isRegistering, loginError, registerError } = useAuth()
  const [formMode, setFormMode] = useState<FormMode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [localError, setLocalError] = useState<string | null>(null)

  const error = localError
    ?? (formMode === 'login' ? (loginError as Error | null)?.message : (registerError as Error | null)?.message)
    ?? null

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setLocalError(null)

    if (!email.trim() || !password.trim()) {
      setLocalError('Email and password are required.')
      return
    }

    try {
      if (formMode === 'login') {
        await login({ email: email.trim(), password })
      } else {
        if (!displayName.trim()) { setLocalError('Display name is required.'); return }
        await register({ email: email.trim(), password, displayName: displayName.trim() })
      }
      navigate('/', { replace: true })
    } catch (err) {
      setLocalError((err as Error).message ?? 'Authentication failed')
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-header">
          <img className="auth-logo" src="/logo-icon.svg" alt="" aria-hidden="true" />
          <h1 className="auth-title">CODX AI</h1>
          <p className="auth-subtitle">Code Beyond Limits</p>
        </div>

        <div className="auth-tabs">
          <button
            className={`auth-tab ${formMode === 'login' ? 'active' : ''}`}
            onClick={() => { setFormMode('login'); setLocalError(null) }}
          >
            Sign In
          </button>
          <button
            className={`auth-tab ${formMode === 'register' ? 'active' : ''}`}
            onClick={() => { setFormMode('register'); setLocalError(null) }}
          >
            Create Account
          </button>
        </div>

        <form className="auth-form" onSubmit={(e) => void handleSubmit(e)}>
          {formMode === 'register' && (
            <div className="form-group">
              <label className="form-label" htmlFor="displayName">Display Name</label>
              <input
                id="displayName"
                className="form-input"
                type="text"
                placeholder="Your name"
                value={displayName}
                onChange={e => setDisplayName(e.target.value)}
                autoComplete="name"
                required
              />
            </div>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="email">Email</label>
            <input
              id="email"
              className="form-input"
              type="email"
              placeholder="you@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="password">Password</label>
            <input
              id="password"
              className="form-input"
              type="password"
              placeholder={formMode === 'register' ? 'At least 12 characters' : 'Password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              autoComplete={formMode === 'login' ? 'current-password' : 'new-password'}
              required
            />
          </div>

          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}

          <button
            className="btn btn-primary btn-full"
            type="submit"
            disabled={isLoggingIn || isRegistering}
          >
            {isLoggingIn || isRegistering
              ? 'Working…'
              : formMode === 'login' ? 'Sign In' : 'Create Account'
            }
          </button>
        </form>

        <div className="auth-footer">
          <p>
            {formMode === 'login'
              ? "Don't have an account? "
              : 'Already have an account? '}
            <button
              className="link-btn"
              onClick={() => { setFormMode(formMode === 'login' ? 'register' : 'login'); setLocalError(null) }}
            >
              {formMode === 'login' ? 'Create one' : 'Sign in'}
            </button>
          </p>
        </div>
      </div>
    </div>
  )
}
