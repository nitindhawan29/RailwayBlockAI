import React, { useState, useEffect } from "react";
import SideBarLayout from "@/components/layout/SideBarLayout";
import { maintenanceService } from "@/services/maintenanceService";
import { useAuth } from "@/auth/AuthContext";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CheckCircle2, AlertCircle } from "lucide-react";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";

const InboxPage = () => {
  const { user } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState(null);

  const fetchTasks = async () => {
    try {
      setLoading(true);
      const data = await maintenanceService.getTasks({ limit: 50, sortBy: "createdAt", sortOrder: "desc" });
      const items = data?.data?.items || data?.items || (Array.isArray(data?.data) ? data.data : (Array.isArray(data) ? data : []));
      setTasks(items);
    } catch (err) {
      setErrorMsg("Failed to load tasks");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, []);

  const handleValidate = async (id) => {
    try {
      await maintenanceService.validateTask(id, {});
      fetchTasks();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || "Failed to validate task");
    }
  };

  const isAdminOrController = user?.role === "ADMIN" || user?.role === "CONTROLLER";

  const formatTime = (dateStr) => {
    if (!dateStr) return "";
    return new Date(dateStr).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <SideBarLayout departmentName="INBOX">
      <div className="w-full max-w-[1600px] mx-auto flex flex-col gap-6">
        <div className="mb-2">
          <h2 className="text-3xl font-bold tracking-tight">Maintenance Tasks Inbox</h2>
        </div>

        {errorMsg && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertTitle>Error</AlertTitle>
            <AlertDescription>{errorMsg}</AlertDescription>
          </Alert>
        )}

        <Card className="p-6">
          {loading ? (
            <p>Loading...</p>
          ) : tasks.length === 0 ? (
            <p>No tasks found.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {tasks.map(task => (
                <div key={task.taskId} className="border p-4 rounded-lg flex flex-col gap-4 relative shadow-sm hover:shadow-md transition-shadow">
                  <div className="flex justify-between items-start">
                    <div>
                      <h3 className="text-xl font-bold text-slate-800">{task.workType}</h3>
                      <p className="text-sm text-slate-500 font-medium">Asset: {task.asset?.name || task.asset?.assetId} | Dept: {task.department}</p>
                      <div className="flex items-center gap-2 mt-2">
                          <Badge variant="outline" className={`${task.status === 'CANCELLED' ? 'border-red-500 text-red-600 bg-red-50' : 'bg-slate-50'}`}>
                            {task.status}
                          </Badge>
                          {task.status === "CANCELLED" && task.cancellationReason && (
                            <Badge variant="outline" className="border-red-500 text-red-600 bg-red-50">
                              {task.cancellationReason}
                            </Badge>
                          )}
                        </div>
                    </div>
                    {isAdminOrController && task.status === "PENDING" && (
                      <Button onClick={() => handleValidate(task.id)} className="bg-blue-600 hover:bg-blue-700">
                        <CheckCircle2 className="mr-2 h-4 w-4" /> VALIDATE
                      </Button>
                    )}
                  </div>
                  
                  <div className="grid grid-cols-2 md:grid-cols-5 gap-4 bg-slate-50 p-4 rounded-md text-sm border">
                    <div>
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Due Date</p>
                      <p className="font-medium text-slate-700">{task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'N/A'}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Severity</p>
                      <p className="font-medium text-slate-700">{task.defectSeverity}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Timeframe</p>
                      <p className="font-medium text-slate-700">{formatTime(task.earliestStart)} to {formatTime(task.latestFinish)}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Logistics</p>
                      <p className="font-medium text-slate-700">{task.requestedDurationMin}m / {task.requestedCrewSize || 0} Crew</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Machine Req</p>
                      <p className="font-medium text-slate-700">{task.machineRequired ? 'YES' : 'NO'}</p>
                    </div>
                    <div className="col-span-2 md:col-span-5 mt-2">
                      <p className="font-semibold text-slate-500 mb-1 tracking-wide text-xs uppercase">Remarks / Safety Notes</p>
                      <p className="bg-white p-3 border rounded text-slate-600 min-h-[3rem] text-sm">{task.remarks || 'None'}</p>
                    </div>
                  </div>

                  {task.status === 'EXECUTED' && task.plannedBlockTasks?.length > 0 && (
                    <div className="mt-2 bg-emerald-50 p-4 border border-emerald-200 rounded-lg">
                      <h4 className="font-bold text-emerald-800 mb-3 flex items-center"><CheckCircle2 className="mr-2 h-5 w-5" /> Execution Result</h4>
                      {task.plannedBlockTasks.slice(0, 1).map((pbt, idx) => (
                        <div key={idx} className="text-sm text-emerald-900 bg-emerald-100/50 p-3 rounded">
                          <p className="mb-1"><strong className="text-emerald-950">Scheduled Block:</strong> {new Date(pbt.plannedBlock.startTime).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })} - {new Date(pbt.plannedBlock.endTime).toLocaleTimeString([], { timeStyle: 'short' })} ({pbt.plannedBlock.durationMin} mins)</p>
                          {pbt.plannedBlock.resourceAssignments?.length > 0 && (
                            <p>
                              <strong className="text-emerald-950">Assigned Resources:</strong> {pbt.plannedBlock.resourceAssignments.map(ra => ra.resource?.name).join(', ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </SideBarLayout>
  );
};
export default InboxPage;

