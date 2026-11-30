import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { isThaparEmail, passwordProblem, EMAIL_RULE_MESSAGE } from '../utils/email';
import AuthShell, { footerLinkClass } from '../components/AuthShell';
import Input from '../components/Input';
import Button from '../components/Button';
import ErrorMessage from '../components/ErrorMessage';

export default function RegisterPage() {
  const navigate = useNavigate();
  const { register } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [error, setError] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) return setError('Please enter your full name.');
    if (!isThaparEmail(email)) return setError(EMAIL_RULE_MESSAGE);
    const problem = passwordProblem(password);
    if (problem) return setError(problem);
    if (password !== confirmPassword) return setError('Passwords do not match. Please re-enter.');
    if (!agreeTerms) return setError('Please accept the Terms and Privacy Policy to register.');

    setIsLoading(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Registration failed. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <AuthShell
      headline="JOIN YOUR CAMPUS MARKETPLACE."
      blurb="Trade books, electronics, dorm furniture, and gear safely with fellow Thapar students."
      title="Create Your Account"
      subtitle="Only @thapar.edu email addresses are accepted"
      footer={
        <>
          Already have an account?{' '}
          <Link to="/login" className={`${footerLinkClass} ml-1`}>Log in here &rarr;</Link>
        </>
      }
    >
      {error && <ErrorMessage title="Registration Issue" message={error} onDismiss={() => setError('')} className="mb-4" />}

      <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
        <Input id="reg-name" label="Full Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your full name" required autoComplete="name" />
        <Input
          id="reg-email"
          label="Thapar Email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="yourname@thapar.edu"
          helperText="Must end in @thapar.edu"
          required
          autoComplete="email"
        />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Input
            id="reg-password"
            label="Password"
            type="password"
            isPassword
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8+ chars, letter + number"
            required
            autoComplete="new-password"
          />
          <Input
            id="reg-confirm-password"
            label="Confirm Password"
            type="password"
            isPassword
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat password"
            required
            autoComplete="new-password"
          />
        </div>

        <label className="flex items-start gap-2 pt-1 text-xs text-slate-600 cursor-pointer">
          <input
            type="checkbox"
            checked={agreeTerms}
            onChange={(e) => setAgreeTerms(e.target.checked)}
            className="mt-0.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
          />
          <span>
            I am a member of the Thapar community, and I accept the Campus Cart Terms of Use and Privacy Policy, including meeting
            buyers and sellers safely in public campus areas.
          </span>
        </label>

        <Button type="submit" variant="lime" size="md" isLoading={isLoading} icon={ArrowRight} iconPosition="right" className="w-full mt-2 uppercase text-xs tracking-wider">
          Create Account
        </Button>
      </form>
    </AuthShell>
  );
}
