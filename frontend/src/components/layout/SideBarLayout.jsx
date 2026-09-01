import React, { useState } from "react";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";

export const SideBarLayout = ({ children, departmentName }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  return (
    <div className="bg-background text-on-surface font-body-md antialiased min-h-screen flex overflow-hidden">
      {/* Custom Reusable Sidebar Component */}
      <Sidebar isOpen={isSidebarOpen} />

      {/* Main Content Area Wrapper */}
      <main className="w-full flex flex-col min-h-screen bg-grid-pattern relative transition-all duration-300 flex-1">
        <div className="absolute inset-0 bg-surface/90 z-0"></div>

        {/* Custom Reusable Header Component */}
        <Header
          departmentName={departmentName}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={toggleSidebar}
        />

        {/* Dynamic Page Content */}
        <div className="p-6 flex-1 relative z-10 flex flex-col xl:flex-row gap-6">
          {children}
        </div>
      </main>
    </div>
  );
};

export default SideBarLayout;
