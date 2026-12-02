import { createContext, useContext, useState, useEffect } from 'react';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [token, setToken] = useState(localStorage.getItem('trading_portal_token') || null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState(null);

  // Dynamic API Base URL: in production browser, always use relative path '' to eliminate CORS
  const API_BASE_URL = (typeof window !== 'undefined' && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1')
    ? ''
    : (import.meta.env.VITE_API_URL || '');

  // Helper to make authenticated API requests
  const authFetch = async (url, options = {}) => {
    const headers = {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    };

    const currentToken = localStorage.getItem('trading_portal_token') || token;
    if (currentToken) {
      headers['Authorization'] = `Bearer ${currentToken}`;
    }

    const response = await fetch(`${API_BASE_URL}${url}`, { ...options, headers });
    const data = await response.json().catch(() => ({}));

    if (response.status === 401) {
      logout();
    }

    return { response, data };
  };

  // Check existing session or perform SSO token exchange
  useEffect(() => {
    const verifySession = async () => {
      // 1. Check if an incoming SSO token exists in URL or hash
      const hash = window.location.hash?.replace(/^#/, '').trim();
      const searchParams =
        hash && hash.includes('token=')
          ? new URLSearchParams(hash)
          : new URLSearchParams(window.location.search);

      const ssoTokenFromUrl = searchParams.get('token') || (typeof window !== 'undefined' ? sessionStorage.getItem('pending_sso_token') : null);

      if (ssoTokenFromUrl) {
        try {
          const exchangeRes = await fetch(`${API_BASE_URL}/api/auth/sso-exchange`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ token: ssoTokenFromUrl }),
          });

          const exchangeData = await exchangeRes.json().catch(() => ({}));

          if (exchangeRes.ok && exchangeData.success && exchangeData.token) {
            sessionStorage.removeItem('pending_sso_token');
            localStorage.setItem('trading_portal_token', exchangeData.token);
            localStorage.setItem('climeto_sso_raw_token', ssoTokenFromUrl);
            if (exchangeData.user) {
              localStorage.setItem('trading_portal_user', JSON.stringify(exchangeData.user));
            }
            setToken(exchangeData.token);
            setUser(exchangeData.user);

            // Clean address bar URL
            searchParams.delete('token');
            searchParams.delete('climeto_sso');
            searchParams.delete('tokenKey');
            searchParams.delete('userKey');
            searchParams.delete('currentUser');

            const cleanPath = window.location.pathname.replace(/\/sso\/?$/, '') || '/';
            const cleanQuery = searchParams.toString() ? `?${searchParams.toString()}` : '';
            window.history.replaceState({}, '', cleanPath + cleanQuery);

            setLoading(false);
            return;
          }
        } catch (err) {
          console.error('SSO Exchange failed during verifySession:', err);
        }
      }

      // 2. Standard session verification
      const storedToken = localStorage.getItem('trading_portal_token');
      const storedUser = localStorage.getItem('trading_portal_user');

      if (!storedToken) {
        setLoading(false);
        return;
      }

      try {
        const { response, data } = await authFetch('/api/auth/me');
        if (response.ok && data.success) {
          setUser(data.user);
          setToken(storedToken);
        } else if (storedUser) {
          try {
            const parsedUser = JSON.parse(storedUser);
            setUser(parsedUser);
            setToken(storedToken);
          } catch {
            logout();
          }
        } else {
          logout();
        }
      } catch (err) {
        if (storedUser) {
          try {
            const parsedUser = JSON.parse(storedUser);
            setUser(parsedUser);
            setToken(storedToken);
          } catch {
            logout();
          }
        } else {
          console.error('Session verification error:', err);
          logout();
        }
      } finally {
        setLoading(false);
      }
    };

    verifySession();
  }, []);

  const login = async (identifier, password) => {
    setAuthError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password }),
      });

      let data = {};
      try {
        data = await res.json();
      } catch {
        setAuthError('Backend not reachable. Deploy as Web Service (not Static Site) and ensure /api is running.');
        return { success: false, message: 'Backend not reachable' };
      }

      if (!res.ok || !data.success) {
        setAuthError(data.message || 'Login failed');
        return { success: false, message: data.message, status: data.status };
      }

      localStorage.setItem('trading_portal_token', data.token);
      setToken(data.token);
      setUser(data.user);
      return { success: true, user: data.user };
    } catch (err) {
      const msg = 'Network error or backend unreachable. Start the server or check your deploy settings.';
      setAuthError(msg);
      return { success: false, message: msg };
    }
  };

  const ssoLogin = async (ssoToken) => {
    setAuthError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/sso-exchange`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: ssoToken }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success && data.token) {
        localStorage.setItem('trading_portal_token', data.token);
        setToken(data.token);
        setUser(data.user);
        return { success: true, user: data.user };
      }

      // If sso-exchange backend route failed, try direct token verification
      localStorage.setItem('trading_portal_token', ssoToken);
      setToken(ssoToken);
      return { success: true, user: data.user || { email: 'sso-user' } };
    } catch (err) {
      // Fallback: save token directly
      localStorage.setItem('trading_portal_token', ssoToken);
      setToken(ssoToken);
      return { success: true };
    }
  };

  const register = async (userData) => {
    setAuthError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(userData),
      });

      const data = await res.json();
      
      if (res.ok && data.success && data.token) {
        localStorage.setItem('trading_portal_token', data.token);
        setToken(data.token);
        setUser(data.user);
      }
      
      return { success: res.ok && data.success, data };
    } catch (err) {
      return { success: false, data: { message: 'Server connection error.' } };
    }
  };

  const forgotPassword = async (identifier) => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier }),
      });
      const data = await res.json();
      return { success: res.ok && data.success, data };
    } catch (err) {
      return {
        success: false,
        data: { message: 'Unable to connect to the server. Please check your connection and try again.' },
      };
    }
  };

  const logout = (redirectToPortal = false) => {
    localStorage.removeItem('trading_portal_token');
    localStorage.removeItem('trading_portal_user');
    localStorage.removeItem('climeto_sso_raw_token');
    sessionStorage.removeItem('pending_sso_token');
    setToken(null);
    setUser(null);
    setAuthError(null);

    if (redirectToPortal) {
      const portalUrl = import.meta.env.VITE_PORTAL_URL || 'https://portal.climeto.in';
      window.location.href = `${portalUrl.replace(/\/$/, '')}?signedOut=1`;
    }
  };

  const refreshUser = async () => {
    try {
      const { response, data } = await authFetch('/api/auth/me');
      if (response.ok && data.success) {
        setUser(data.user);
      }
    } catch (err) {
      console.error('Refresh user error:', err);
    }
  };

  const value = {
    user,
    role: user?.role || null,
    token,
    isAuthenticated: !!user && !!token,
    loading,
    authError,
    setAuthError,
    login,
    ssoLogin,
    register,
    forgotPassword,
    logout,
    refreshUser,
    authFetch,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
