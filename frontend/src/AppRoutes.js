// src/AppRoutes.js
import React from 'react';
import { Routes, Route } from 'react-router-dom';
import PrivateRoute from './components/Shared/PrivateRoute';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
  <Route 
  path="/dashboard" 
  element={
    <PrivateRoute>
      <DashboardPage />
    </PrivateRoute>
  } 
/>
    </Routes>
  );
};

export default AppRoutes;