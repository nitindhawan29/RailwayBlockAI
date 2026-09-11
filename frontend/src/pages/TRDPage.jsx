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
  Zap, 
  Send, 
  Loader2, 
  CheckCircle2, 
  AlertCircle 
} from "lucide-react";

const TRDPage = () => {
  const [availableAssets, setAvailableAssets] = useState([
    { assetId: "TRD_OHE_021", name: "OHE Span 021", section: { name: "Bhopal - Rani Kamlapati" } },
    { assetId: "TRD_INSULATOR_022", name: "Section Insulator 022", section: { name: "Bhopal - Rani Kamlapati" } },
  ]);

  // 1. Form State for TRD (Traction Distribution)
  const [formData, setFormData] = useState({
    assetId: "TRD_OHE_021",
    sectionId: "SEC_BPL_RKMP",
    workType: "OHE Inspection",
    defectSeverity: "HIGH",
    dueDate: new Date(Date.now() + 86400000).toISOString().slice(0, 16),
    requestedDurationMin: "120",
    requestedCrewSize: "4",
    powerBlockRequired: true,
    towerWagonRequired: true,
    remarks: "OHE contact wire height and stagger inspection",
  });

  // 2. UI Feedback State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  useEffect(() => {
    fetchAssets({ department: "TRD" })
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
      .catch((err) => console.warn("Using fallback TRD assets:", err));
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

    // Build the exact payload for backend TDMS integration
    const payload = {
      assetId: formData.assetId,
      sectionId: formData.sectionId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: formData.dueDate,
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
      powerBlockRequired: formData.powerBlockRequired,
      towerWagonRequired: formData.towerWagonRequired,
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);
      setStatusMsg({
        type: "success",
        text: "TRD Task successfully pushed to AI Optimization Pipeline!",
      });

      // Reset form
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
        text: "Failed to submit TRD task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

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
    { step: "Step 2", title: "BACKEND & AI ROUTING", subtitle: "Ready for priority analysis", status: "pending" },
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
            <Zap className="h-5 w-5 text-secondary" />
            Traction Distribution Overhead Equipment (OHE) Management
          </p>
        </div>

        {/* Bento Layout */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Main Form (Col span 8) */}
          <Card className="xl:col-span-8 shadow-md p-6 border-surface-container-highest bg-surface-container-lowest">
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
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="assetId">Asset / Mast ID</Label>
                    <Input
                      id="assetId"
                      name="assetId"
                      value={formData.assetId}
                      onChange={handleChange}
                      required
                      placeholder="e.g. OHE-MST-1042"
                      className="font-mono"
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="sectionId">Section / Sector ID</Label>
                    <Input
                      id="sectionId"
                      name="sectionId"
                      value={formData.sectionId}
                      onChange={handleChange}
                      required
                      placeholder="e.g. SEC-NW-B12"
                      className="font-mono"
                    />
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

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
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
                  <div className="flex items-center justify-between p-4 rounded-lg bg-surface-container-low border border-surface-container-highest">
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

                  <div className="flex items-center justify-between p-4 rounded-lg bg-surface-container-low border border-surface-container-highest">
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
