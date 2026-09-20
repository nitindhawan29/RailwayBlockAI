import React, { useState, useEffect } from "react";
import SideBarLayout from "@/components/layout/SideBarLayout";
import { submitMaintenanceTask } from "@/services/api";
import { masterDataService } from "@/services/masterDataService";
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
  const [assets, setAssets] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);

  // 1. State for S&T Form Data
  const [formData, setFormData] = useState({
    assetId: "",
    workType: "",
    defectSeverity: "MEDIUM",
    dueDate: "", 
    earlyStart: "",
    lateFinish: "",
    requestedDurationMin: "",
    requestedCrewSize: "",
    disconnectionRequired: false,
    remarks: "",
  });

  // 2. UI Feedback State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // Fetch Assets
  useEffect(() => {
    const fetchAssets = async () => {
      try {
        const data = await masterDataService.getAssets();
        setAssets(Array.isArray(data) ? data : data?.data || []);
      } catch (error) {
        console.error("Failed to load assets", error);
      } finally {
        setIsLoadingAssets(false);
      }
    };
    fetchAssets();
  }, []);

  // 3. Handlers
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleAssetChange = (selectedAsset) => {
    setFormData((prev) => ({ ...prev, assetId: selectedAsset }));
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

    const dueDateIso = formData.dueDate
      ? new Date(`${formData.dueDate}T23:59:59`).toISOString()
      : new Date().toISOString();
      
    const earliestStartIso = formData.dueDate && formData.earlyStart
      ? new Date(`${formData.dueDate}T${formData.earlyStart}`).toISOString()
      : new Date().toISOString();
      
    const latestFinishIso = formData.dueDate && formData.lateFinish
      ? new Date(`${formData.dueDate}T${formData.lateFinish}`).toISOString()
      : new Date().toISOString();

    if (new Date(earliestStartIso) >= new Date(latestFinishIso)) {
      setStatusMsg({ type: "error", text: "Earliest Start must be before Latest Finish." });
      setIsSubmitting(false);
      return;
    }

    if (new Date(latestFinishIso) > new Date(dueDateIso)) {
      setStatusMsg({ type: "error", text: "Latest Finish cannot be after Due Date." });
      setIsSubmitting(false);
      return;
    }

    // Build the exact JSON payload expected by the backend for SMMS data
    const payload = {
      assetId: formData.assetId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: dueDateIso,
      earliestStart: earliestStartIso,
      latestFinish: latestFinishIso,
      requestedDurationMin: parseInt(formData.requestedDurationMin, 10) || 0,
      requestedCrewSize: parseInt(formData.requestedCrewSize, 10) || 0,
      disconnectionRequired: formData.disconnectionRequired, // S&T Specific field
      trafficBlockRequired: true, // S&T rule from user requirements
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);
      setStatusMsg({
        type: "success",
        text: "Maintenance task created successfully. Awaiting validation/planning.",
      });

      // Reset form on success
      setFormData({
        ...formData,
        assetId: "",
        remarks: "",
        workType: "",
      });
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: error.response?.data?.message || "Failed to submit S&T task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAssetObj = assets.find(a => String(a.assetId ?? a.id) === formData.assetId);

  const stSummaryItems = [
    { label: "Asset", value: selectedAssetObj ? selectedAssetObj.name || selectedAssetObj.id : formData.assetId || "--", className: "font-mono font-bold" },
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
      className: formData.disconnectionRequired ? "text-error font-bold" : "text-[#2563EB] font-medium",
    },
  ];

  const stPipelineSteps = [
    { step: "Step 1", title: "SMMS DATA SUBMITTED", subtitle: "Awaiting form completion.", status: "active" },
    { step: "Step 2", title: "BACKEND VALIDATION", subtitle: "Syntax & payload check.", status: "pending" },
    { step: "Step 3", title: "AWAITING PLANNING", subtitle: "Ready for orchestration.", status: "pending" },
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
              <RadioTower className="h-5 w-5 text-[#2563EB]" />
              Signalling and Telecommunication Maintenance Management
            </p>
          </div>

          <Card className="shadow-md p-4 md:p-6 transition-all hover:shadow-lg border-outline-variant ">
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
              <div className="grid grid-cols-1 gap-4">
                {/* Asset ID */}
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="assetId">Asset</Label>
                  <Select value={formData.assetId} onValueChange={handleAssetChange} disabled={isLoadingAssets}>
                    <SelectTrigger id="assetId">
                      <SelectValue placeholder={isLoadingAssets ? "Loading assets..." : "Search & Select Asset..."} />
                    </SelectTrigger>
                    <SelectContent>
                      {assets.map((asset) => (
                        <SelectItem key={asset.assetId ?? asset.id} value={String(asset.assetId ?? asset.id)}>
                          {asset.name || asset.id || asset.assetId}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t border-outline-variant/30">
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="dueDate">Due Date</Label>
                  <Input
                    id="dueDate"
                    type="date"
                    name="dueDate"
                    value={formData.dueDate}
                    onChange={handleChange}
                    required
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="earlyStart">Earliest Start</Label>
                  <Input
                    id="earlyStart"
                    type="time"
                    name="earlyStart"
                    value={formData.earlyStart}
                    onChange={handleChange}
                    required
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="lateFinish">Latest Finish</Label>
                  <Input
                    id="lateFinish"
                    type="time"
                    name="lateFinish"
                    value={formData.lateFinish}
                    onChange={handleChange}
                    required
                    className="font-mono"
                  />
                </div>
              </div>

              {/* Logistics */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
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
              <div className="flex items-center justify-between p-4 rounded-lg -low border border-outline-variant">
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
