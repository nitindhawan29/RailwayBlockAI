import React, { useState, useEffect } from "react";
import SideBarLayout from "@/components/layout/SideBarLayout";
import { submitMaintenanceTask, fetchAssets } from "@/services/api";
import { Card } from "@/components/ui/card";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { SeveritySelector } from "@/components/shared/SeveritySelector";
import { MaintenanceSummary } from "@/components/shared/MaintenanceSummary";
import { ProcessingPipeline } from "@/components/shared/ProcessingPipeline";
import { 
  RadioTower, 
  Send, 
  Loader2, 
  CheckCircle2, 
  AlertCircle 
} from "lucide-react";

const STPage = () => {
  const [availableAssets, setAvailableAssets] = useState([
    { assetId: "ST_SIGNAL_014", name: "Automatic Signal 014", section: { name: "Bhopal - Rani Kamlapati" } },
    { assetId: "ST_POINT_MACHINE_015", name: "Point Machine 015", section: { name: "Bhopal - Rani Kamlapati" } },
  ]);

  // 1. State for S&T Form Data
  const [formData, setFormData] = useState({
    assetId: "ST_SIGNAL_014",
    sectionId: "SEC_BPL_RKMP",
    workType: "Signal Maintenance",
    defectSeverity: "HIGH",
    dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    requestedDurationMin: "90",
    requestedCrewSize: "3",
    disconnectionRequired: true,
    remarks: "Signal interlocking validation and track circuit calibration",
  });

  // 2. UI Feedback State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    fetchAssets({ department: "ST" })
      .then((res) => {
        if (res?.data?.items && res.data.items.length > 0) {
          setAvailableAssets(res.data.items);
          const first = res.data.items[0];
          setFormData((prev) => ({
            ...prev,
            assetId: first.assetId,
            sectionId: first.section?.name || "Bhopal Section",
          }));
        }
      })
      .catch((err) => console.warn("Using fallback ST assets:", err));
  }, []);

  // 3. Handlers
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleWorkTypeChange = (selectedType) => {
    setFormData((prev) => ({ ...prev, workType: selectedType }));
  };

  const handleSeverityChange = (severity) => {
    setFormData((prev) => ({ ...prev, defectSeverity: severity }));
  };

  const handleDisconnectionChange = (checked) => {
    setFormData((prev) => ({ ...prev, disconnectionRequired: checked }));
  };

  // 4. Backend & AI Integration Submit
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusMsg(null);

    // Build the exact JSON payload expected by the backend for SMMS data
    const payload = {
      assetId: formData.assetId,
      sectionId: formData.sectionId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: formData.dueDate, // The backend will parse this
      earliestStart: formData.dueDate
        ? new Date(formData.dueDate).toISOString()
        : new Date().toISOString(),
      latestFinish: formData.dueDate
        ? new Date(
          new Date(formData.dueDate).getTime() +
          formData.requestedDurationMin * 60000,
        ).toISOString()
        : new Date().toISOString(),
      requestedDurationMin: parseInt(formData.requestedDurationMin, 10) || 0,
      requestedCrewSize: parseInt(formData.requestedCrewSize, 10) || 0,
      disconnectionRequired: formData.disconnectionRequired, // S&T Specific field
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);
      setStatusMsg({
        type: "success",
        text: "S&T Task successfully sent to AI Optimization Pipeline!",
      });

      // Reset form on success
      setFormData({
        ...formData,
        assetId: "",
        sectionId: "",
        remarks: "",
        workType: "",
      });
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: "Failed to submit S&T task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const stSummaryItems = [
    { label: "Asset", value: formData.assetId || "--", className: "font-mono font-bold" },
    { label: "Type", value: formData.workType || "--", className: "font-medium text-right max-w-[150px] truncate" },
    {
      label: "Severity",
      value: formData.defectSeverity,
      isBadge: true,
      badgeVariant:
        formData.defectSeverity === "CRITICAL"
          ? "critical"
          : formData.defectSeverity === "HIGH"
          ? "default"
          : "secondary",
    },
    {
      label: "Disconnection",
      value: formData.disconnectionRequired ? "REQUIRED" : "Pending",
      className: formData.disconnectionRequired ? "text-error font-bold" : "text-secondary font-medium",
    },
  ];

  const stPipelineSteps = [
    { step: "Step 1", title: "SMMS DATA SUBMITTED", subtitle: "Awaiting form completion.", status: "active" },
    { step: "Step 2", title: "BACKEND VALIDATION", subtitle: "Syntax & payload check.", status: "pending" },
    { step: "Step 3", title: "AI FAILURE RISK", subtitle: "AI Optimization Pipeline.", isAi: true, status: "pending" },
  ];

  return (
    <SideBarLayout departmentName="S&T DEPARTMENT">
      <div className="flex flex-col xl:flex-row gap-6 w-full">
        {/* Left Column: Form Area */}
        <div className="flex-1 flex flex-col gap-6">
          {/* Header section */}
          <div className="mb-[16px] md:mb-[32px]">
            <h2 className="text-2xl md:text-4xl text-on-surface font-bold tracking-tight uppercase">
              S&T MAINTENANCE CONTROL
            </h2>
            <p className="text-xl text-on-surface-variant mt-2 flex items-center gap-2">
              <RadioTower className="h-5 w-5 text-secondary" />
              Signalling and Telecommunication Maintenance Management
            </p>
          </div>

          <Card className="shadow-md p-4 md:p-6 transition-all hover:shadow-lg border-outline-variant bg-surface-container-lowest">
            {statusMsg && (
              <Alert
                variant={statusMsg.type === "success" ? "success" : "destructive"}
                className="mb-6"
              >
                {statusMsg.type === "success" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <AlertCircle className="h-4 w-4" />
                )}
                <AlertTitle>
                  {statusMsg.type === "success" ? "Success" : "Error"}
                </AlertTitle>
                <AlertDescription>{statusMsg.text}</AlertDescription>
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Asset ID */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="assetId">Asset ID</Label>
                  <Input
                    id="assetId"
                    name="assetId"
                    value={formData.assetId}
                    onChange={handleChange}
                    required
                    placeholder="e.g. SIG-N-442"
                    className="font-mono"
                  />
                </div>
                {/* Section ID */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="sectionId">Section ID</Label>
                  <Input
                    id="sectionId"
                    name="sectionId"
                    value={formData.sectionId}
                    onChange={handleChange}
                    required
                    placeholder="e.g. SEC-A-12"
                    className="font-mono"
                  />
                </div>
              </div>

              {/* Work Type & Severity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="workType">Work Type</Label>
                  <Select value={formData.workType} onValueChange={handleWorkTypeChange}>
                    <SelectTrigger id="workType">
                      <SelectValue placeholder="Select S&T Work Type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Signal Maintenance">
                        Signal Maintenance
                      </SelectItem>
                      <SelectItem value="Point Machine Maintenance">
                        Point Machine Maintenance
                      </SelectItem>
                      <SelectItem value="Track Circuit Repair">
                        Track Circuit Repair
                      </SelectItem>
                      <SelectItem value="Level Crossing Inspection">
                        Level Crossing Inspection
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <SeveritySelector
                  value={formData.defectSeverity}
                  onChange={handleSeverityChange}
                  options={[
                    { key: "CRITICAL", label: "CRITICAL" },
                    { key: "HIGH", label: "HIGH" },
                    { key: "MEDIUM", label: "MED" },
                  ]}
                />
              </div>

              {/* Timing */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="dueDate">Target Date / Time</Label>
                  <Input
                    id="dueDate"
                    type="datetime-local"
                    name="dueDate"
                    value={formData.dueDate}
                    onChange={handleChange}
                    required
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="requestedDurationMin">Req. Duration (Mins)</Label>
                  <Input
                    id="requestedDurationMin"
                    type="number"
                    name="requestedDurationMin"
                    value={formData.requestedDurationMin}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 60"
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="requestedCrewSize">Req. Crew Size</Label>
                  <Input
                    id="requestedCrewSize"
                    type="number"
                    name="requestedCrewSize"
                    value={formData.requestedCrewSize}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 2"
                    className="font-mono"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="flex items-center justify-between p-4 rounded-lg bg-surface-container-low border border-outline-variant">
                <div className="space-y-0.5">
                  <Label htmlFor="disconnectionRequired" className="font-semibold text-on-surface cursor-pointer">
                    Disconnection Required (S&T Interlocking)
                  </Label>
                  <p className="text-xs text-on-surface-variant">
                    Requires power/signal disconnection approval before block grant
                  </p>
                </div>
                <Switch
                  id="disconnectionRequired"
                  checked={formData.disconnectionRequired}
                  onCheckedChange={handleDisconnectionChange}
                />
              </div>

              {/* Remarks */}
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="remarks">Remarks / Special Instructions</Label>
                <Textarea
                  id="remarks"
                  name="remarks"
                  value={formData.remarks}
                  onChange={handleChange}
                  placeholder="Enter any specific localized constraints or safety protocols..."
                  rows={3}
                />
              </div>
            </form>
          </Card>
        </div>

        {/* Right Column: Dynamic Summary & Flow */}
        <div className="w-full xl:w-80 flex flex-col gap-6 shrink-0">
          <MaintenanceSummary title="Request Summary" items={stSummaryItems} />

          <Button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="w-full h-14 font-bold text-xs uppercase tracking-wider shadow-md flex items-center justify-center gap-2"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                SUBMITTING...
              </>
            ) : (
              <>
                <Send className="h-4 w-4" />
                SUBMIT S&T MAINTENANCE TASK
              </>
            )}
          </Button>

          <ProcessingPipeline title="System Flow" steps={stPipelineSteps} />
        </div>
      </div>
    </SideBarLayout>
  );
};

export default STPage;
