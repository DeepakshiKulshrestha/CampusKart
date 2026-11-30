import { useState } from 'react';
import { useNavigate, Link, useLocation } from 'react-router-dom';
import { ArrowRight, Info } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import AuthShell, { footerLinkClass } from '../components/AuthShell';
import Input from '../components/Input';
import Button from '../components/Button';
import ErrorMessage from '../components/ErrorMessage';

export default function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { login } = useAuth();

  // Where the visitor was heading (and which action) before being sent here, plus the reason shown to them
  const from = location.state?.from;
  const intent = location.state?.intent;
  const notice = location.state?.message;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim()) return setError('Please enter your Thapar email address.');
    if (!email.includes('@')) return setError('Please enter a valid email address.');
    if (!password) return setError('Please enter your password.');

    setIsLoading(true);
    try {
      const res = await login(email.trim(), password);
      const isAdmin = (res.user?.role || '').toUpperCase() === 'ADMIN';
      // Back to the page (and the action) the visitor originally tried, otherwise their dashboard
      const target = isAdmin ? '/admin' : from ? `${from.pathname || '/dashboard'}${from.search || ''}` : '/dashboard';
      navigate(target, { replace: true, state: intent && !isAdmin ? { intent } : undefined });
    } catch (err) {
      setError(err.message || 'Login failed. Please verify your credentials.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      headline={<>WELCOME BACK.<br /><span className="text-[#B7FF00]">YOUR CAMPUS DEALS AWAIT.</span></>}
      blurb="Log in with your Thapar email to buy, sell, and message verified classmates safely."
      title="Sign In"
      subtitle="Use your @thapar.edu email and password"
      footer={
        <>
          New to Campus Cart?{' '}
          <Link to="/register" className={`${footerLinkClass} ml-1`}>Create an account &rarr;</Link>
        </>
      }
    >
      {notice && !error && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900" role="status">
          <Info className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && <ErrorMessage title="Sign-in Error" message={error} onDismiss={() => setError('')} className="mb-4" />}

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          id="login-email"
          label="Thapar Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="yourname@thapar.edu"
          required
          autoComplete="email"
        />
        <Input
          id="login-password"
          label="Password"
          type="password"
          isPassword
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="••••••••"
          required
          autoComplete="current-password"
        />
        <div className="text-right">
          <Link to="/forgot-password" className="text-xs font-heading font-bold text-[#0638C9] hover:underline">
            Forgot Password?
          </Link>
        </div>
        <Button type="submit" variant="lime" size="md" isLoading={isLoading} icon={ArrowRight} iconPosition="right" className="w-full uppercase text-xs tracking-wider">
          Log In
        </Button>
      </form>
    </AuthShell>
  );
}
