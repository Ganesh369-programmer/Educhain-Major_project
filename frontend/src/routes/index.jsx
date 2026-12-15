import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import ProtectedRoute from './ProtectedRoute';
import Login from '../pages/Login';
import Register from '../pages/Register';
import Dashboard from '../pages/Dashboard';
import VerifyCredential from '../pages/VerifyCredential';
import InstitutionRegister from '../pages/InstitutionRegister';
import InstitutionDashboard from '../pages/InstitutionDashboard';
import InstitutionTemplates from '../pages/InstitutionTemplates';
import InstitutionBulkIssue from '../pages/InstitutionBulkIssue';
import StudentDashboard from '../pages/StudentDashboard';
import SharedCredentialView from '../pages/SharedCredentialView';
import RecruiterDashboard from '../pages/RecruiterDashboard';
import RecruiterProfileSetup from '../pages/RecruiterProfileSetup';
import PublicStudentProfile from '../pages/PublicStudentProfile';
import AdminDashboard from '../pages/AdminDashboard';

export const AppRoutes = () => {
  return (
    <Routes>
      {/* Public Authentication & Verification Routes */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/verify" element={<VerifyCredential />} />
      {/* Public shared credential view — no auth required */}
      <Route path="/verify/shared/:token" element={<SharedCredentialView />} />
      {/* Public student career profile — no auth required */}
      <Route path="/profile/:studentId" element={<PublicStudentProfile />} />

      {/* Protected Dashboard Route */}
      <Route
        path="/dashboard"
        element={
          <ProtectedRoute>
            <Dashboard />
          </ProtectedRoute>
        }
      />

      {/* Protected Student Routes (STUDENT Role Only) */}
      <Route
        path="/student/dashboard"
        element={
          <ProtectedRoute allowedRoles={['STUDENT']}>
            <StudentDashboard />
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
      <Route
        path="/institution/templates"
        element={
          <ProtectedRoute allowedRoles={['ISSUER']}>
            <InstitutionTemplates />
          </ProtectedRoute>
        }
      />
      <Route
        path="/institution/bulk-issue"
        element={
          <ProtectedRoute allowedRoles={['ISSUER']}>
            <InstitutionBulkIssue />
          </ProtectedRoute>
        }
      />

      {/* Protected Recruiter Routes (RECRUITER Role Only) */}
      <Route
        path="/recruiter/setup"
        element={
          <ProtectedRoute allowedRoles={['RECRUITER']}>
            <RecruiterProfileSetup />
          </ProtectedRoute>
        }
      />
      <Route
        path="/recruiter/dashboard"
        element={
          <ProtectedRoute allowedRoles={['RECRUITER']}>
            <RecruiterDashboard />
          </ProtectedRoute>
        }
      />

      {/* Protected Admin Routes (ADMIN Role Only) */}
      <Route
        path="/admin/dashboard"
        element={
          <ProtectedRoute allowedRoles={['ADMIN']}>
            <AdminDashboard />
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
