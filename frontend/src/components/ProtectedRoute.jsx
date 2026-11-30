import { Navigate, useLocation, Outlet } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LoadingSpinner from './LoadingSpinner';

export const LOGIN_REQUIRED_MESSAGE = 'Please log in or create an account to continue.';

export default function ProtectedRoute({
  requiredRole,
  redirectTo = '/login',
  children,
}) {
  const { isAuthenticated, isLoading, isAdmin } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner size="lg" label="Authenticating campus session..." />
      </div>
    );
  }

  // Guest: send to login with the reason, and remember the page so login brings them straight back
  if (!isAuthenticated) {
    return <Navigate to={redirectTo} state={{ from: location, message: LOGIN_REQUIRED_MESSAGE }} replace />;
  }

  // Signed in but not an admin: the backend refuses these APIs too, this is just the friendly page
  if (requiredRole === 'ADMIN' && !isAdmin) {
    return <Navigate to="/access-denied" replace />;
  }

  return children ? children : <Outlet />;
}
