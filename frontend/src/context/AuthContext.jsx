import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { authApi, userApi, getErrorMessage } from '../services/api';
import * as storage from '../services/storage';

const AuthContext = createContext(null);

// A login error that keeps the backend's machine-readable code (e.g. EMAIL_NOT_VERIFIED) for the form to react to
function authError(err, fallback) {
  const error = new Error(getErrorMessage(err, fallback));
  error.code = err.response?.data?.code;
  return error;
}

export function AuthProvider({ children }) {
  // Everyone starts as a guest. A cached session is only picked up when a real login left both a token and a
  // user behind (storage.purgeStaleSession already deleted anything else), and it is re-checked with the server below.
  const [user, setUser] = useState(() => (storage.getToken() ? storage.getCurrentUser() : null));
  const [token, setTokenState] = useState(() => storage.getToken());
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;

    async function initAuth() {
      if (storage.getToken()) {
        try {
          const res = await userApi.getMe();
          if (res?.success && res.user && isMounted) {
            setUser(storage.saveUser({ ...res.user, token: storage.getToken() }));
          }
        } catch (err) {
          // Expired, logged-out, restricted, unverified or deleted account: the saved session is dropped.
          // Only a network failure keeps it, so a brief outage doesn't log everybody out.
          if ([401, 403].includes(err.response?.status) && isMounted) {
            storage.clearUser();
            setUser(null);
            setTokenState(null);
          }
        }
      } else if (isMounted) {
        setUser(null);
      }
      if (isMounted) setIsLoading(false);
    }

    initAuth();

    // Cross-tab sync, and forced logout when any request gets a 401 (see services/api.js)
    const syncFromStorage = () => {
      const t = storage.getToken();
      setTokenState(t);
      setUser(t ? storage.getCurrentUser() : null);
    };
    window.addEventListener('storage', syncFromStorage);
    window.addEventListener('campuskart_logged_out', syncFromStorage);

    return () => {
      isMounted = false;
      window.removeEventListener('storage', syncFromStorage);
      window.removeEventListener('campuskart_logged_out', syncFromStorage);
    };
  }, []);

  const startSession = (response) => {
    const savedUser = storage.saveUser({ ...response.user, token: response.token });
    setUser(savedUser);
    setTokenState(response.token);
    return { success: true, user: savedUser };
  };

  // Login: errors (wrong password, wrong domain, unverified, server down) are shown to the user, never faked
  const login = useCallback(async (email, password) => {
    try {
      const response = await authApi.login(email, password);
      return startSession(response);
    } catch (err) {
      throw authError(err, 'Login failed');
    }
  }, []);

  // Registration creates the account and logs the new student straight in
  const register = useCallback(async ({ name, email, password }) => {
    try {
      const response = await authApi.register({ name, email, password });
      return startSession(response);
    } catch (err) {
      throw authError(err, 'Registration failed');
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout(); // revokes this token on the server while it is still attached to the request
    } finally {
      storage.clearUser();
      setUser(null);
      setTokenState(null);
    }
  }, []);

  // Saves name/profileImage on the backend first; extra profile fields (phone, bio...) stay on this device
  const updateProfile = useCallback(async (updates) => {
    const payload = {};
    const name = updates.name || [updates.firstName, updates.lastName].filter(Boolean).join(' ');
    if (name) payload.name = name;
    if (updates.profileImage !== undefined) payload.profileImage = updates.profileImage;

    let serverUser = null;
    if (Object.keys(payload).length) {
      try {
        serverUser = (await userApi.updateMe(payload)).user;
      } catch (err) {
        throw new Error(getErrorMessage(err, 'Could not update your profile'));
      }
    }
    const updated = storage.updateUserProfile({
      ...updates,
      ...(serverUser ? { name: serverUser.name, avatarUrl: serverUser.profileImage || updates.avatarUrl || storage.getCurrentUser()?.avatarUrl } : {}),
    });
    setUser(updated);
    return updated;
  }, []);

  // "Logged in" needs BOTH a token and a user. Without them nothing below exposes a profile.
  const isAuthenticated = Boolean(user && token);
  const currentUser = isAuthenticated ? user : null;
  const normalizedRole = (currentUser?.role || '').toUpperCase();

  const value = {
    user: currentUser,
    token: isAuthenticated ? token : null,
    isAuthenticated,
    isAdmin: normalizedRole === 'ADMIN',
    isStudent: normalizedRole === 'STUDENT',
    isLoading,
    login,
    register,
    logout,
    updateProfile,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export default AuthContext;
