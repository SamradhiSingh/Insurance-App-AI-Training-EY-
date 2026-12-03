import { createContext, useContext, useState } from 'react';
import { Routes, Route, Link, NavLink, Navigate, useNavigate } from 'react-router-dom';
import Home from './pages/Home';
import PlanDetail from './pages/PlanDetail';
import { Login, Register } from './pages/Auth';
import Dashboard from './pages/Dashboard';
import PolicyDetail from './pages/PolicyDetail';
import ClaimDetail from './pages/ClaimDetail';
import Admin from './pages/Admin';
import Assistant from './pages/Assistant';

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

function Protected({ children, role }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const [user, setUser] = useState(() => JSON.parse(localStorage.getItem('user') || 'null'));
  const navigate = useNavigate();

  const login = (token, u) => {
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(u));
    setUser(u);
  };
  const logout = () => {
    localStorage.clear();
    setUser(null);
    navigate('/');
  };

  return (
    <AuthContext.Provider value={{ user, login, logout }}>
      <header className="nav no-print">
        <Link to="/" className="brand">🛡️ SecureLife</Link>
        <nav>
          <NavLink to="/" end>Plans</NavLink>
          <NavLink to="/assistant">Policy Assistant</NavLink>
          {user?.role === 'customer' && <NavLink to="/dashboard">My Dashboard</NavLink>}
          {user?.role === 'admin' && <NavLink to="/admin">Admin Panel</NavLink>}
          {user ? (
            <>
              <span className="muted">Hi, {user.name.split(' ')[0]}</span>
              <button className="btn btn-outline btn-sm" onClick={logout}>Logout</button>
            </>
          ) : (
            <>
              <NavLink to="/login">Login</NavLink>
              <Link to="/register" className="btn btn-sm">Sign up</Link>
            </>
          )}
        </nav>
      </header>

      <main className="container">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/plans/:id" element={<PlanDetail />} />
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/dashboard" element={<Protected role="customer"><Dashboard /></Protected>} />
          <Route path="/policies/:id" element={<Protected><PolicyDetail /></Protected>} />
          <Route path="/claims/:id" element={<Protected><ClaimDetail /></Protected>} />
          <Route path="/assistant" element={<Assistant />} />
          <Route path="/admin" element={<Protected role="admin"><Admin /></Protected>} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </AuthContext.Provider>
  );
}

export function Badge({ status }) {
  return <span className={`badge badge-${status?.toLowerCase()}`}>{status?.replace('_', ' ')}</span>;
}
