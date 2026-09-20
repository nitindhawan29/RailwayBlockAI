import React, { useState, useEffect } from "react";
import SideBarLayout from "@/components/layout/SideBarLayout";
import { planningService } from "@/services/planningService";
import { maintenanceService } from "@/services/maintenanceService";
import api from "@/services/api";
import { useAuth } from "@/auth/AuthContext";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { 
  AlertCircle,
  AlertOctagon, 
  AlertTriangle, 
  Wrench, 
  Clock, 
  Sparkles, 
  XCircle, 
  CheckCircle2,
  Lightbulb, 
  Route, 
  TrendingUp, 
  TrendingDown,
  ArrowRight,
  Loader2,
  Play
} from "lucide-react";

const DashboardPage = () => {
  const { user } = useAuth();
  
  const [planningRuns, setPlanningRuns] = useState([]);
  const [latestRun, setLatestRun] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState(null);

  // Form for new planning
  const [startDate, setStartDate] = useState(
    new Date().toISOString().split("T")[0]
  );
  const [endDate, setEndDate] = useState(
    new Date(Date.now() + 86400000).toISOString().split("T")[0]
  );
  const [isExecuting, setIsExecuting] = useState(false);
  const [executeSuccess, setExecuteSuccess] = useState(null);

  const fetchRuns = async () => {
    try {
      const data = await planningService.getPlanningRuns();
      const runs = Array.isArray(data) ? data : data?.data || [];
      setPlanningRuns(runs);
      if (runs.length > 0) {
        // Assume first or last is the latest, let's sort by createdAt if available, else just pick last
        const latestId = runs[0].planningRunId;
        if (latestId) {
          const result = await planningService.getPlanningResult(latestId);
          setLatestRun(result.data || result);
        } else {
          setLatestRun(runs[0]);
        }
      }
    } catch (error) {
      console.error("Failed to fetch planning runs:", error);
    }
  };

  useEffect(() => {
    fetchRuns();
  }, []);

  
  const handleCancelTask = async (taskId) => {
    try {
      await api.post(`/maintenance/tasks/${taskId}/cancel`, { reason: "Cancelled by Admin" });
      fetchRuns(); // refresh
    } catch (e) {
      console.error(e);
      alert("Failed to cancel task: " + (e.response?.data?.message || e.message));
    }
  };

  const handleRunPlanning = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    setExecuteSuccess(null);
    try {
      const isoStart = new Date(startDate).toISOString();
      const isoEnd = new Date(endDate).toISOString();
      
      // Check if there are validated tasks in this date block
      const tasksResponse = await maintenanceService.getTasks({
        status: "VALIDATED",
        dueFrom: isoStart,
        dueTo: isoEnd,
        limit: 1
      });
      
      const hasTasks = tasksResponse?.data?.items?.length > 0;
      
      if (!hasTasks) {
        setErrorMsg("There is no maintenance task right now inside that particular date block.");
        setIsLoading(false);
        return;
      }

      const result = await planningService.runPlanning(isoStart, isoEnd);
      if (result.planningRunId || result.data?.planningRunId) {
        const id = result.planningRunId || result.data?.planningRunId;
        const fullResult = await planningService.getPlanningResult(id);
        setLatestRun(fullResult.data || fullResult);
      } else {
        setLatestRun(result.data || result);
      }
      fetchRuns(); // Refresh list
    } catch (error) {
      setErrorMsg(error.response?.data?.message || "Planning orchestration failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const [executingBlock, setExecutingBlock] = useState(null);
  const [executedBlocks, setExecutedBlocks] = useState([]);

  const handleExecuteBlock = async (blockId) => {
    if (!latestRun?.planningRunId) return;
    setExecutingBlock(blockId);
    setErrorMsg(null);
    setExecuteSuccess(null);
    try {
      await planningService.executeRun(latestRun.planningRunId, blockId);
      setExecuteSuccess("Block successfully executed and sent to department interfaces.");
      setExecutedBlocks(prev => [...prev, blockId]);
      fetchRuns(); // Refresh state
    } catch (error) {
      setErrorMsg(error.response?.data?.message || "Execution failed.");
    } finally {
      setExecutingBlock(null);
    }
  };

  const isAdminOrController = user?.role === "ADMIN" || user?.role === "CONTROLLER";

  // Destructure latest run metrics if available
  const kpis = latestRun?.kpis || {};
  const summary = latestRun?.summary || {};
  const status = latestRun?.status || "NO_DATA";
  const unscheduled = latestRun?.unscheduledTasks || [];
  const scheduledCount = summary.scheduledMaintenanceTasks ?? 0;
  
  const isSuccess = status === "SUCCESS" || status === "OPTIMAL";
  const isInfeasible = status === "NO_FEASIBLE_SOLUTION";

  return (
    <SideBarLayout departmentName="RAIL SETU">
      <div className="w-full max-w-[1600px] mx-auto flex flex-col gap-6">
        {/* Page Title */}
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 mb-2">
          <div>
            <h2 className="text-3xl md:text-[32px] font-bold text-text-primary tracking-tight">
              Operations Intelligence Dashboard
            </h2>
            <p className="text-[#2563EB] mt-1">
              Real-time telemetry and AI CP-SAT planning insights.
            </p>
          </div>
          <div className="text-[#2563EB] font-mono text-[13px] font-medium">
            Last run ID:{" "}
            <span className="text-primary font-medium">{latestRun?.planningRunId || latestRun?.runId || "None"}</span>
          </div>
        </div>

        

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        {executeSuccess && (
          <Alert className="bg-emerald-50 border-emerald-500 text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            <AlertTitle>Success</AlertTitle>
            <AlertDescription>{executeSuccess}</AlertDescription>
          </Alert>
        )}

        {/* Planning Control Widget (Admins only) */}
        {isAdminOrController && (
          <Card className="p-4 shadow-sm border border-outline-variant/50 flex flex-col md:flex-row gap-4 items-end bg-surface-container-lowest">
            <div className="flex flex-col gap-1.5 flex-1">
              <Label>Planning Start Date</Label>
              <Input 
                type="date" 
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="font-mono"
              />
            </div>
            <div className="flex flex-col gap-1.5 flex-1">
              <Label>Planning End Date</Label>
              <Input 
                type="date" 
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="font-mono"
              />
            </div>
            <Button 
              onClick={handleRunPlanning} 
              disabled={isLoading || isExecuting}
              className="font-bold tracking-wider px-6 bg-[#2563EB] hover:bg-[#1D4ED8]"
            >
              {isLoading ? (
                <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> RUNNING CP-SAT...</>
              ) : (
                <><Play className="mr-2 h-4 w-4 fill-current" /> RUN PLANNING</>
              )}
            </Button>
          </Card>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
          <Card className="border-l-4 border-l-primary shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                SCHEDULED TASKS
              </span>
              <div className="bg-primary/10 p-1.5 rounded-lg">
                <CheckCircle2 className="h-5 w-5 text-primary" />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">{scheduledCount}</div>
          </Card>

          <Card className={`border-l-4 ${unscheduled.length > 0 ? 'border-l-critical' : 'border-l-success'} shadow-ambient h-32 flex flex-col justify-between p-6`}>
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                UNSCHEDULED / CONFLICT
              </span>
              <div className={unscheduled.length > 0 ? "bg-error-container p-1.5 rounded-lg" : "bg-success/10 p-1.5 rounded-lg"}>
                <AlertTriangle className={`h-5 w-5 ${unscheduled.length > 0 ? 'text-critical' : 'text-success'}`} />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">{unscheduled.length}</div>
          </Card>

          <Card className="border-l-4 border-l-success shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                TASK COVERAGE
              </span>
              <div className="bg-success/10 p-1.5 rounded-lg">
                <TrendingUp className="h-5 w-5 text-success" />
              </div>
            </div>
            <div className="flex items-baseline gap-2">
              <div className="text-3xl font-bold text-text-primary">{kpis.taskCoveragePct || 0}%</div>
            </div>
          </Card>

          <Card className="border-l-4 border-l-[#2563EB] shadow-ambient h-32 flex flex-col justify-between p-6">
            <div className="flex justify-between items-start">
              <span className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                TOTAL BLOCK TIME
              </span>
              <div className="bg-[#2563EB]/30 p-1.5 rounded-lg">
                <Clock className="h-5 w-5 text-[#2563EB]" />
              </div>
            </div>
            <div className="text-3xl font-bold text-text-primary">
              {kpis.totalBlockMinutes || 0}{" "}
              <span className="text-lg text-[#2563EB] font-medium">
                min
              </span>
            </div>
          </Card>
        </div>

        {/* AI Planner & Corridor */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2 shadow-ambient flex flex-col p-0 overflow-hidden min-h-[300px]">
            <div className="p-5 border-b border-subtle flex justify-between items-center ">
              <div className="flex items-center gap-3">
                <Sparkles className="h-5 w-5 text-primary" />
                <h3 className="text-xl font-semibold text-text-primary">
                  AI Integrated Railway Planner
                </h3>
              </div>
              {status === "NO_DATA" ? (
                <Badge variant="outline" className="flex items-center gap-1.5 px-3 py-1 bg-surface-container">
                  <span className="text-[12px] font-semibold tracking-wider">AWAITING RUN</span>
                </Badge>
              ) : isSuccess ? (
                <Badge className="flex items-center gap-1.5 px-3 py-1 bg-success hover:bg-success/90">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span className="text-[12px] font-semibold tracking-wider">
                    STATUS: SUCCESS
                  </span>
                </Badge>
              ) : isInfeasible ? (
                <Badge variant="destructive" className="flex items-center gap-1.5 px-3 py-1">
                  <XCircle className="h-3.5 w-3.5" />
                  <span className="text-[12px] font-semibold tracking-wider">
                    STATUS: INFEASIBLE
                  </span>
                </Badge>
              ) : (
                <Badge variant="outline" className="flex items-center gap-1.5 px-3 py-1">
                  <span className="text-[12px] font-semibold tracking-wider">
                    STATUS: {status}
                  </span>
                </Badge>
              )}
            </div>
            <div className="p-6 flex-1 flex flex-col gap-6 ">
              {unscheduled.length > 0 ? (
                <>
                  <h4 className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                    UNSCHEDULED TASKS CAUSING CONFLICT
                  </h4>
                  <div className="flex flex-col gap-2 mb-2">
                    {unscheduled.map((item) => (
                      <div key={item.maintenanceTask?.taskId || Math.random()} className="bg-surface-container p-3 rounded-lg border border-subtle">
                        <Badge variant="secondary" className="mb-2 font-mono text-[13px] flex w-fit items-center gap-2">
                          <span className="w-2 h-2 rounded-full bg-critical"></span>
                          {item.maintenanceTask?.taskId || 'Unknown Task'}
                        </Badge>
                        <p className="text-sm font-semibold text-critical mb-1">{item.reasonCode}</p>
                        <p className="text-sm text-text-primary">{item.message}</p>
                      </div>
                    ))}
                  </div>

                  <div className="bg-primary/5 rounded-xl border border-primary/20 p-4 relative overflow-hidden">
                    <h4 className="text-[12px] font-semibold tracking-wider text-primary mb-2 flex items-center gap-1">
                      <Lightbulb className="h-4 w-4" />
                      AI RECOMMENDATION
                    </h4>
                    <p className="text-sm text-text-primary mb-4 leading-relaxed relative z-10">
                      The CP-SAT optimizer could not fit {unscheduled.length} task(s) into the requested block time constraints.
                      Consider relaxing early start / late finish boundaries or splitting the tasks.
                    </p>
                  </div>
                </>
              ) : isSuccess && scheduledCount > 0 ? (
                <div className="flex flex-col h-full overflow-y-auto pr-2 custom-scrollbar">
                  <div className="bg-success/5 rounded-xl border border-success/20 p-6 flex flex-col items-center justify-center text-center mb-6 shrink-0">
                    <CheckCircle2 className="h-12 w-12 text-success mb-4" />
                    <h3 className="text-lg font-semibold text-text-primary">All Tasks Successfully Scheduled</h3>
                    <p className="text-on-surface-variant mt-2 max-w-md">
                      The optimizer found a valid timetable for {scheduledCount} tasks within the network constraints, yielding a task coverage of {kpis.taskCoveragePct}%.
                    </p>
                  </div>
                  {latestRun?.recommendedBlocks?.length > 0 && (
                    <div className="flex flex-col gap-4">
                      <div className="flex justify-between items-center">
                        <h4 className="text-[12px] font-semibold tracking-wider text-[#2563EB]">RECOMMENDED BLOCKS</h4>
                      </div>
                      
                      {latestRun.recommendedBlocks.map(block => (
                        <div key={block.blockId} className="bg-surface-container p-4 rounded-lg border border-subtle">
                          <div className="flex justify-between items-center mb-3">
                            <span className="font-semibold text-primary">{block.section?.name || 'Section'}</span>
                            <div className="flex items-center gap-2">
                              <Badge variant="outline">{block.durationMin} mins</Badge>
                              {isAdminOrController && (
                                <Button 
                                  onClick={() => handleExecuteBlock(block.blockId)}
                                  size="sm"
                                  disabled={executingBlock === block.blockId || executedBlocks.includes(block.blockId) || !latestRun?.planningRunId}
                                  className="bg-emerald-600 hover:bg-emerald-700 font-bold text-xs h-7 px-3"
                                >
                                  {executingBlock === block.blockId ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Play className="h-3 w-3 mr-1" />}
                                  {executedBlocks.includes(block.blockId) ? "EXECUTED" : "EXECUTE"}
                                </Button>
                              )}
                            </div>
                          </div>
                          <div className="text-sm text-on-surface-variant mb-3 font-mono">
                            {new Date(block.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} - {new Date(block.endTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                          </div>
                          <div className="flex flex-col gap-2">
                            <h5 className="text-[11px] font-semibold text-text-primary tracking-wider">TASKS INCLUDED:</h5>
                            {block.maintenanceTasks?.map(t => (
                                <div key={t.taskId} className="text-xs px-3 py-2 bg-background rounded-md text-text-primary border border-subtle shadow-sm flex flex-col">
                                  <span className="font-mono text-[#2563EB] mb-1">{t.taskId}</span>
                                  <span>{t.workType}</span>
                                </div>
                            ))}
                          </div>
                          {block.resourceAssignments?.length > 0 && (
                            <div className="flex flex-col gap-2 mt-4">
                              <h5 className="text-[11px] font-semibold text-text-primary tracking-wider">ASSIGNED RESOURCES:</h5>
                              {block.resourceAssignments.map(r => (
                                  <div key={r.resource?.resourceId} className="text-xs px-3 py-1.5 bg-background rounded-md text-text-primary border border-subtle flex items-center justify-between">
                                    <span>{r.resource?.name || r.resource?.resourceId}</span>
                                    <Badge variant="secondary" className="text-[10px] uppercase">{r.role}</Badge>
                                  </div>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center text-center h-full text-on-surface-variant opacity-70">
                  <Sparkles className="h-10 w-10 mb-4" />
                  <p>Run the CP-SAT Planner to view results.</p>
                </div>
              )}
            </div>
          </Card>

          <Card className="shadow-ambient p-6 flex flex-col h-full justify-between">
            <div className="flex items-center gap-2 mb-6">
              <Route className="h-5 w-5 text-[#2563EB]" />
              <h3 className="text-xl font-semibold text-text-primary">
                Planner Efficiency
              </h3>
            </div>
            <div className="flex-1 flex flex-col justify-center items-center py-4">
              <div className="relative w-32 h-32 flex items-center justify-center rounded-full border-8 border-surface-container-high mb-4">
                <div className="text-center">
                  <div className="text-3xl font-bold text-text-primary">
                    {kpis.taskCoveragePct || "0.0"}
                  </div>
                  <div className="text-[12px] font-semibold tracking-wider text-[#2563EB]">
                    SCORE
                  </div>
                </div>
              </div>
              <div className="w-full p-3 rounded-lg flex justify-between items-center mt-auto border border-subtle">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">Tasks Scheduled</span>
                </div>
                <span className={`text-sm font-medium flex items-center gap-1 ${scheduledCount > 0 ? 'text-success' : 'text-on-surface-variant'}`}>
                  {scheduledCount}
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
