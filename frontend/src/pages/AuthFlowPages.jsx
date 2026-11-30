import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, MailCheck, ShieldOff, LockKeyhole } from 'lucide-react';
import { authApi, getErrorMessage, getFieldErrors } from '../services/api';
import { isThaparEmail, passwordProblem, EMAIL_RULE_MESSAGE } from '../utils/email';
import AuthShell, { footerLinkClass } from '../components/AuthShell';
import Input from '../components/Input';
import Button from '../components/Button';
import ErrorMessage from '../components/ErrorMessage';

const backToLogin = (
  <Link to="/login" className={footerLinkClass}>&larr; Back to log in</Link>
);

// ---- Forgot password: always the same reply, so it can't be used to find out who is registered ----
export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!isThaparEmail(email)) return setError(EMAIL_RULE_MESSAGE);
    setIsLoading(true);
    try {
      await authApi.forgotPassword(email.trim());
      setDone(true);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not process the request. Please try again.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      badge="Account recovery"
      headline="LOCKED OUT? NO PROBLEM."
      blurb="We'll email you a secure, time-limited link to choose a new password."
      title="Forgot Password"
      subtitle="Enter the @thapar.edu email you registered with"
      footer={backToLogin}
    >
      {done ? (
        <div className="rounded-3xl border border-[#E8E8E8] bg-[#F5F5F2] p-5 text-sm" role="status">
          <MailCheck className="mb-3 h-7 w-7 text-[#0638C9]" />
          <p>If an account exists for that email, we have sent a password reset link to it. The link expires in 30 minutes.</p>
        </div>
      ) : (
        <>
          {error && <ErrorMessage title="Could not continue" message={error} onDismiss={() => setError('')} className="mb-4" />}
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <Input id="forgot-email" label="Thapar Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="yourname@thapar.edu" required autoComplete="email" />
            <Button type="submit" variant="lime" size="md" isLoading={isLoading} icon={ArrowRight} iconPosition="right" className="w-full uppercase text-xs tracking-wider">
              Send reset link
            </Button>
          </form>
        </>
      )}
    </AuthShell>
  );
}

// ---- Opened from the reset email: /reset-password?token=... ----
export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState(token ? '' : 'This reset link is incomplete. Please use the link from your email.');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirm) return setError('Passwords do not match. Please re-enter.');
    setIsLoading(true);
    try {
      await authApi.resetPassword(token, password);
      navigate('/login', { replace: true, state: { message: 'Your password was updated. Please log in with your new password.' } });
    } catch (err) {
      const fields = getFieldErrors(err);
      setError(fields.password || getErrorMessage(err, 'Could not reset your password.'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell badge="Account recovery" headline="CHOOSE A NEW PASSWORD." title="Reset Password" subtitle="Use at least 8 characters with a letter and a number" footer={backToLogin}>
      {error && <ErrorMessage title="Reset problem" message={error} onDismiss={() => setError('')} className="mb-4" />}
      {token && (
        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <Input id="reset-password" label="New Password" type="password" isPassword value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="new-password" />
          <Input id="reset-confirm" label="Confirm New Password" type="password" isPassword value={confirm} onChange={(e) => setConfirm(e.target.value)} required autoComplete="new-password" />
          <Button type="submit" variant="lime" size="md" isLoading={isLoading} icon={ArrowRight} iconPosition="right" className="w-full uppercase text-xs tracking-wider">
            Update password
          </Button>
        </form>
      )}
      {!token && (
        <Link to="/forgot-password" className="text-xs font-heading font-bold text-[#0638C9] hover:underline">Request a new reset link</Link>
      )}
    </AuthShell>
  );
}

// ---- 403: signed in but not allowed here ----
export function AccessDeniedPage() {
  return (
    <AuthShell badge="Access denied" headline="THIS AREA IS RESTRICTED." title="Access Denied" subtitle="Your account does not have permission to view this page" footer={<Link to="/" className={footerLinkClass}>&larr; Back to marketplace</Link>}>
      <div className="text-center">
        <ShieldOff className="mx-auto h-12 w-12 text-red-600" />
        <p className="mt-3 text-sm text-[#111111]">Only authorised administrators can open the admin area.</p>
        <Link to="/dashboard"><Button variant="white" size="md" className="mt-5 w-full uppercase text-xs tracking-wider">Go to my dashboard</Button></Link>
      </div>
    </AuthShell>
  );
}

// ---- 401: not signed in ----
export function UnauthorizedPage() {
  return (
    <AuthShell badge="Sign in required" headline="PLEASE LOG IN." title="Unauthorized" subtitle="Please log in or create an account to continue." footer={<Link to="/" className={footerLinkClass}>&larr; Back to marketplace</Link>}>
      <div className="text-center">
        <LockKeyhole className="mx-auto h-12 w-12 text-[#0638C9]" />
        <div className="mt-5 grid gap-2.5">
          <Link to="/login"><Button variant="lime" size="md" className="w-full uppercase text-xs tracking-wider">Log in</Button></Link>
          <Link to="/register"><Button variant="white" size="md" className="w-full uppercase text-xs tracking-wider">Create account</Button></Link>
        </div>
      </div>
    </AuthShell>
  );
}
