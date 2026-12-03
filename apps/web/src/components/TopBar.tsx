import { NavLink, useNavigate } from 'react-router-dom'
import { Cpu, FolderKanban, House, LogOut, MessageSquare, Moon, Sun } from 'lucide-react'
import { useWorkspaceStore } from '../store/workspace'
import { useAuth } from '../hooks'

export default function TopBar() {
  const { user, logout } = useAuth()
  const { theme, setTheme } = useWorkspaceStore()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <header className="topbar">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <div className="topbar-brand">
        <img className="topbar-logo" src="/logo-icon.svg" alt="" aria-hidden="true" />
        <span className="topbar-title">CODX AI</span>
        <span className="topbar-tagline">Code Beyond Limits</span>
      </div>

      <nav className="topbar-nav" aria-label="Primary navigation">
        <NavLink to="/" end aria-label="Home" title="Home" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
          <House size={15} aria-hidden="true" /><span>Home</span>
        </NavLink>
        <NavLink to="/workspace" aria-label="Workspace" title="Workspace" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
          <MessageSquare size={15} aria-hidden="true" /><span>Workspace</span>
        </NavLink>
        <NavLink to="/projects" aria-label="Projects" title="Projects" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
          <FolderKanban size={15} aria-hidden="true" /><span>Projects</span>
        </NavLink>
        <NavLink to="/models" aria-label="Models & Providers" title="Models & Providers" className={({ isActive }) => isActive ? 'nav-link active' : 'nav-link'}>
          <Cpu size={15} aria-hidden="true" /><span>Models &amp; Providers</span>
        </NavLink>
      </nav>

      <div className="topbar-actions">
        <button
          className="btn btn-ghost btn-icon"
          onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          aria-label="Toggle theme"
          title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
        >
          {theme === 'dark' ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
        </button>

        {user && (
          <div className="user-menu">
            <span className="user-email">{user.name || user.email}</span>
            <button className="btn btn-ghost btn-sm" onClick={handleLogout}><LogOut size={14} aria-hidden="true" /> Logout</button>
          </div>
        )}
      </div>
    </header>
  )
}
