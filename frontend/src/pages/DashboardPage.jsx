import React from "react";
import SideBarLayout from "@/components/layout/SideBarLayout";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { 
  AlertOctagon, 
  AlertTriangle, 
  Wrench, 
  Clock, 
  Sparkles, 
  XCircle, 
  Lightbulb, 
  Route, 
  TrendingUp, 
  TrendingDown,
  ArrowRight
} from "lucide-react";

const DashboardPage = () => {
  return (
    <SideBarLayout departmentName="RAILCOMMAND PRO">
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
          <Card className="border-l-4 border-l-primary shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                HIGH PRIORITY TASKS
              </span>
              <div className="bg-primary/10 p-1.5 rounded-lg">
                <AlertOctagon className="h-5 w-5 text-primary" />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">12</div>
          </Card>

          <Card className="border-l-4 border-l-critical shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                ASSETS AT RISK
              </span>
              <div className="bg-error-container p-1.5 rounded-lg">
                <AlertTriangle className="h-5 w-5 text-critical" />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">8</div>
          </Card>

          <Card className="border-l-4 border-l-success shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                RESOURCE AVAIL
              </span>
              <div className="bg-success/10 p-1.5 rounded-lg">
                <Wrench className="h-5 w-5 text-success" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <div className="text-3xl font-bold text-text-primary">76%</div>
              <span className="text-success text-sm flex items-center font-medium">
                <TrendingUp className="h-3.5 w-3.5 mr-0.5" /> 2%
              </span>
            </div>
          </Card>

          <Card className="border-l-4 border-l-secondary shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-text-secondary">
                AVG BLOCK STATUS
              </span>
              <div className="bg-secondary-container/30 p-1.5 rounded-lg">
                <Clock className="h-5 w-5 text-secondary" />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">
              112{" "}
              <span className="text-lg text-text-secondary font-medium">
                min
              </span>
            </div>
          </Card>
        </div>

        {/* AI Planner & Corridor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 shadow-ambient flex flex-col p-0 overflow-hidden">
            <div className="p-5 border-b border-subtle flex justify-between items-center bg-surface-container-lowest">
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-xl font-semibold text-text-primary">
                  AI Integrated Railway Planner
                </h3>
              </div>
              <Badge variant="destructive" className="flex items-center gap-1.5 px-3 py-1">
                <XCircle className="h-3.5 w-3.5" />
                <span className="text-[12px] font-semibold tracking-wider">
                  STATUS: INFEASIBLE
                </span>
              </Badge>
            </div>
            <div className="p-6 flex-1 flex flex-col gap-6 bg-surface">
              <h4 className="text-[12px] font-semibold tracking-wider text-text-secondary">
                UNSCHEDULED TASKS CAUSING CONFLICT
              </h4>
              <div className="flex flex-wrap gap-2 mb-2">
                <Badge variant="secondary" className="px-3 py-1.5 flex items-center gap-2 font-mono text-[13px]">
                  <span className="w-2 h-2 rounded-full bg-critical"></span>
                  TDMS_08539
                </Badge>
                <Badge variant="secondary" className="px-3 py-1.5 flex items-center gap-2 font-mono text-[13px]">
                  <span className="w-2 h-2 rounded-full bg-critical"></span>
                  TDMS_08542
                </Badge>
              </div>

              <div className="bg-primary/5 rounded-xl border border-primary/20 p-4 relative overflow-hidden">
                <h4 className="text-[12px] font-semibold tracking-wider text-primary mb-2 flex items-center gap-1">
                  <Lightbulb className="h-4 w-4" />
                  AI RECOMMENDATION
                </h4>
                <p className="text-sm text-text-primary mb-4 leading-relaxed relative z-10">
                  Rescheduling TDMS_08539 to off-peak window (02:00 - 04:30)
                  resolves primary corridor bottleneck.
                </p>
                <Button variant="outline" size="sm" className="relative z-10 text-primary border-primary/30 hover:bg-primary hover:text-white">
                  View Scheduling Conflicts
                </Button>
              </div>
            </div>
          </Card>

          <Card className="shadow-ambient p-6 flex flex-col h-full justify-between">
            <div className="flex items-center gap-2 mb-6">
              <Route className="h-5 w-5 text-secondary" />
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
                  <ArrowRight className="h-4 w-4 text-text-secondary" />
                  <span className="font-mono text-[13px] font-medium text-text-primary bg-surface px-2 py-1 rounded">
                    NZM
                  </span>
                </div>
                <span className="text-critical text-sm font-medium flex items-center gap-1">
                  <TrendingDown className="h-4 w-4" />
                  -4.2
                </span>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </SideBarLayout>
  );
};

export default DashboardPage;
