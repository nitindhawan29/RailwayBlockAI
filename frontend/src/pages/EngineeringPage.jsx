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
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { SeveritySelector } from "@/components/shared/SeveritySelector";
import { WorkflowStepper } from "@/components/shared/WorkflowStepper";
import { 
  Send, 
  Loader2, 
  CheckCircle2, 
  AlertCircle, 
  FileCheck, 
  FileText, 
  Settings2, 
  ShieldCheck, 
  Brain, 
  ArrowUpDown 
} from "lucide-react";

const engineeringSteps = [
  { title: "Form Input", icon: FileText },
  { title: "Task Created", icon: Settings2 },
  { title: "Backend Val.", icon: ShieldCheck },
  { title: "AI Risk Analysis", icon: Brain },
  { title: "Priority Calc.", icon: ArrowUpDown },
];

const EngineeringPage = () => {
  const [availableAssets, setAvailableAssets] = useState([
    { assetId: "ENG_TRACK_001", name: "Bhopal Main Line Track", section: { name: "Bhopal - Rani Kamlapati" } },
    { assetId: "ENG_TURNOUT_002", name: "Bhopal Yard Turnout 002", section: { name: "Bhopal - Rani Kamlapati" } },
    { assetId: "ENG_BRIDGE_003", name: "Vidisha Route Bridge 003", section: { name: "Bhopal - Vidisha" } },
  ]);

  // 1. Form State
  const [formData, setFormData] = useState({
    assetId: "ENG_TRACK_001",
    sectionId: "SEC_BPL_RKMP",
    workType: "Track Tamping",
    defectSeverity: "MEDIUM",
    dueDate: new Date(Date.now() + 86400000).toISOString().split("T")[0],
    earlyStart: "01:00",
    lateFinish: "05:00",
    duration: "120",
    crewSize: "4",
    machineReq: true,
    remarks: "Routine high-speed track tamping and alignment maintenance",
  });

  // 2. UI & Stepper State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);
  const [currentStep, setCurrentStep] = useState(1);

  useEffect(() => {
    fetchAssets({ department: "ENGINEERING" })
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
      .catch((err) => console.warn("Using fallback engineering assets:", err));
  }, []);

  // 3. Handlers
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleAssetChange = (selectedAssetId) => {
    const found = availableAssets.find((a) => a.assetId === selectedAssetId);
    setFormData((prev) => ({
      ...prev,
      assetId: selectedAssetId,
      sectionId: found?.section?.name || found?.sectionId || "Bhopal Section",
    }));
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

  // 4. Backend Integration & Animated Submission
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusMsg(null);
    setCurrentStep(1);

    // Build the AI/Backend payload exactly as required
    const targetDateStr = formData.dueDate || "2026-09-02";
    const startTimeStr = formData.earlyStart || "01:00";
    const finishTimeStr = formData.lateFinish || "05:00";

    const earliestStartIso = new Date(`${targetDateStr}T${startTimeStr}:00+05:30`).toISOString();
    const latestFinishIso = new Date(`${targetDateStr}T${finishTimeStr}:00+05:30`).toISOString();
    const dueDateIso = new Date(`${targetDateStr}T23:59:00+05:30`).toISOString();

    const payload = {
      assetId: formData.assetId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: dueDateIso,
      earliestStart: earliestStartIso,
      latestFinish: latestFinishIso,
      requestedDurationMin: parseInt(formData.duration, 10) || 120,
      requestedCrewSize: parseInt(formData.crewSize, 10) || 4,
      machineRequired: formData.machineReq ? "Tamping Machine TM_01" : null,
      remarks: formData.remarks,
    };

    try {
      setCurrentStep(2); // Task Created

      // Call Backend API
      await submitMaintenanceTask(payload);

      // Animate the rest of the steps for visual feedback
      setTimeout(() => setCurrentStep(3), 800); // Backend Val
      setTimeout(() => setCurrentStep(4), 1600); // AI Risk Analysis
      setTimeout(() => {
        setCurrentStep(5); // Priority Calc
        setStatusMsg({
          type: "success",
          text: "Engineering Task Successfully pushed to CP-SAT Optimizer!",
        });
        setIsSubmitting(false);
        setFormData({ ...formData, assetId: "", sectionId: "", remarks: "" });
      }, 2400);
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: "Failed to submit task. Ensure backend is running.",
      });
      setIsSubmitting(false);
      setCurrentStep(1);
    }
  };

  return (
    <SideBarLayout departmentName="ENGINEERING">
      <div className="w-full flex flex-col gap-6">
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
          <Card className="xl:col-span-8 shadow-md p-6 border-outline-variant/30 relative overflow-hidden bg-surface-container-lowest">
            {/* Top orange accent bar */}
            <div className="absolute top-0 left-0 w-full h-1 bg-secondary-container"></div>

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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <Label htmlFor="assetId">Asset ID</Label>
                  <Select value={formData.assetId} onValueChange={handleAssetChange}>
                    <SelectTrigger id="assetId">
                      <SelectValue placeholder="Search & Select Asset..." />
                    </SelectTrigger>
                    <SelectContent>
                      {availableAssets.map((asset) => (
                        <SelectItem key={asset.assetId} value={asset.assetId}>
                          {asset.assetId} - {asset.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor="sectionId">Section ID (Auto-filled)</Label>
                  <Input
                    id="sectionId"
                    type="text"
                    name="sectionId"
                    value={formData.sectionId}
                    readOnly
                    placeholder="Awaiting Asset Selection..."
                    className="bg-surface-container-low cursor-not-allowed text-on-surface-variant border-outline-variant/50"
                  />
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
                    className="font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2">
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
                <div className="flex flex-col gap-2">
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
            <Card className="shadow-md p-6 border-outline-variant/30 flex-1 flex flex-col bg-surface-container-lowest">
              <div className="flex items-center gap-3 mb-6 pb-4 border-b border-outline-variant/30">
                <FileCheck className="h-5 w-5 text-secondary" />
                <h3 className="text-xl font-semibold text-on-surface">
                  Maintenance Summary
                </h3>
              </div>

              <div className="flex-1 flex flex-col gap-4 text-sm">
                <div className="flex justify-between items-start">
                  <span className="text-on-surface-variant">Asset:</span>
                  <span className="font-mono font-medium text-right">
                    {formData.assetId || "Pending..."}
                  </span>
                </div>
                <div className="flex justify-between items-start">
                  <span className="text-on-surface-variant">Section:</span>
                  <span className="font-mono font-medium text-right">
                    {formData.sectionId || "Pending..."}
                  </span>
                </div>
                <div className="flex justify-between items-start">
                  <span className="text-on-surface-variant">Work Type:</span>
                  <span className="font-medium text-right text-secondary">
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
              <div className="mt-6 h-32 rounded-lg bg-surface-container-low overflow-hidden relative border border-outline-variant/50">
                <div
                  className="bg-cover bg-center w-full h-full opacity-60"
                  style={{
                    backgroundImage:
                      "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDorMlrrtm-b7JyGsQblBnN54AlXVFi-WWJAWvxrIicAc9jdSTJ9aH1C9PSEN-HQBYiwKjt6sF0MYdRa48qwF2fCRXn9_7TkEnAVevJRT0FICa3jVCFBDeTzSCfIoLnpXOqqsGHGQQFa6tyqQJ1NRe9JAKnggPsFozgZTrL4XKZIn56j5geaZWx_CqBwnoWg7wCWgCrlBCOEIE18OwbLpUJBxHOCjPxKjTsxK3Ot0GC6-EMGlof6-iW')",
                  }}
                ></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <Badge variant="outline" className="bg-surface/90 font-mono">
                    {formData.sectionId || "SEC-GEOLOC-ACTIVE"}
                  </Badge>
                </div>
              </div>
            </Card>
          </div>
        </div>

        {/* Bottom Processing Status Area (Stepper) */}
        <Card className="shadow-md p-6 border-outline-variant/30 mt-2 overflow-hidden bg-surface-container-lowest">
          <WorkflowStepper steps={engineeringSteps} currentStep={currentStep} />
        </Card>
      </div>
    </SideBarLayout>
  );
};

export default EngineeringPage;
