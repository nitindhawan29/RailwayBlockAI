import React from "react";
import { Link, useLocation } from "react-router-dom";
import { Train, LayoutDashboard, Settings, ClipboardList, Brain } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export const Sidebar = ({ isOpen = true }) => {
  const location = useLocation();
  const isDashboard = location.pathname === "/dashboard";

  return (
    <nav
      className={`${
        isOpen ? "w-[280px] translate-x-0 opacity-100" : "w-0 -translate-x-full opacity-0 px-0"
      } bg-primary-container shadow-lg flex flex-col py-8 z-50 transition-all duration-300 shrink-0 overflow-hidden`}
    >
      {/* Brand Header */}
      <div className="px-6 mb-8 w-[280px]">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-surface flex items-center justify-center shadow-sm">
            <Train className="h-6 w-6 text-secondary" />
          </div>
          <div>
            <h1 className="font-headline-md text-[22px] font-extrabold text-on-primary-container leading-tight">
              Railway Block AI
            </h1>
            <div className="flex items-center gap-2 mt-0.5">
              <Badge variant="secondary" className="text-[10px] py-0 px-1.5 font-bold uppercase">
                v2.0 AI
              </Badge>
              <span className="text-[11px] text-on-primary-container/70 uppercase font-semibold">
                Command Center
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Links */}
      <div className="flex-1 flex flex-col gap-1 mt-2 w-[280px]">
        <Link to="/dashboard">
          <Button
            variant="ghost"
            className={`w-full justify-start gap-4 px-5 py-6 rounded-none transition-all duration-200 ${
              isDashboard
                ? "text-secondary font-bold border-l-4 border-secondary bg-primary/10 hover:bg-primary/15 hover:text-secondary"
                : "text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container"
            }`}
          >
            <LayoutDashboard className="h-5 w-5 shrink-0" />
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Dashboard
            </span>
          </Button>
        </Link>

        <Link to="/engineering">
          <Button
            variant="ghost"
            className={`w-full justify-start gap-4 px-5 py-6 rounded-none transition-all duration-200 ${
              !isDashboard
                ? "text-secondary font-bold border-l-4 border-secondary bg-primary/10 hover:bg-primary/15 hover:text-secondary"
                : "text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container"
            }`}
          >
            <Settings className="h-5 w-5 shrink-0" />
            <span className="text-[12px] font-semibold uppercase tracking-wider">
              Maintenance Data
            </span>
          </Button>
        </Link>

        <Button
          variant="ghost"
          className="w-full justify-start gap-4 px-5 py-6 rounded-none text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container transition-all duration-200 cursor-pointer"
        >
          <ClipboardList className="h-5 w-5 shrink-0" />
          <span className="text-[12px] font-semibold uppercase tracking-wider">
            My Tasks
          </span>
        </Button>

        <Button
          variant="ghost"
          className="w-full justify-start gap-4 px-5 py-6 rounded-none text-on-primary-container/70 hover:bg-primary/20 hover:text-on-primary-container transition-all duration-200 cursor-pointer"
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
