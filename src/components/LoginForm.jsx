
import { useState, useContext } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { LogIn, Eye, EyeOff } from 'lucide-react';
import { authErrorMessage } from '../utils/authErrors';

function LoginForm() {
  const { login } = useContext(AuthContext);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from && location.state.from !== '/login' ? location.state.from : '/';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const loggedIn = await login(email, password);
      toast.success(`¡Hola${loggedIn?.displayName ? `, ${loggedIn.displayName.split(' ')[0]}` : ''}!`);
      navigate(loggedIn?.role === 'admin' && from === '/' ? '/admin' : from, { replace: true });
    } catch (err) {
      const errorMessage = authErrorMessage(err, 'Error al iniciar sesión');
      if (err?.name === 'email_not_confirmed') {
        toast.info(errorMessage);
        navigate('/signup', { state: { email, step: 'code' } });
        return;
      }
      setError(errorMessage);
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-12">
      <div className="card p-6 sm:p-8 w-full max-w-md">
        <div className="flex items-center justify-center mb-6">
          <LogIn className="w-8 h-8 text-primary-ink mr-2" />
          <h1 className="title-page">Iniciar sesión</h1>
        </div>
        <p className="text-center text-muted mb-8">
          {location.state?.reason || 'Accede a tu cuenta para disfrutar de nuestro menú'}
        </p>
        {import.meta.env.MODE === 'mock' && (
          <p className="mb-6 rounded-md bg-secondary p-3 text-sm text-muted">
            Modo simulado: <strong>demo@cateringapp.test</strong> o <strong>admin-demo@cateringapp.test</strong>, contraseña <strong>Demo1234</strong>.
          </p>
        )}
        {error && (
          <p className="notice-danger text-center text-sm mb-6" role="alert">{error}</p>
        )}
        <form onSubmit={handleSubmit} className="space-y-6">
          <div>
            <label htmlFor="email" className="label">
              Correo electrónico
            </label>
            <input
              type="email"
              id="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="input"
              placeholder="tucorreo@ejemplo.com"
              required
            />
          </div>
          <div>
            <label htmlFor="password" className="label">
              Contraseña
            </label>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                id="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="input pr-12"
                placeholder="••••••••"
                autoComplete="current-password"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-3 top-1/2 -translate-y-1/2 mt-0.5 p-1 text-muted hover:text-foreground"
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>
          <button
            type="submit"
            className="btn-primary w-full text-base"
            disabled={loading}
          >
            {loading ? (
              <span className="flex items-center justify-center">
                <svg className="animate-spin h-5 w-5 mr-2 text-foreground" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8h8a8 8 0 01-8 8 8 8 0 01-8-8z"></path>
                </svg>
                Cargando…
              </span>
            ) : (
              'Iniciar sesión'
            )}
          </button>
        </form>
        <p className="text-center text-muted mt-6">
          ¿No tienes cuenta?{' '}
          <Link to="/signup" state={location.state} className="link">
            Regístrate
          </Link>
        </p>
      </div>
    </div>
  );
}

export default LoginForm;