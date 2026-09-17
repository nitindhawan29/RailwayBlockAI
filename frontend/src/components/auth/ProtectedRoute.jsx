import React from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../../auth/AuthContext";

const ProtectedRoute = ({ children, allowedRoles, allowedDepartments }) => {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F0F9FF]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-12 h-12 border-4 border-[#1E3A8A]/20 border-t-[#2563EB] rounded-full animate-spin"></div>
          <p className="text-sm font-semibold text-[#1E3A8A]">Verifying Session...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    // Redirect to login page, save the current location to redirect back after login if desired
    return <Navigate to="/" state={{ from: location }} replace />;
  }

  // Check role restrictions
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return <Navigate to="/" replace />; // Or to a "Not Authorized" page
  }

  // Check department restrictions
  if (allowedDepartments && !allowedDepartments.includes(user.department)) {
    return <Navigate to="/" replace />;
  }

  return children;
};

export default ProtectedRoute;
