import React, { useState } from "react";
import Sidebar from "@/components/layout/Sidebar";
import Header from "@/components/layout/Header";

export const SideBarLayout = ({ children, departmentName }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

  const toggleSidebar = () => {
    setIsSidebarOpen((prev) => !prev);
  };

  return (
    <div className="bg-background text-on-surface font-body-md antialiased h-screen flex overflow-hidden">
      {/* Custom Reusable Sidebar Component */}
      <Sidebar isOpen={isSidebarOpen} />

      {/* Main Content Area Wrapper */}
      <main className="w-full flex flex-col h-screen bg-grid-pattern relative transition-all duration-300 flex-1 overflow-hidden">
        <div className="absolute inset-0 /90 z-0"></div>

        {/* Custom Reusable Header Component */}
        <Header
          departmentName={departmentName}
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={toggleSidebar}
        />

        {/* Dynamic Page Content */}
        <div className="p-6 pb-24 flex-1 relative z-10 flex flex-col xl:flex-row gap-6 overflow-y-auto min-h-0">
          {children}
        </div>
      </main>
    </div>
  );
};

export default SideBarLayout;
