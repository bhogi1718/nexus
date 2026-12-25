import React, { createContext, useState, useEffect, useCallback } from 'react';
import { authAPI } from '../services/api';
import { initializeSocket, disconnectSocket, subscribe } from '../services/socket';
import { bootstrap, wipe } from '../crypto/sessionManager';

export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [accessToken, setAccessToken] = useState(localStorage.getItem('accessToken'));

  useEffect(() => {
    let cancelled = false;

    const checkAuth = async (attempt = 0) => {
      if (!accessToken) {
        setLoading(false);
        return;
      }
      try {
        const response = await authAPI.getProfile();
        if (cancelled) return;
        setUser(response.data.user);
        initializeSocket(accessToken);
        setLoading(false);
      } catch (error) {
        if (cancelled) return;
        const status = error.response?.status;
        // Only a rejected session signs the user out.
        if (status === 401 || status === 403) {
          localStorage.removeItem('accessToken');
          localStorage.removeItem('refreshToken');
          await wipe();
          setAccessToken(null);
          setLoading(false);
          return;
        }
        // A network blip or server hiccup during page load: keep the session and
        // retry briefly instead of bouncing the user to the login screen.
        if (attempt < 3) {
          setTimeout(() => checkAuth(attempt + 1), 1500 * (attempt + 1));
        } else {
          setLoading(false);
        }
      }
    };

    checkAuth();
    return () => { cancelled = true; };
  }, [accessToken]);

  // Encryption identity for whoever is signed in. Failure is not fatal here:
  // the chat shows an error when a message can't be encrypted or opened.
  // 'checking' until we know whether this browser is a linked device; 'pending'
  // or 'reauth' while it isn't.
  const [keyStatus, setKeyStatus] = useState('checking');
  const [deviceId, setDeviceId] = useState(null);
  const userId = user?.id;

  const checkDevice = useCallback(async (options) => {
    const result = await bootstrap({ id: userId }, options);
    setDeviceId(result.deviceId || null);
    setKeyStatus(result.status);
  }, [userId]);

  useEffect(() => {
    setKeyStatus('checking');
    if (!userId) return;
    checkDevice().catch(err => {
      // Not fatal: the chat shows an error when a message can't be encrypted or opened.
      console.error('Encryption setup failed:', err);
      setKeyStatus('ready');
    });
  }, [userId, checkDevice]);

  // Waiting for another device to approve this one.
  useEffect(() => {
    if (keyStatus !== 'pending') return undefined;
    const check = () => checkDevice().catch(err => console.error('Device check failed:', err));
    const off = subscribe('devices:changed', check);
    const timer = setInterval(check, 15000);
    return () => { off(); clearInterval(timer); };
  }, [keyStatus, checkDevice]);

  // Every other device is gone: start over with only this one.
  const startFresh = () => checkDevice({ reset: true });

  // For OTP flows where the API call happens in the page component
  const loginWithToken = (newAccessToken, newRefreshToken, newUser) => {
    localStorage.setItem('accessToken', newAccessToken);
    localStorage.setItem('refreshToken', newRefreshToken);
    setAccessToken(newAccessToken);
    setUser(newUser);
    initializeSocket(newAccessToken);
  };

  const logout = async () => {
    try {
      await authAPI.logout();
    } catch (error) {
      console.log('Logout error:', error);
    }
    disconnectSocket();
    localStorage.removeItem('accessToken');
    localStorage.removeItem('refreshToken');
    // Keys must not survive logout, or they leak into the next account on a shared browser.
    await wipe();
    setAccessToken(null);
    setUser(null);
  };

  const updateUser = (patch) => setUser(prev => (prev ? { ...prev, ...patch } : prev));

  return (
    <AuthContext.Provider value={{ user, loading, accessToken, loginWithToken, logout, updateUser, keyStatus, deviceId, startFresh }}>
      {children}
    </AuthContext.Provider>
  );
};
