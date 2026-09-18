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
      // Admin/Controller see all, Dept user sees their own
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
                <div key={task.taskId} className="border p-4 rounded-lg flex justify-between items-center">
                  <div>
                    <p className="font-bold">{task.workType}</p>
                    <p className="text-sm">Asset ID: {task.assetDbId} | Department: {task.department}</p>
                    <p className="text-sm">Due: {new Date(task.dueDate).toLocaleDateString()}</p>
                    <Badge variant="outline" className="mt-2">{task.status}</Badge>
                  </div>
                  
                  {isAdminOrController && task.status === "PENDING" && (
                    <Button onClick={() => handleValidate(task.id)}>
                      <CheckCircle2 className="mr-2 h-4 w-4" /> VALIDATE
                    </Button>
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

