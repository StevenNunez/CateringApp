import { useState, useContext } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { AuthContext } from '../contexts/AuthContext';
import { toast } from 'react-toastify';
import { UserPlus, MailCheck } from 'lucide-react';
import { authErrorMessage } from '../utils/authErrors';

const inputClass =
  'mt-1 w-full p-3 border border-secondary dark:border-dark-secondary rounded-md bg-background dark:bg-dark-background text-foreground dark:text-dark-foreground focus:ring-primary dark:focus:ring-dark-primary focus:outline-none transition';
const labelClass = 'block text-sm font-medium text-muted dark:text-dark-muted';

function SubmitButton({ loading, loadingText, children }) {
  return (
    <button
      type="submit"
      className={`w-full p-3 rounded-md font-medium text-foreground dark:text-dark-foreground transition transform hover:scale-105 ${
        loading ? 'bg-gray-400 cursor-not-allowed' : 'bg-primary hover:bg-primary/90 dark:bg-dark-primary dark:hover:bg-dark-primary/90'
      }`}
      disabled={loading}
    >
      {loading ? (
        <span className="flex items-center justify-center">
          <svg className="animate-spin h-5 w-5 mr-2 text-foreground dark:text-dark-foreground" viewBox="0 0 24 24">
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8h8a8 8 0 01-8 8 8 8 0 01-8-8z"></path>
          </svg>
          {loadingText}
        </span>
      ) : (
        children
      )}
    </button>
  );
}

/**
 * Registro en dos pasos (Supabase Auth):
 *  1. nombre, correo y contraseña → Supabase envía un correo con enlace (y código si la plantilla lo incluye).
 *  2. código → la cuenta queda activa y con sesión iniciada.
 */
function RegisterForm() {
  const { register, confirmRegistration, resendCode, login } = useContext(AuthContext);
  const location = useLocation();
  const [step, setStep] = useState(location.state?.step === 'code' ? 'code' : 'form');
  const [name, setName] = useState('');
  const [email, setEmail] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const navigate = useNavigate();

  const fail = (err, fallback) => {
    const message = authErrorMessage(err, fallback);
    setError(message);
    toast.error(message);
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Ingresa tu nombre');
      return;
    }
    setLoading(true);
    try {
      const { needsCode } = await register(email, password, name);
      if (needsCode) {
        setStep('code');
        toast.info('Te enviamos un código a tu correo');
      } else {
        // Sin confirmación por correo, Supabase ya deja la cuenta activa.
        await login(email, password);
        toast.success('¡Cuenta creada! Bienvenido(a).');
        navigate('/');
      }
    } catch (err) {
      fail(err, 'Error al registrarse');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirm = async (e) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await confirmRegistration(email, code, password);
      if (user) {
        toast.success('¡Cuenta verificada! Bienvenido(a).');
        navigate('/');
      } else {
        toast.success('¡Cuenta verificada! Ahora inicia sesión.');
        navigate('/login');
      }
    } catch (err) {
      fail(err, 'No se pudo verificar el código');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    setResending(true);
    try {
      await resendCode(email);
      toast.info('Te enviamos un código nuevo');
    } catch (err) {
      fail(err, 'No se pudo reenviar el código');
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center font-sans bg-background text-foreground dark:bg-dark-background dark:text-dark-foreground py-16">
      <div className="bg-background dark:bg-dark-background rounded-lg shadow-lg p-8 w-full max-w-md">
        <div className="flex items-center justify-center mb-6">
          {step === 'form' ? (
            <UserPlus className="w-8 h-8 text-primary dark:text-dark-primary mr-2" />
          ) : (
            <MailCheck className="w-8 h-8 text-primary dark:text-dark-primary mr-2" />
          )}
          <h2 className="text-3xl font-headline font-bold">{step === 'form' ? 'Crear Cuenta' : 'Verifica tu correo'}</h2>
        </div>
        <p className="text-center text-muted dark:text-dark-muted mb-8">
          {step === 'form'
            ? 'Únete para disfrutar de nuestro servicio de catering'
            : `Te enviamos un correo a ${email || 'tu correo'}: haz clic en el enlace, o ingresa aquí el código si el correo trae uno.`}
        </p>
        {error && <p className="text-red-500 dark:text-red-400 text-center mb-6">{error}</p>}

        {step === 'form' ? (
          <form onSubmit={handleRegister} className="space-y-6">
            <div>
              <label htmlFor="name" className={labelClass}>Nombre</label>
              <input type="text" id="name" value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="Tu nombre" autoComplete="name" required />
            </div>
            <div>
              <label htmlFor="email" className={labelClass}>Correo Electrónico</label>
              <input type="email" id="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="tucorreo@ejemplo.com" autoComplete="email" required />
            </div>
            <div>
              <label htmlFor="password" className={labelClass}>Contraseña</label>
              <input type="password" id="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} placeholder="••••••••" autoComplete="new-password" minLength={8} required />
              <p className="mt-1 text-xs text-muted dark:text-dark-muted">Mínimo 8 caracteres, con mayúscula, minúscula y número.</p>
            </div>
            <SubmitButton loading={loading} loadingText="Creando cuenta...">Registrarse</SubmitButton>
          </form>
        ) : (
          <form onSubmit={handleConfirm} className="space-y-6">
            {!location.state?.email && !email && (
              <div>
                <label htmlFor="email" className={labelClass}>Correo Electrónico</label>
                <input type="email" id="email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} required />
              </div>
            )}
            <div>
              <label htmlFor="code" className={labelClass}>Código de verificación</label>
              <input
                type="text"
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 10))}
                className={`${inputClass} tracking-widest text-center text-xl`}
                placeholder="123456"
                required
              />
            </div>
            <SubmitButton loading={loading} loadingText="Verificando...">Verificar cuenta</SubmitButton>
            <button
              type="button"
              onClick={handleResend}
              disabled={resending || !email}
              className="w-full text-sm text-primary dark:text-dark-primary hover:underline disabled:opacity-50"
            >
              {resending ? 'Enviando...' : '¿No te llegó? Reenviar código'}
            </button>
          </form>
        )}

        <p className="text-center text-muted dark:text-dark-muted mt-6">
          ¿Ya tienes cuenta?{' '}
          <Link to="/login" className="text-primary dark:text-dark-primary hover:underline">
            Inicia sesión
          </Link>
        </p>
      </div>
    </div>
  );
}

export default RegisterForm;
