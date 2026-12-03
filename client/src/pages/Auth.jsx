import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../App';

function AuthForm({ mode }) {
  const isLogin = mode === 'login';
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const { login } = useAuth();
  const navigate = useNavigate();
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const { token, user } = await api(`/auth/${isLogin ? 'login' : 'register'}`, { method: 'POST', body: form });
      login(token, user);
      navigate(user.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) { setError(err.message); }
  };

  return (
    <div className="card auth">
      <h2>{isLogin ? 'Welcome back' : 'Create your account'}</h2>
      <form onSubmit={submit} className="form">
        {!isLogin && <label>Full name<input value={form.name} onChange={set('name')} required /></label>}
        <label>Email<input type="email" value={form.email} onChange={set('email')} required /></label>
        {!isLogin && <label>Phone<input value={form.phone} onChange={set('phone')} /></label>}
        <label>Password<input type="password" value={form.password} onChange={set('password')} required /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn btn-block">{isLogin ? 'Login' : 'Sign up'}</button>
      </form>
      <p className="small">
        {isLogin ? <>New here? <Link to="/register">Create an account</Link></> : <>Already registered? <Link to="/login">Login</Link></>}
      </p>
      {isLogin && (
        <div className="hint small">
          <b>Demo accounts</b><br />
          Customer: demo@insure.com / demo123<br />
          Admin: admin@insure.com / admin123
        </div>
      )}
    </div>
  );
}

export const Login = () => <AuthForm mode="login" />;
export const Register = () => <AuthForm mode="register" />;
