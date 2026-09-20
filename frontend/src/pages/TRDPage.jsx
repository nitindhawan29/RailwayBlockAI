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
  Zap, 
  Send, 
  Loader2, 
  CheckCircle2, 
  AlertCircle 
} from "lucide-react";

const TRDPage = () => {
  const [assets, setAssets] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);

  // 1. Form State for TRD (Traction Distribution)
  const [formData, setFormData] = useState({
    assetId: "",
    workType: "",
    defectSeverity: "LOW",
    dueDate: "", 
    earlyStart: "",
    lateFinish: "",
    requestedDurationMin: "",
    requestedCrewSize: "",
    powerBlockRequired: true,
    towerWagonRequired: false,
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

  const handlePowerBlockChange = (checked) => {
    setFormData((prev) => ({ ...prev, powerBlockRequired: checked }));
  };

  const handleTowerWagonChange = (checked) => {
    setFormData((prev) => ({ ...prev, towerWagonRequired: checked }));
  };

  // 4. Backend Submission logic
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

    // Build the exact payload for backend TDMS integration
    const payload = {
      assetId: formData.assetId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: dueDateIso,
      earliestStart: earliestStartIso,
      latestFinish: latestFinishIso,
      requestedDurationMin: parseInt(formData.requestedDurationMin, 10) || 0,
      requestedCrewSize: parseInt(formData.requestedCrewSize, 10) || 0,
      powerBlockRequired: formData.powerBlockRequired,
      towerWagonRequired: formData.towerWagonRequired,
      trafficBlockRequired: true,
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);
      setStatusMsg({
        type: "success",
        text: "Maintenance task created successfully. Awaiting validation/planning.",
      });

      // Reset form
      setFormData({
        ...formData,
        assetId: "",
        remarks: "",
        workType: "",
      });
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: error.response?.data?.message || "Failed to submit TRD task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAssetObj = assets.find(a => String(a.assetId ?? a.id) === formData.assetId);

  const trdSummaryItems = [
    {
      label: "Est. Impact",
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
      label: "Resource Load",
      value: `${formData.requestedCrewSize || 0} PAX / ${formData.requestedDurationMin || 0} MIN`,
      className: "font-mono text-[13px]",
    },
    {
      label: "Power Block",
      value: formData.powerBlockRequired ? "Requested" : "Not Required",
      isBadge: true,
      badgeVariant: formData.powerBlockRequired ? "default" : "outline",
    },
  ];

  const trdPipelineSteps = [
    { step: "Step 1", title: "TDMS DATA READY", subtitle: "Awaiting form submission", status: "active" },
    { step: "Step 2", title: "BACKEND VALIDATION", subtitle: "Syntax & payload check.", status: "pending" },
    { step: "Step 3", title: "AWAITING PLANNING", subtitle: "Ready for orchestration.", status: "pending" },
  ];

  return (
    <SideBarLayout departmentName="TRD DEPARTMENT">
      <div className="flex flex-col gap-6 w-full">
        {/* Header section */}
        <div>
          <h2 className="text-3xl md:text-[32px] font-bold text-on-surface tracking-tight uppercase">
            TRD MAINTENANCE CONTROL
          </h2>
          <p className="text-[16px] text-on-surface-variant mt-1 flex items-center gap-2">
            <Zap className="h-5 w-5 text-[#2563EB]" />
            Traction Distribution Overhead Equipment (OHE) Management
          </p>
        </div>

        {/* Bento Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Main Form (Col span 8) */}
          <Card className="xl:col-span-8 shadow-md p-6 border-surface-container-highest ">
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
              {/* Asset Details */}
              <div>
                <h3 className="text-xl font-semibold text-on-surface mb-4 border-b border-surface-container pb-2">
                  OHE Asset Identification
                </h3>
                <div className="grid grid-cols-1 gap-6">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="assetId">Asset / Mast</Label>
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
              </div>

              {/* Work Specifications */}
              <div>
                <h3 className="text-xl font-semibold text-on-surface mb-4 border-b border-surface-container pb-2">
                  Work Specifications
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="workType">Work Type</Label>
                    <Select value={formData.workType} onValueChange={handleWorkTypeChange}>
                      <SelectTrigger id="workType">
                        <SelectValue placeholder="Select TRD Work Type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="OHE Adjustment">OHE Adjustment</SelectItem>
                        <SelectItem value="OHE Inspection">OHE Inspection</SelectItem>
                        <SelectItem value="Insulator Replacement">
                          Insulator Replacement
                        </SelectItem>
                        <SelectItem value="Contact Wire Splicing">
                          Contact Wire Splicing
                        </SelectItem>
                        <SelectItem value="Emergency Breakdown">
                          Emergency Breakdown
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <SeveritySelector
                    value={formData.defectSeverity}
                    onChange={handleSeverityChange}
                    options={[
                      { key: "LOW", label: "Routine" },
                      { key: "HIGH", label: "Urgent" },
                      { key: "CRITICAL", label: "Critical" },
                    ]}
                  />
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-outline-variant/30">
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mt-6">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="requestedDurationMin">Req. Duration (Mins)</Label>
                    <Input
                      id="requestedDurationMin"
                      type="number"
                      name="requestedDurationMin"
                      value={formData.requestedDurationMin}
                      onChange={handleChange}
                      required
                      placeholder="e.g. 90"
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
                      placeholder="e.g. 5"
                      className="font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Special TRD Toggles */}
              <div>
                <h3 className="text-xl font-semibold text-on-surface mb-4 border-b border-surface-container pb-2">
                  TRD Block Requirements
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex items-center justify-between p-4 rounded-lg -low border border-surface-container-highest">
                    <div className="space-y-0.5">
                      <Label htmlFor="powerBlockRequired" className="font-semibold text-on-surface cursor-pointer">
                        Power Block Required
                      </Label>
                      <p className="text-xs text-on-surface-variant">
                        Isolate 25kV OHE power supply
                      </p>
                    </div>
                    <Switch
                      id="powerBlockRequired"
                      checked={formData.powerBlockRequired}
                      onCheckedChange={handlePowerBlockChange}
                    />
                  </div>

                  <div className="flex items-center justify-between p-4 rounded-lg -low border border-surface-container-highest">
                    <div className="space-y-0.5">
                      <Label htmlFor="towerWagonRequired" className="font-semibold text-on-surface cursor-pointer">
                        Tower Wagon Required
                      </Label>
                      <p className="text-xs text-on-surface-variant">
                        Self-propelled OHE inspection vehicle
                      </p>
                    </div>
                    <Switch
                      id="towerWagonRequired"
                      checked={formData.towerWagonRequired}
                      onCheckedChange={handleTowerWagonChange}
                    />
                  </div>
                </div>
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

          {/* Right Sidebar (Col span 4) */}
          <div className="xl:col-span-4 flex flex-col gap-6 shrink-0">
            <MaintenanceSummary title="TRD Request Summary" items={trdSummaryItems} />

            <div className="mt-2">
              <Button
                onClick={handleSubmit}
                disabled={isSubmitting}
                className="w-full h-14 font-bold text-xs uppercase tracking-widest shadow-md flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    SUBMITTING...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4" />
                    SUBMIT TRD TASK
                  </>
                )}
              </Button>
            </div>

            <ProcessingPipeline title="System Processing Flow" steps={trdPipelineSteps} />
          </div>
        </div>
      </div>
    </SideBarLayout>
  );
};

export default TRDPage;
