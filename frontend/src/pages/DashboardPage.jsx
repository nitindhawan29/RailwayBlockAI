import React from "react";
import SidebarLayout from "../components/layout/SidebarLayout";

const DashboardPage = () => {
  return (
    <SidebarLayout departmentName="RAILCOMMAND PRO">
      <div className="w-full max-w-[1600px] mx-auto flex flex-col gap-6">
        {/* Page Title */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-2">
          <div>
            <h2 className="text-3xl md:text-[32px] font-bold text-text-primary tracking-tight">
              Operations Intelligence Dashboard
            </h2>
            <p className="text-text-secondary mt-1">
              Real-time telemetry and AI planning insights.
            </p>
          </div>
          <div className="text-text-secondary font-mono text-[13px] font-medium">
            Last sync:{" "}
            <span className="text-primary font-medium">Just now</span>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <div className="bg-surface-elevated rounded-2xl p-6 shadow-ambient border border-subtle border-l-4 border-l-primary flex flex-col justify-between h-32 relative overflow-hidden group">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                HIGH PRIORITY TASKS
              </span>
              <span className="material-symbols-outlined text-primary bg-primary/10 p-1.5 rounded-lg text-[20px]">
                assignment_late
              </span>
            </div>
            <div className="text-3xl font-bold text-text-primary">12</div>
          </div>

          <div className="bg-surface-elevated rounded-2xl p-6 shadow-ambient border border-subtle border-l-4 border-l-critical flex flex-col justify-between h-32 relative overflow-hidden group">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                ASSETS AT RISK
              </span>
              <span className="material-symbols-outlined text-critical bg-error-container p-1.5 rounded-lg text-[20px]">
                warning
              </span>
            </div>
            <div className="text-3xl font-bold text-text-primary">8</div>
          </div>

          <div className="bg-surface-elevated rounded-2xl p-6 shadow-ambient border border-subtle border-l-4 border-l-success flex flex-col justify-between h-32 relative overflow-hidden group">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                RESOURCE AVAIL
              </span>
              <span className="material-symbols-outlined text-success bg-success/10 p-1.5 rounded-lg text-[20px]">
                engineering
              </span>
            </div>
            <div className="flex items-baseline gap-2">
              <div className="text-3xl font-bold text-text-primary">76%</div>
              <span className="text-success text-sm flex items-center">
                <span className="material-symbols-outlined text-[14px]">
                  arrow_upward
                </span>{" "}
                2%
              </span>
            </div>
          </div>

          <div className="bg-surface-elevated rounded-2xl p-6 shadow-ambient border border-subtle border-l-4 border-l-secondary flex flex-col justify-between h-32 relative overflow-hidden group">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                AVG BLOCK STATUS
              </span>
              <span className="material-symbols-outlined text-secondary bg-secondary-container/30 p-1.5 rounded-lg text-[20px]">
                timer
              </span>
            </div>
            <div className="text-3xl font-bold text-text-primary">
              112{" "}
              <span className="text-lg text-text-secondary font-medium">
                min
              </span>
            </div>
          </div>
        </div>

        {/* AI Planner & Corridor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 bg-surface-elevated rounded-2xl shadow-ambient border border-subtle overflow-hidden flex flex-col">
            <div className="p-5 border-b border-subtle flex justify-between items-center bg-surface-container-lowest">
              <div className="flex items-center gap-3">
                <span className="material-symbols-outlined text-primary">
                  auto_awesome
                </span>
                <h3 className="text-xl font-semibold text-text-primary">
                  AI Integrated Railway Planner
                </h3>
              </div>
              <div className="flex items-center gap-2 bg-error-container/30 text-critical px-3 py-1 rounded-full border border-error-container">
                <span className="material-symbols-outlined text-[16px]">
                  cancel
                </span>
                <span className="text-[12px] font-semibold tracking-wider">
                  STATUS: INFEASIBLE
                </span>
              </div>
            </div>
            <div className="p-6 flex-1 flex flex-col gap-6 bg-surface">
              <h4 className="text-[12px] font-semibold tracking-wider text-text-secondary">
                UNSCHEDULED TASKS CAUSING CONFLICT
              </h4>
              <div className="flex flex-wrap gap-2 mb-2">
                <div className="bg-surface-container-highest px-3 py-1.5 rounded-lg border border-subtle flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-critical"></span>
                  <span className="font-mono text-[13px] font-medium text-text-primary">
                    TDMS_08539
                  </span>
                </div>
                <div className="bg-surface-container-highest px-3 py-1.5 rounded-lg border border-subtle flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-critical"></span>
                  <span className="font-mono text-[13px] font-medium text-text-primary">
                    TDMS_08542
                  </span>
                </div>
              </div>

              <div className="bg-primary/5 rounded-xl border border-primary/20 p-4 relative overflow-hidden">
                <h4 className="text-[12px] font-semibold tracking-wider text-primary mb-2 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px]">
                    lightbulb
                  </span>{" "}
                  AI RECOMMENDATION
                </h4>
                <p className="text-sm text-text-primary mb-4 leading-relaxed relative z-10">
                  Rescheduling TDMS_08539 to off-peak window (02:00 - 04:30)
                  resolves primary corridor bottleneck.
                </p>
                <button className="relative z-10 bg-surface-elevated text-primary border border-primary/30 px-4 py-2 rounded-lg text-sm font-medium hover:bg-primary hover:text-on-primary transition-colors shadow-sm">
                  View Scheduling Conflicts
                </button>
              </div>
            </div>
          </div>

          <div className="bg-surface-elevated rounded-2xl shadow-ambient border border-subtle p-6 flex flex-col h-full">
            <div className="flex items-center gap-2 mb-6">
              <span className="material-symbols-outlined text-secondary">
                route
              </span>
              <h3 className="text-xl font-semibold text-text-primary">
                Corridor Availability
              </h3>
            </div>
            <div className="flex-1 flex flex-col justify-center items-center py-4">
              <div className="relative w-32 h-32 flex items-center justify-center rounded-full border-8 border-surface-container-high mb-4">
                <div className="text-center">
                  <div className="text-3xl font-bold text-text-primary">
                    52.7
                  </div>
                  <div className="text-[12px] font-semibold tracking-wider text-text-secondary">
                    SCORE
                  </div>
                </div>
              </div>
              <div className="w-full bg-surface-container p-3 rounded-lg flex justify-between items-center mt-auto border border-subtle">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[13px] font-medium text-text-primary bg-surface px-2 py-1 rounded">
                    NDLS
                  </span>
                  <span className="material-symbols-outlined text-[16px] text-text-secondary">
                    arrow_right_alt
                  </span>
                  <span className="font-mono text-[13px] font-medium text-text-primary bg-surface px-2 py-1 rounded">
                    NZM
                  </span>
                </div>
                <span className="text-critical text-sm font-medium flex items-center gap-1">
                  <span className="material-symbols-outlined text-[16px]">
                    trending_down
                  </span>{" "}
                  -4.2
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
};

export default DashboardPage;
