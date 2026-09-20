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
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { SeveritySelector } from "@/components/shared/SeveritySelector";
import { WorkflowStepper } from "@/components/shared/WorkflowStepper";
import { CustomTimePicker } from "@/components/shared/CustomTimePicker";
import { 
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

const engineeringSteps = [
  { title: "Form Input", icon: FileText },
  { title: "Task Created", icon: Settings2 },
  { title: "Validation", icon: ShieldCheck },
  { title: "Planning", icon: Brain },
];

const EngineeringPage = () => {
  const [assets, setAssets] = useState([]);
  const [isLoadingAssets, setIsLoadingAssets] = useState(true);

  // 1. Form State
  const [formData, setFormData] = useState({
    assetId: "",
    workType: "Track Tamping",
    defectSeverity: "MEDIUM",
    dueDate: "",
    earlyStart: "",
    lateFinish: "",
    duration: "120",
    crewSize: "4",
    machineReq: true,
    remarks: "",
  });

  // 2. UI & Stepper State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [currentStep, setCurrentStep] = useState(1);

  // Fetch Assets
  useEffect(() => {
    const fetchAssets = async () => {
      try {
        const data = await masterDataService.getAssets();
        // Assume data is an array of asset objects. If it's wrapped, adjust accordingly.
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
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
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

  const handleMachineReqChange = (checked) => {
    setFormData((prev) => ({ ...prev, machineReq: checked }));
  };

  // 4. Backend Integration
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusMsg(null);
    setCurrentStep(1);

    const machineType = formData.machineReq 
      ? (formData.workType.includes("Tamping") ? "TAMPING_MACHINE" 
        : formData.workType.includes("Ballast") ? "BCM" 
        : "BCM") // Fallback to a real machine type in the DB instead of "Maintenance Machine"
      : null;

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

    if (new Date(earliestStartIso) < new Date()) {
      setStatusMsg({ type: "error", text: "Earliest Start cannot be in the past." });
      setIsSubmitting(false);
      return;
    }

    const requestedDurationMin = parseInt(formData.duration, 10) || 0;
    const windowDurationMin = (new Date(latestFinishIso) - new Date(earliestStartIso)) / 60000;
    
    if (windowDurationMin < requestedDurationMin) {
      setStatusMsg({ type: "error", text: "Time window (Earliest Start to Latest Finish) must be at least the requested duration." });
      setIsSubmitting(false);
      return;
    }

    if (new Date(latestFinishIso) > new Date(dueDateIso)) {
      setStatusMsg({ type: "error", text: "Latest Finish cannot be after Due Date." });
      setIsSubmitting(false);
      return;
    }

    const payload = {
      assetId: formData.assetId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: dueDateIso,
      earliestStart: earliestStartIso,
      latestFinish: latestFinishIso,
      requestedDurationMin: parseInt(formData.duration, 10) || 0,
      requestedCrewSize: parseInt(formData.crewSize, 10) || 0,
      machineRequired: machineType,
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);

      setCurrentStep(2); // Task Created
      setStatusMsg({
        type: "success",
        text: "Maintenance task created successfully. Awaiting validation/planning.",
      });
      setFormData({ ...formData, assetId: "", remarks: "" });
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: error.response?.data?.message || "Failed to submit task. Ensure backend is running.",
      });
      setCurrentStep(1);
    } finally {
      setIsSubmitting(false);
    }
  };

  const selectedAssetObj = assets.find(a => String(a.assetId ?? a.id) === formData.assetId);

  return (
    <SideBarLayout departmentName="ENGINEERING">
      <div className="w-full flex flex-col gap-6 shrink-0">
        {/* Page Header */}
        <div className="mb-2">
          <h2 className="text-3xl md:text-[32px] font-bold text-on-surface mb-1 tracking-tight">
            Engineering Maintenance Control
          </h2>
          <p className="text-[16px] text-on-surface-variant">
            Track and Civil Infrastructure Maintenance Management.
          </p>
        </div>

        {/* Bento Layout Grid */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left: Form Card */}
          <Card className="xl:col-span-8 shadow-md p-6 border-outline-variant/30 relative overflow-hidden ">
            {/* Top blue accent bar */}
            <div className="absolute top-0 left-0 w-full h-1 bg-[#3B82F6]"></div>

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

            <form onSubmit={handleSubmit} className="flex flex-col gap-6">
              {/* Row 1: Asset ID */}
              <div className="grid grid-cols-1 gap-6">
                <div className="flex flex-col gap-2">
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

              {/* Row 2: Work Type & Severity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="workType">Work Type</Label>
                  <Select value={formData.workType} onValueChange={handleWorkTypeChange}>
                    <SelectTrigger id="workType">
                      <SelectValue placeholder="Select Work Type" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Track Tamping">Track Tamping</SelectItem>
                      <SelectItem value="Track Renewal">Track Renewal</SelectItem>
                      <SelectItem value="Ballast Cleaning">Ballast Cleaning</SelectItem>
                      <SelectItem value="Rail Grinding">Rail Grinding</SelectItem>
                      <SelectItem value="Switch Inspection">Switch Inspection</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <SeveritySelector
                  value={formData.defectSeverity}
                  onChange={handleSeverityChange}
                  options={[
                    { key: "LOW", label: "LOW" },
                    { key: "MEDIUM", label: "MEDIUM" },
                    { key: "HIGH", label: "HIGH" },
                    { key: "CRITICAL", label: "CRITICAL" },
                  ]}
                />
              </div>

              {/* Row 3: Timings */}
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

              {/* Row 4: Logistics */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="duration">Req. Duration (Mins)</Label>
                  <Input
                    id="duration"
                    type="number"
                    name="duration"
                    value={formData.duration}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 120"
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="crewSize">Req. Crew Size</Label>
                  <Input
                    id="crewSize"
                    type="number"
                    name="crewSize"
                    value={formData.crewSize}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 4"
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2 justify-center pt-6">
                  <div className="flex items-center gap-3">
                    <Switch
                      id="machineReq"
                      checked={formData.machineReq}
                      onCheckedChange={handleMachineReqChange}
                    />
                    <Label htmlFor="machineReq" className="cursor-pointer">
                      Machine Required
                    </Label>
                  </div>
                </div>
              </div>

              {/* Row 5: Remarks */}
              <div className="flex flex-col gap-2">
                <Label htmlFor="remarks">Remarks / Safety Notes</Label>
                <Textarea
                  id="remarks"
                  name="remarks"
                  value={formData.remarks}
                  onChange={handleChange}
                  rows={3}
                  placeholder="Enter special instructions, adjacent track statuses, or known hazards..."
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
                      Submit Engineering Task
                    </>
                  )}
                </Button>
              </div>
            </form>
          </Card>

          {/* Right: Summary Panel */}
          <div className="xl:col-span-4 flex flex-col gap-6">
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
                      {formData.duration || 0}m / {formData.crewSize || 0} Crew
                    </span>
                  </div>
                </div>
                <div className="flex justify-between items-start mt-2">
                  <span className="text-on-surface-variant">Machine Req:</span>
                  <span className="font-medium text-right font-mono">
                    {formData.machineReq ? "YES" : "NO"}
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
          <WorkflowStepper steps={engineeringSteps} currentStep={currentStep} />
        </Card>
      </div>
    </SideBarLayout>
  );
};

export default EngineeringPage;
