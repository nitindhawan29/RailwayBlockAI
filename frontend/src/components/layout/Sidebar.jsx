import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Train, LayoutDashboard, Settings, ClipboardList, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "../../auth/AuthContext";

export const Sidebar = ({ isOpen = true }) => {
  const location = useLocation();
  const { user } = useAuth();
  
  const isDashboard = location.pathname === "/dashboard";
  
  const isDepartmentPath = (path) => location.pathname === path;

  // Determine what links to show
  const showDashboard = user?.role === "ADMIN" || user?.role === "CONTROLLER";
  
  const getDeptPath = () => {
    if (user?.department === "ENGINEERING") return "/engineering";
    if (user?.department === "ST") return "/st";
    if (user?.department === "TRD") return "/trd";
    return null;
  };
  
  const deptPath = getDeptPath();

  return (
    <nav
      className={`${
        isOpen ? "w-[280px] translate-x-0 opacity-100" : "w-0 -translate-x-full opacity-0 px-0"
      } bg-gradient-to-b from-[#0F172A] via-[#1E3A8A] to-[#0F172A] border-r border-white/10 shadow-[4px_0_24px_rgba(0,0,0,0.15)] flex flex-col py-8 z-50 transition-all duration-300 shrink-0 overflow-hidden relative`}
    >
      <div className="absolute inset-0 bg-[url('https://www.transparenttextures.com/patterns/cubes.png')] opacity-10 pointer-events-none"></div>
      {/* Brand Header */}
      <div className="px-6 mb-8 w-[280px]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl  flex items-center justify-center shadow-sm">
            <Train className="h-7 w-7 text-white" />
          </div>
          <div>
            <h1 className="font-headline-md text-[22px] font-extrabold text-white leading-tight tracking-wider">
              RAIL SETU
            </h1>
            <div className="flex items-center gap-2 mt-0.5">
              <span className="text-[11px] text-[#38BDF8] uppercase font-bold tracking-widest">
                Command Center
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 flex flex-col gap-1 mt-2 w-[280px]">
        {showDashboard && (
          <Link to="/dashboard" className="relative z-10">
            <Button
              variant="ghost"
              className={`w-full justify-start gap-4 px-5 py-6 rounded-none transition-all duration-200 ${
                isDashboard
                  ? "text-[#38BDF8] font-bold border-l-4 border-[#38BDF8] bg-white/10 hover:bg-white/15 hover:text-[#38BDF8] shadow-[inset_4px_0_0_0_#38BDF8]"
                  : "text-white/70 hover:bg-white/5 hover:text-white"
              }`}
            >
              <LayoutDashboard className="h-5 w-5 shrink-0" />
              <span className="text-[12px] font-semibold uppercase tracking-wider">
                Dashboard
              </span>
            </Button>
          </Link>
        )}

        {deptPath && (
          <Link to={deptPath} className="relative z-10">
            <Button
              variant="ghost"
              className={`w-full justify-start gap-4 px-5 py-6 rounded-none transition-all duration-200 ${
                isDepartmentPath(deptPath)
                  ? "text-[#38BDF8] font-bold border-l-4 border-[#38BDF8] bg-white/10 hover:bg-white/15 hover:text-[#38BDF8] shadow-[inset_4px_0_0_0_#38BDF8]"
                  : "text-white/70 hover:bg-white/5 hover:text-white"
              }`}
            >
              <Settings className="h-5 w-5 shrink-0" />
              <span className="text-[12px] font-semibold uppercase tracking-wider">
                Maintenance Data
              </span>
            </Button>
          </Link>
        )}

        <Link to="/inbox" className="relative z-10">
          <Button
            variant="ghost"
            className={`w-full justify-start gap-4 px-5 py-6 rounded-none transition-all duration-200 ${
              isDepartmentPath("/inbox")
                ? "text-[#38BDF8] font-bold border-l-4 border-[#38BDF8] bg-white/10 hover:bg-white/15 hover:text-[#38BDF8] shadow-[inset_4px_0_0_0_#38BDF8]"
                : "text-white/70 hover:bg-white/5 hover:text-white"
            }`}
          >
            <ClipboardList className="h-5 w-5 shrink-0" />
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              My Tasks
            </span>
          </Button>
        </Link>

        <Button
          variant="ghost"
          className="w-full relative z-10 justify-start gap-4 px-5 py-6 rounded-none text-white/70 hover:bg-white/5 hover:text-white transition-all duration-200 cursor-pointer"
        >
          <Brain className="h-5 w-5 shrink-0" />
          <span className="text-[12px] font-semibold uppercase tracking-wider">
            AI Insights
          </span>
        </Button>
      </div>
    </nav>
  );
};

export default Sidebar;
