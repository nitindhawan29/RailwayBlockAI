import React, { useState } from "react";
import SidebarLayout from "../components/layout/SidebarLayout";
import { submitMaintenanceTask } from "../services/api";

const sectionMap = {
  "TRK-1049-A": "SEC-ALPHA-NW",
  "SWT-992-B": "SEC-JUNCTION-02",
  "BRG-400-X": "SEC-BRIDGE-MAIN",
};

const EngineeringPage = () => {
  // 1. Form State
  const [formData, setFormData] = useState({
    assetId: "",
    sectionId: "",
    workType: "Track Tamping",
    defectSeverity: "MEDIUM", // LOW, MEDIUM, HIGH, CRITICAL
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

  // 3. Handlers
  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleAssetChange = (e) => {
    const selectedAsset = e.target.value;
    setFormData((prev) => ({
      ...prev,
      assetId: selectedAsset,
      sectionId: sectionMap[selectedAsset] || "Awaiting Asset Selection...",
    }));
  };

  const handleSeverityChange = (severity) => {
    setFormData((prev) => ({ ...prev, defectSeverity: severity }));
  };

  const toggleMachineReq = () => {
    setFormData((prev) => ({ ...prev, machineReq: !prev.machineReq }));
  };

  // 4. Backend Integration & Animated Submission
  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSubmitting(true);
    setStatusMsg(null);
    setCurrentStep(1);

    // Build the AI/Backend payload exactly as required
    const payload = {
      assetId: formData.assetId,
      sectionId: formData.sectionId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: formData.dueDate,
      earliestStart:
        formData.dueDate && formData.earlyStart
          ? new Date(`${formData.dueDate}T${formData.earlyStart}`).toISOString()
          : new Date().toISOString(),
      latestFinish:
        formData.dueDate && formData.lateFinish
          ? new Date(`${formData.dueDate}T${formData.lateFinish}`).toISOString()
          : new Date().toISOString(),
      requestedDurationMin: parseInt(formData.duration, 10) || 0,
      requestedCrewSize: parseInt(formData.crewSize, 10) || 0,
      machineRequired: formData.machineReq,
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
    <SidebarLayout departmentName="ENGINEERING">
      {/* WRAPPER FIX: This div forces the layout into a vertical column, preventing the squished row effect */}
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
          <div className="xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-md p-6 border border-outline-variant/30 relative overflow-hidden">
            {/* Top orange accent bar */}
            <div className="absolute top-0 left-0 w-full h-1 bg-secondary-container"></div>

            {statusMsg && (
              <div
                className={`p-4 mb-6 rounded-lg font-bold text-sm ${statusMsg.type === "success" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}
              >
                {statusMsg.text}
              </div>
            )}

            <form onSubmit={handleSubmit} className="flex flex-col gap-6">
              {/* Row 1: Asset ID */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Asset ID
                  </label>
                  <div className="relative">
                    <select
                      name="assetId"
                      value={formData.assetId}
                      onChange={handleAssetChange}
                      required
                      className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all appearance-none pr-10"
                    >
                      <option disabled value="">
                        Search & Select Asset...
                      </option>
                      <option value="TRK-1049-A">
                        TRK-1049-A (Mainline Alpha)
                      </option>
                      <option value="SWT-992-B">
                        SWT-992-B (Switch Junction B)
                      </option>
                      <option value="BRG-400-X">
                        BRG-400-X (Steel Truss Bridge)
                      </option>
                    </select>
                    <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Section ID (Auto-filled)
                  </label>
                  <input
                    type="text"
                    name="sectionId"
                    value={formData.sectionId}
                    readOnly
                    placeholder="Awaiting Asset Selection..."
                    className="w-full border border-outline-variant/50 rounded bg-surface-container-low px-3 py-2 text-sm text-on-surface-variant cursor-not-allowed outline-none"
                  />
                </div>
              </div>

              {/* Row 2: Work Type & Severity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Work Type
                  </label>
                  <div className="relative">
                    <select
                      name="workType"
                      value={formData.workType}
                      onChange={handleChange}
                      required
                      className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all appearance-none pr-10"
                    >
                      <option value="Track Tamping">Track Tamping</option>
                      <option value="Track Renewal">Track Renewal</option>
                      <option value="Ballast Cleaning">Ballast Cleaning</option>
                      <option value="Rail Grinding">Rail Grinding</option>
                      <option value="Switch Inspection">
                        Switch Inspection
                      </option>
                    </select>
                    <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 text-on-surface-variant pointer-events-none">
                      expand_more
                    </span>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Defect Severity
                  </label>
                  <div className="flex gap-2">
                    {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((level) => (
                      <button
                        key={level}
                        type="button"
                        onClick={() => handleSeverityChange(level)}
                        className={`flex-1 py-2 rounded border border-outline-variant text-[12px] font-medium text-center transition-colors 
                        ${
                          formData.defectSeverity === level
                            ? level === "CRITICAL"
                              ? "text-error font-bold border-error"
                              : level === "HIGH"
                                ? "text-secondary font-bold border-secondary"
                                : "bg-surface-container-high border-outline text-on-surface font-bold"
                            : "hover:bg-surface-variant text-on-surface"
                        }`}
                      >
                        {level}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Row 3: Timings */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-4 border-t border-outline-variant/30">
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Due Date
                  </label>
                  <input
                    type="date"
                    name="dueDate"
                    value={formData.dueDate}
                    onChange={handleChange}
                    required
                    className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Earliest Start
                  </label>
                  <input
                    type="time"
                    name="earlyStart"
                    value={formData.earlyStart}
                    onChange={handleChange}
                    required
                    className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Latest Finish
                  </label>
                  <input
                    type="time"
                    name="lateFinish"
                    value={formData.lateFinish}
                    onChange={handleChange}
                    required
                    className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all font-mono"
                  />
                </div>
              </div>

              {/* Row 4: Logistics */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Req. Duration (Mins)
                  </label>
                  <input
                    type="number"
                    name="duration"
                    value={formData.duration}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 120"
                    className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                    Req. Crew Size
                  </label>
                  <input
                    type="number"
                    name="crewSize"
                    value={formData.crewSize}
                    onChange={handleChange}
                    required
                    placeholder="e.g. 4"
                    className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all font-mono"
                  />
                </div>
                <div className="flex flex-col gap-2 justify-center pt-6">
                  <label
                    className="flex items-center gap-3 cursor-pointer group"
                    onClick={toggleMachineReq}
                  >
                    <div className="relative">
                      {/* Orange pill toggle */}
                      <div
                        className={`block w-10 h-6 rounded-full transition-colors ${formData.machineReq ? "bg-secondary-container" : "bg-outline-variant"}`}
                      ></div>
                      <div
                        className={`absolute left-1 top-1 bg-white w-4 h-4 rounded-full transition-transform ${formData.machineReq ? "translate-x-4" : ""}`}
                      ></div>
                    </div>
                    <span className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                      Machine Required
                    </span>
                  </label>
                </div>
              </div>

              {/* Row 5: Remarks */}
              <div className="flex flex-col gap-2">
                <label className="text-[12px] font-medium text-on-surface-variant uppercase tracking-wider">
                  Remarks / Safety Notes
                </label>
                <textarea
                  name="remarks"
                  value={formData.remarks}
                  onChange={handleChange}
                  rows="3"
                  placeholder="Enter special instructions, adjacent track statuses, or known hazards..."
                  className="w-full border border-outline-variant rounded bg-transparent px-3 py-2 text-sm text-on-surface focus:outline-none focus:border-2 focus:border-secondary-container transition-all resize-none"
                ></textarea>
              </div>

              {/* Submit Action */}
              <div className="pt-4 flex justify-end">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className={`font-bold text-xs uppercase tracking-wider py-3 px-8 rounded-lg shadow-sm transition-all flex items-center gap-2 ${isSubmitting ? "bg-outline-variant text-white cursor-wait" : "bg-secondary-container text-on-secondary-container hover:shadow-md hover:bg-[#e07000]"}`}
                >
                  <span className="material-symbols-outlined">
                    {isSubmitting ? "sync" : "send"}
                  </span>
                  {isSubmitting ? "PROCESSING..." : "Submit Engineering Task"}
                </button>
              </div>
            </form>
          </div>

          {/* Right: Summary Panel */}
          <div className="xl:col-span-4 flex flex-col gap-6">
            <div className="bg-surface-container-lowest rounded-xl shadow-md p-6 border border-outline-variant/30 flex-1 flex flex-col">
              <div className="flex items-center gap-3 mb-6 pb-4 border-b border-outline-variant/30">
                <span className="material-symbols-outlined text-secondary">
                  fact_check
                </span>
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
                  <span
                    className={`text-[12px] font-medium px-2 py-1 rounded ${formData.defectSeverity === "CRITICAL" ? "text-error font-bold" : formData.defectSeverity === "HIGH" ? "text-secondary font-bold" : "bg-surface-container-high text-on-surface"}`}
                  >
                    {formData.defectSeverity}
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
              <div className="mt-6 h-32 rounded-lg bg-surface-container-low overflow-hidden relative border border-outline-variant/50">
                <div
                  className="bg-cover bg-center w-full h-full opacity-60"
                  style={{
                    backgroundImage:
                      "url('https://lh3.googleusercontent.com/aida-public/AB6AXuDorMlrrtm-b7JyGsQblBnN54AlXVFi-WWJAWvxrIicAc9jdSTJ9aH1C9PSEN-HQBYiwKjt6sF0MYdRa48qwF2fCRXn9_7TkEnAVevJRT0FICa3jVCFBDeTzSCfIoLnpXOqqsGHGQQFa6tyqQJ1NRe9JAKnggPsFozgZTrL4XKZIn56j5geaZWx_CqBwnoWg7wCWgCrlBCOEIE18OwbLpUJBxHOCjPxKjTsxK3Ot0GC6-EMGlof6-iW')",
                  }}
                ></div>
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="bg-surface/90 px-3 py-1 rounded shadow-sm border border-outline-variant/30 text-[10px] font-mono font-medium text-on-surface-variant">
                    {formData.sectionId || "SEC-GEOLOC-ACTIVE"}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Processing Status Area (Stepper) */}
        <div className="bg-surface-container-lowest rounded-xl shadow-md p-6 border border-outline-variant/30 mt-2 overflow-hidden">
          <div className="flex justify-between items-center relative max-w-4xl mx-auto">
            {/* Connecting Line Background */}
            <div className="absolute left-10 right-10 top-1/2 h-0.5 bg-outline-variant/40 -z-10 -translate-y-1/2"></div>
            {/* Connecting Line Progress (Animated) */}
            <div
              className="absolute left-10 top-1/2 h-0.5 bg-secondary-container -z-10 -translate-y-1/2 transition-all duration-700 ease-in-out"
              style={{ width: `${(currentStep - 1) * 25}%` }}
            ></div>

            {/* Step 1 */}
            <div
              className={`flex flex-col items-center gap-2 transition-all duration-500 ${currentStep >= 1 ? "opacity-100" : "opacity-40 grayscale"}`}
            >
              <div
                className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${currentStep >= 1 ? "border-secondary-container bg-secondary-container/10 text-secondary-container" : "border-outline-variant bg-surface text-outline"}`}
              >
                <span className="material-symbols-outlined text-sm font-bold">
                  draft
                </span>
              </div>
              <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
                Form Input
              </span>
            </div>

            {/* Step 2 */}
            <div
              className={`flex flex-col items-center gap-2 transition-all duration-500 ${currentStep >= 2 ? "opacity-100" : "opacity-40 grayscale"}`}
            >
              <div
                className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${currentStep >= 2 ? "border-secondary-container bg-secondary-container/10 text-secondary-container" : "border-outline-variant bg-surface text-outline"}`}
              >
                <span className="material-symbols-outlined text-sm font-bold">
                  settings_b_roll
                </span>
              </div>
              <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
                Task Created
              </span>
            </div>

            {/* Step 3 */}
            <div
              className={`flex flex-col items-center gap-2 transition-all duration-500 ${currentStep >= 3 ? "opacity-100" : "opacity-40 grayscale"}`}
            >
              <div
                className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${currentStep >= 3 ? "border-secondary-container bg-secondary-container/10 text-secondary-container" : "border-outline-variant bg-surface text-outline"}`}
              >
                <span className="material-symbols-outlined text-sm font-bold">
                  verified
                </span>
              </div>
              <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
                Backend Val.
              </span>
            </div>

            {/* Step 4 */}
            <div
              className={`flex flex-col items-center gap-2 transition-all duration-500 ${currentStep >= 4 ? "opacity-100" : "opacity-40 grayscale"}`}
            >
              <div
                className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${currentStep >= 4 ? "border-secondary-container bg-secondary-container/10 text-secondary-container" : "border-outline-variant bg-surface text-outline"}`}
              >
                <span className="material-symbols-outlined text-sm font-bold">
                  psychology
                </span>
              </div>
              <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
                AI Risk Analysis
              </span>
            </div>

            {/* Step 5 */}
            <div
              className={`flex flex-col items-center gap-2 transition-all duration-500 ${currentStep >= 5 ? "opacity-100" : "opacity-40 grayscale"}`}
            >
              <div
                className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${currentStep >= 5 ? "border-secondary-container bg-secondary-container/10 text-secondary-container" : "border-outline-variant bg-surface text-outline"}`}
              >
                <span className="material-symbols-outlined text-sm font-bold">
                  sort
                </span>
              </div>
              <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
                Priority Calc.
              </span>
            </div>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
};

export default EngineeringPage;
