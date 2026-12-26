import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/useAuth';
import api from '../services/api';
import { readToken, validateForm } from '../services/authValidation';

const titles = {
  login: 'Welcome back, Developer.',
  register: 'Join the Abyss.',
  'forgot-password': 'Forgot your password?',
  'reset-password': 'Choose a new password',
};

function PasswordField({ label, name, login }) {
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={name}>{label}</label>
      <div className="relative">
        <input required id={name} name={name} className="auth-input pr-18"
          autoComplete={login ? 'current-password' : 'new-password'} type={visible ? 'text' : 'password'} />
        <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
          className="absolute inset-y-0 right-0 px-3 text-sm text-gray-300 hover:text-white"
          onClick={() => setVisible(!visible)}>{visible ? 'Hide' : 'Show'}</button>
      </div>
    </div>
  );
}

export default function Auth({ mode: initial = 'login' }) {
  const [mode, setMode] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const { login, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const reset = mode === 'reset-password';
  const forgot = mode === 'forgot-password';
  const register = mode === 'register';
  const [token, setToken] = useState(() => reset ? readToken(location.hash) : '');

  useEffect(() => {
    if (reset && location.hash) navigate('/reset-password', { replace: true });
  }, [reset, location.hash, navigate]);

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const problem = validateForm(mode, values);
    if (problem) return setError(problem);
    setError('');
    setBusy(true);
    try {
      const data = await api.post('/auth/' + mode, reset ? { ...values, token } : values,
        { signal: AbortSignal.timeout(20000) });
      if (!data.success) {
        if (data.code === 'INVALID_LINK') setToken('');
        setError(data.message || 'Please try again.');
      } else if (forgot || reset) {
        if (reset) {
          setToken('');
          logout();
        }
        setSuccess(data.message);
      } else if (data.token) login(data.token);
    } catch {
      setError('Could not reach Abyss. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh flex items-center justify-center p-3 sm:p-6">
      <section className="w-full max-w-md rounded-2xl border border-gray-800 bg-gray-900 p-5 sm:p-9 shadow-2xl">
        <h1 className="text-center text-4xl font-black text-red-500 tracking-tighter">ABYSS.</h1>
        <h2 className="text-center text-gray-300 mt-2 mb-6">{success ? (reset ? 'Password updated' : 'Check your inbox') : titles[mode]}</h2>
        {success ? <p role="status">{success}</p> : reset && !token ?
          <div role="alert">
            <p>{error || 'This link is missing or invalid. Open the original email or request another link.'}</p>
            <Link className="auth-link" to="/forgot-password">Request a new link</Link>
          </div> :
          <form key={mode} onSubmit={submit} className="grid gap-4">
            {forgot && <p className="text-gray-300 text-sm">Enter the email you used to register. We’ll send a link to reset your password.</p>}
            {register && <label>Full name<input className="auth-input" name="name" autoComplete="name" required maxLength={200} /></label>}
            {!reset && <label>Email address<input className="auth-input" name="email" type="email" autoComplete="email" required maxLength={254} /></label>}
            {!forgot && <PasswordField name="password" label={reset ? 'New password' : 'Password'} login={mode === 'login'} />}
            {(reset || register) && <p className="text-sm text-gray-300">Use at least 8 characters, including a special character like ! or @. Maximum 72 UTF-8 bytes.</p>}
            {reset && <PasswordField name="confirmPassword" label="Confirm password" />}
            {mode === 'login' && <Link className="auth-link justify-self-end -my-3" to="/forgot-password">Forgot Password?</Link>}
            {error && <p role="alert" className="text-red-300">{error}</p>}
            <button disabled={busy} className="rounded-xl bg-red-600 hover:bg-red-700 text-white font-bold py-3 shadow-lg shadow-red-500/20 disabled:opacity-60">
              {busy ? 'Please wait…' : reset ? 'Reset password' : forgot ? 'Send reset link' : register ? 'Register' : 'Login'}
            </button>
          </form>}
        <div className="text-center mt-3">
          {forgot || reset ? <Link className="auth-link" to="/">Back to login</Link> :
            <button disabled={busy} className="auth-link" onClick={() => {
              setMode(register ? 'login' : 'register');
              setError('');
            }}>{register ? 'Have an account? Login' : 'Need an account? Register'}</button>}
        </div>
      </section>
    </main>
  );
}
