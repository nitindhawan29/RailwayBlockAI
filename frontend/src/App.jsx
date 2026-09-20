import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import LoginPage from "./pages/LoginPage";
import TRDPage from "./pages/TRDPage";
import STPage from "./pages/STPage";
import EngineeringPage from "./pages/EngineeringPage";
import DashboardPage from "./pages/DashboardPage";
import InboxPage from "./pages/InboxPage";
import { AuthProvider } from "./auth/AuthContext";
import ProtectedRoute from "./components/auth/ProtectedRoute";

import { Analytics } from "@vercel/analytics/react";

function App() {
  return (
    <AuthProvider>
      <Router>
        <div className="min-h-screen bg-[#F0F9FF]">
          <Routes>
            <Route path="/" element={<LoginPage />} />
            
            <Route 
              path="/trd" 
              element={
                <ProtectedRoute allowedRoles={["DEPARTMENT_USER"]} allowedDepartments={["TRD"]}>
                  <TRDPage />
                </ProtectedRoute>
              } 
            />
            
            <Route 
              path="/st" 
              element={
                <ProtectedRoute allowedRoles={["DEPARTMENT_USER"]} allowedDepartments={["ST"]}>
                  <STPage />
                </ProtectedRoute>
              } 
            />

            <Route 
              path="/engineering" 
              element={
                <ProtectedRoute allowedRoles={["DEPARTMENT_USER"]} allowedDepartments={["ENGINEERING"]}>
                  <EngineeringPage />
                </ProtectedRoute>
              } 
            />
            
            <Route 
              path="/dashboard" 
              element={
                <ProtectedRoute allowedRoles={["ADMIN", "CONTROLLER"]}>
                  <DashboardPage />
                </ProtectedRoute>
              } 
            />
            <Route 
              path="/inbox" 
              element={
                <ProtectedRoute allowedRoles={["ADMIN", "CONTROLLER", "DEPARTMENT_USER"]}>
                  <InboxPage />
                </ProtectedRoute>
              } 
            />
          </Routes>
        </div>
      </Router>
      <Analytics />
    </AuthProvider>
  );
}

export default App;
