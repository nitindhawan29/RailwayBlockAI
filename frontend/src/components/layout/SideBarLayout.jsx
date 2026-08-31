import React, { useState } from "react";
import { Link, useLocation } from "react-router-dom";

const SidebarLayout = ({ children, departmentName }) => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(true);
  const location = useLocation(); // Gets the current URL path

  // Check if we are currently on the dashboard
  const isDashboard = location.pathname === "/dashboard";

  return (
    <div className="bg-background text-on-surface font-body-md antialiased min-h-screen flex overflow-hidden">
      {/* Collapsible Sidebar */}
      <nav
        className={`${isSidebarOpen ? "w-[280px] translate-x-0 opacity-100" : "w-0 -translate-x-full opacity-0 px-0"} 
        bg-primary-container shadow-lg flex flex-col py-8 z-50 transition-all duration-300 shrink-0`}
      >
        <div className="px-6 mb-8 w-[280px]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-surface flex items-center justify-center">
              <span
                className="material-symbols-outlined text-secondary"
                style={{ fontSize: "24px" }}
              >
                train
              </span>
            </div>
            <div>
              <h1 className="font-headline-md text-[24px] font-bold text-on-primary-container leading-tight">
                Railway Block AI
              </h1>
              <p className="font-label-md text-[12px] text-on-primary-container/70 uppercase">
                Command Center
              </p>
            </div>
          </div>
        </div>

        <div className="flex-1 flex flex-col gap-1 mt-4 w-[280px]">
          {/* Dashboard Link - Dynamically highlights if active */}
          <Link
            to="/dashboard"
            className={`flex items-center gap-4 pl-5 py-3 transition-all duration-200 ${
              isDashboard
                ? "text-secondary font-bold border-l-4 border-secondary pl-4 bg-primary/10"
                : "text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container"
            }`}
          >
            <span
              className={`material-symbols-outlined ${isDashboard ? "filled" : ""}`}
            >
              dashboard
            </span>
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Dashboard
            </span>
          </Link>

          {/* Maintenance Data Link - Dynamically highlights if NOT on dashboard */}
          <Link
            to="#"
            className={`flex items-center gap-4 pl-5 py-3 transition-all duration-200 ${
              !isDashboard
                ? "text-secondary font-bold border-l-4 border-secondary pl-4 bg-primary/10"
                : "text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container"
            }`}
          >
            <span
              className={`material-symbols-outlined ${!isDashboard ? "filled" : ""}`}
            >
              settings_suggest
            </span>
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Maintenance Data
            </span>
          </Link>

          {/* Inactive Links */}
          <a
            href="#"
            className="flex items-center gap-4 text-on-primary-container/70 pl-5 py-3 hover:bg-primary/20 hover:text-on-primary-container transition-all duration-200"
          >
            <span className="material-symbols-outlined">assignment</span>
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              My Tasks
            </span>
          </a>
          <a
            href="#"
            className="flex items-center gap-4 text-on-primary-container/70 pl-5 py-3 hover:bg-primary/20 hover:text-on-primary-container transition-all duration-200"
          >
            <span className="material-symbols-outlined">psychology</span>
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              AI Insights
            </span>
          </a>
        </div>
      </nav>

      {/* Main Content Area Wrapper */}
      <main className="w-full flex flex-col min-h-screen bg-grid-pattern relative transition-all duration-300 flex-1">
        <div className="absolute inset-0 bg-surface/90 z-0"></div>

        {/* TopNavBar */}
        <header className="flex justify-between items-center h-16 px-6 sticky top-0 z-40 bg-surface border-b border-outline-variant shadow-sm relative">
          <div className="flex items-center gap-4">
            <button
              onClick={() => setIsSidebarOpen(!isSidebarOpen)}
              className="text-on-surface-variant hover:text-secondary transition-colors flex items-center justify-center"
            >
              <span className="material-symbols-outlined">
                {isSidebarOpen ? "menu_open" : "menu"}
              </span>
            </button>
            <h2 className="text-[24px] font-extrabold text-secondary tracking-tight uppercase">
              {departmentName}
            </h2>
          </div>

          <div className="flex items-center gap-6">
            <div className="relative hidden sm:block">
              <span className="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-outline text-sm">
                search
              </span>
              <input
                type="text"
                placeholder="Search operational data..."
                className="pl-10 pr-4 py-2 rounded-full border border-outline-variant bg-surface-container-low text-[14px] focus:outline-none focus:border-secondary focus:ring-1 focus:ring-secondary w-64 transition-all"
              />
            </div>
            <button className="text-on-surface-variant hover:text-secondary transition-colors relative">
              <span className="material-symbols-outlined">notifications</span>
              <span className="absolute top-0 right-0 w-2 h-2 bg-error rounded-full"></span>
            </button>
            <div className="w-8 h-8 rounded-full bg-primary-container overflow-hidden border border-outline-variant">
              <img
                alt="User"
                className="w-full h-full object-cover"
                src="https://ui-avatars.com/api/?name=Admin&background=fc820c&color=fff"
              />
            </div>
          </div>
        </header>

        {/* Dynamic Page Content */}
        <div className="p-6 flex-1 relative z-10 flex flex-col xl:flex-row gap-6">
          {children}
        </div>
      </main>
    </div>
  );
};

export default SidebarLayout;
