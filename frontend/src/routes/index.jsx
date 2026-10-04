import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './ProtectedRoute';
import Login from '../pages/Login';
import Register from '../pages/Register';
import Dashboard from '../pages/Dashboard';
import VerifyCredential from '../pages/VerifyCredential';
import InstitutionRegister from '../pages/InstitutionRegister';
import InstitutionDashboard from '../pages/InstitutionDashboard';

export const AppRoutes = () => {
  return (
    <Routes>
      {/* Public Authentication & Verification Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<VerifyCredential />} />

      {/* Protected Dashboard Route */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />

      {/* Protected Institution Routes (ISSUER Role Only) */}
      <Route
        path="/institutions/register"
        element={
          <ProtectedRoute allowedRoles={['ISSUER']}>
            <InstitutionRegister />
          </ProtectedRoute>
        }
      />
      <Route
        path="/institutions/dashboard"
        element={
          <ProtectedRoute allowedRoles={['ISSUER']}>
            <InstitutionDashboard />
          </ProtectedRoute>
        }
      />

      {/* Default Fallback Redirects */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
};

export default AppRoutes;
