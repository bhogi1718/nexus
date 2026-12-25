import React from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { Icon } from './ui/Icon';
import { NewDeviceScreen } from './auth/NewDeviceScreen';

export const ProtectedRoute = ({ children }) => {
  const { user, loading, keyStatus } = useAuth();

  if (loading || (user && keyStatus === 'checking')) {
    return (
      <div className="h-screen bg-bg flex items-center justify-center" role="status">
        <div className="text-center">
          <Icon name="progress_activity" className="animate-spin text-primary text-[44px] mx-auto mb-sm" />
          <p className="text-content-muted text-body-md">Signing you in…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  // The account's keys are on another device: choose before anything is published.
  if (keyStatus === 'pending' || keyStatus === 'reauth') return <NewDeviceScreen />;

  return children;
};
