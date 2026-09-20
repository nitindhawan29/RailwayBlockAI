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
import { Badge } from "@/components/ui/badge";
import { SeveritySelector } from "@/components/shared/SeveritySelector";
import { CustomTimePicker } from "@/components/shared/CustomTimePicker";
import { WorkflowStepper } from "@/components/shared/WorkflowStepper";
import { 
  Zap, 
  Send, 
  Loader2, 
  CheckCircle2, 
  AlertCircle,
  FileCheck,
  FileText,
  Settings2,
  ShieldCheck,
  Brain
} from "lucide-react";

const trdSteps = [
  { title: "Form Input", icon: FileText },
  { title: "Task Created", icon: Settings2 },
  { title: "Validation", icon: ShieldCheck },
  { title: "Planning", icon: Brain },
];

const TRDPage = () => {
  const [assets, setAssets] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);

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
    setCurrentStep(1);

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

      setCurrentStep(2); // Task Created
      setStatusMsg({
        type: "success",
        text: "Maintenance task created successfully. Awaiting validation/planning.",
      });

      // Reset form
      setFormData({
        ...formData,
        assetId: "",
        remarks: "",
      });
    } catch (error) {
      setCurrentStep(1);
      setStatusMsg({
        type: "error",
        text: error.response?.data?.message || "Failed to submit TRD task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAssetObj = assets.find(a => String(a.assetId ?? a.id) === formData.assetId);

  return (
    <SideBarLayout departmentName="TRD DEPARTMENT">
      <div className="flex flex-col gap-6 w-full shrink-0">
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
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="dueDate">Due Date</Label>
                    <Input
                      id="dueDate"
                      type="date"
                      name="dueDate"
                      value={formData.dueDate}
                      onChange={handleChange}
                      required
                      min={new Date(new Date().getTime() - new Date().getTimezoneOffset() * 60000).toISOString().split("T")[0]}
                      className="font-mono"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="earlyStart">Earliest Start</Label>
                    <CustomTimePicker
                      id="earlyStart"
                      value={formData.earlyStart}
                      onChange={(val) => setFormData(prev => ({...prev, earlyStart: val}))}
                      disabled={isSubmitting}
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="lateFinish">Latest Finish</Label>
                    <CustomTimePicker
                      id="lateFinish"
                      value={formData.lateFinish}
                      onChange={(val) => setFormData(prev => ({...prev, lateFinish: val}))}
                      disabled={isSubmitting}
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

              {/* Submit Action */}
              <div className="pt-4 flex justify-end">
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="font-bold text-xs uppercase tracking-wider py-3 px-8 shadow-sm transition-all"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      PROCESSING...
                    </>
                  ) : (
                    <>
                      <Send className="h-4 w-4 mr-2" />
                      Submit TRD Task
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Card>

          {/* Right Sidebar (Col span 4) */}
          <div className="xl:col-span-4 flex flex-col gap-6 shrink-0">
            <Card className="shadow-md p-6 border-slate-200 shrink-0">
              <div className="flex items-center gap-3 mb-6 pb-4 border-b border-slate-200">
                <FileCheck className="h-5 w-5 text-[#2563EB]" />
                <h3 className="text-xl font-semibold text-on-surface">
                  Maintenance Summary
                </h3>
              </div>

              <div className="flex-1 flex flex-col gap-4 text-sm">
                <div className="flex justify-between items-start">
                  <span className="text-on-surface-variant">Asset:</span>
                  <span className="font-mono font-medium text-right">
                    {selectedAssetObj ? selectedAssetObj.name || selectedAssetObj.id : formData.assetId || "Pending..."}
                  </span>
                </div>
                <div className="flex justify-between items-start">
                  <span className="text-on-surface-variant">Work Type:</span>
                  <span className="font-medium text-right text-[#2563EB]">
                    {formData.workType}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-y border-outline-variant/20 my-1">
                  <span className="text-on-surface-variant">Severity:</span>
                  <Badge
                    variant={
                      formData.defectSeverity === "CRITICAL"
                        ? "critical"
                        : formData.defectSeverity === "HIGH"
                        ? "default"
                        : "secondary"
                    }
                  >
                    {formData.defectSeverity}
                  </Badge>
                </div>
                <div className="flex justify-between items-start mt-2">
                  <span className="text-on-surface-variant">Due Date:</span>
                  <span className="font-mono font-medium text-right">
                    {formData.dueDate || "--"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 my-2">
                  <div>
                    <span className="text-on-surface-variant text-[10px] uppercase tracking-wider block mb-1">
                      Timeframe
                    </span>
                    <span className="font-mono block">
                      {formData.earlyStart || "--:--"} to{" "}
                      {formData.lateFinish || "--:--"}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-on-surface-variant text-[10px] uppercase tracking-wider block mb-1">
                      Logistics
                    </span>
                    <span className="font-mono block">
                      {formData.requestedDurationMin || 0}m / {formData.requestedCrewSize || 0} Crew
                    </span>
                  </div>
                </div>
                <div className="flex justify-between items-start mt-2">
                  <span className="text-on-surface-variant">Power Block:</span>
                  <span className="font-medium text-right font-mono">
                    {formData.powerBlockRequired ? "YES" : "NO"}
                  </span>
                </div>
                <div className="flex justify-between items-start mt-1">
                  <span className="text-on-surface-variant">Tower Wagon:</span>
                  <span className="font-medium text-right font-mono">
                    {formData.towerWagonRequired ? "YES" : "NO"}
                  </span>
                </div>
              </div>

              {/* Decorative Map Snippet */}
              <div className="mt-6 h-32 rounded-lg -low overflow-hidden relative border border-outline-variant/50">
                <div
                  className="bg-cover bg-center w-full h-full opacity-60"
                  style={{
                    backgroundImage:
                      "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDorMlrrtm-b7JyGsQblBnN54AlXVFi-WWJAWvxrIicAc9jdSTJ9aH1C9PSEN-HQBYiwKjt6sF0MYdRa48qwF2fCRXn9_7TkEnAVevJRT0FICa3jVCFBDeTzSCfIoLnpXOqqsGHGQQFa6tyqQJ1NRe9JAKnggPsFozgZTrL4XKZIn56j5geaZWx_CqBwnoWg7wCWgCrlBCOEIE18OwbLpUJBxHOCjPxKjTsxK3Ot0GC6-EMGlof6-iW')",
                    filter: "hue-rotate(200deg) saturate(2) brightness(0.9) contrast(1.2)"
                  }}
                ></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Badge variant="outline" className="/90 font-mono">
                    {selectedAssetObj?.sectionId || "SEC-GEOLOC-ACTIVE"}
                  </Badge>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Bottom Processing Status Area (Stepper) */}
        <Card className="shadow-md p-6 border-slate-200 mt-2 overflow-hidden shrink-0">
          <WorkflowStepper steps={trdSteps} currentStep={currentStep} />
        </Card>
      </div>
    </SideBarLayout>
  );
};

export default TRDPage;
