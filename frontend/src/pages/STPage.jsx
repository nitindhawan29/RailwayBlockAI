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
  RadioTower, 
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

const stSteps = [
  { title: "Form Input", icon: FileText },
  { title: "Task Created", icon: Settings2 },
  { title: "Validation", icon: ShieldCheck },
  { title: "Planning", icon: Brain },
];

const STPage = () => {
  const [assets, setAssets] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);
  const [currentStep, setCurrentStep] = useState(1);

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
      
      setCurrentStep(2); // Task Created
      setStatusMsg({
        type: "success",
        text: "Maintenance task created successfully. Awaiting validation/planning.",
      });

      // Reset form on success
      setFormData({
        ...formData,
        assetId: "",
        remarks: "",
      });
    } catch (error) {
      setCurrentStep(1);
      setStatusMsg({
        type: "error",
        text: error.response?.data?.message || "Failed to submit S&T task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAssetObj = assets.find(a => String(a.assetId ?? a.id) === formData.assetId);

  return (
    <SideBarLayout departmentName="S&T DEPARTMENT">
      <div className="flex flex-col gap-6 w-full shrink-0">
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

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <Card className="xl:col-span-8 shadow-md p-6 transition-all border-outline-variant relative overflow-hidden">
              <div className="absolute top-0 left-0 w-full h-1 bg-[#2563EB]"></div>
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
                      Submit S&T Task
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Card>

          {/* Right Column: Dynamic Summary */}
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
                  <span className="text-on-surface-variant">Disconnection:</span>
                  <span className={`font-medium text-right font-mono ${formData.disconnectionRequired ? 'text-error' : ''}`}>
                    {formData.disconnectionRequired ? "REQUIRED" : "NO"}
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
          <WorkflowStepper steps={stSteps} currentStep={currentStep} />
        </Card>
      </div>
    </SideBarLayout>
  );
};

export default STPage;
