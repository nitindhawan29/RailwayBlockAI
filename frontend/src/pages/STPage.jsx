import React, { useState } from "react";
import SidebarLayout from "../components/layout/SidebarLayout";
import { submitMaintenanceTask } from "../services/api";

const STPage = () => {
  // 1. State for S&T Form Data
  const [formData, setFormData] = useState({
    assetId: "",
    sectionId: "",
    workType: "",
    defectSeverity: "MEDIUM", // Maps to MED, HIGH, CRITICAL in the UI
    dueDate: "", // Maps to Start Date/Time
    requestedDurationMin: "",
    requestedCrewSize: "",
    disconnectionRequired: false,
    remarks: "",
  });

  // 2. UI Feedback State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMsg, setStatusMsg] = useState(null);

  // 3. Handlers
  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSeverityChange = (severity) => {
    setFormData((prev) => ({ ...prev, defectSeverity: severity }));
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

  return (
    <SidebarLayout departmentName="S&T DEPARTMENT">
      <div className="flex flex-col xl:flex-row gap-6 w-full">
        {/* Left Column: Form Area */}
        <div className="flex-1 flex flex-col gap-6">
          {/* Header section */}
          <div className="mb-[16px] md:mb-[32px]">
            <h2 className="text-2xl md:text-4xl text-on-surface font-bold tracking-tight uppercase">
              S&T MAINTENANCE CONTROL
            </h2>
            <p className="text-xl text-on-surface-variant mt-2 flex items-center gap-2">
              <span className="material-symbols-outlined text-secondary text-sm">
                settings_input_antenna
              </span>
              Signalling and Telecommunication Maintenance Management
            </p>
          </div>

          <div className="bg-surface-container-lowest rounded-xl shadow-[0px_4px_12px_rgba(77,38,38,0.05)] border border-outline-variant p-4 md:p-6 transition-all hover:shadow-[0px_8px_24px_rgba(77,38,38,0.08)]">
            {statusMsg && (
              <div
                className={`p-4 mb-6 rounded-lg font-bold text-sm ${statusMsg.type === "success" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}
              >
                {statusMsg.text}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Asset ID */}
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="assetId"
                  >
                    Asset ID
                  </label>
                  <input
                    name="assetId"
                    value={formData.assetId}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none transition-colors font-mono text-sm"
                    id="assetId"
                    placeholder="e.g. SIG-N-442"
                    type="text"
                  />
                </div>
                {/* Section ID */}
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="sectionId"
                  >
                    Section ID
                  </label>
                  <input
                    name="sectionId"
                    value={formData.sectionId}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none transition-colors font-mono text-sm"
                    id="sectionId"
                    placeholder="e.g. SEC-A-12"
                    type="text"
                  />
                </div>
              </div>

              {/* Work Type & Severity */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="workType"
                  >
                    Work Type
                  </label>
                  <select
                    name="workType"
                    value={formData.workType}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none transition-colors appearance-none text-sm"
                    id="workType"
                  >
                    <option disabled value="">
                      Select S&T Work Type
                    </option>
                    <option value="Signal Maintenance">
                      Signal Maintenance
                    </option>
                    <option value="Point Machine Maintenance">
                      Point Machine Maintenance
                    </option>
                    <option value="Track Circuit Repair">
                      Track Circuit Repair
                    </option>
                    <option value="Level Crossing Inspection">
                      Level Crossing Inspection
                    </option>
                  </select>
                </div>

                <div className="flex flex-col gap-1">
                  <label className="text-xs font-medium text-on-surface-variant uppercase mb-1">
                    Defect Severity
                  </label>
                  <div className="flex gap-2">
                    <label className="flex-1 cursor-pointer">
                      <input
                        name="severity"
                        type="radio"
                        className="peer sr-only"
                        checked={formData.defectSeverity === "CRITICAL"}
                        onChange={() => handleSeverityChange("CRITICAL")}
                      />
                      <div className="text-center py-2 px-1 rounded border border-outline-variant peer-checked:bg-error-container peer-checked:text-on-error-container peer-checked:border-error peer-checked:font-bold transition-all text-xs font-medium">
                        CRITICAL
                      </div>
                    </label>
                    <label className="flex-1 cursor-pointer">
                      <input
                        name="severity"
                        type="radio"
                        className="peer sr-only"
                        checked={formData.defectSeverity === "HIGH"}
                        onChange={() => handleSeverityChange("HIGH")}
                      />
                      <div className="text-center py-2 px-1 rounded border border-outline-variant peer-checked:bg-secondary-fixed peer-checked:text-on-secondary-fixed peer-checked:border-secondary peer-checked:font-bold transition-all text-xs font-medium">
                        HIGH
                      </div>
                    </label>
                    <label className="flex-1 cursor-pointer">
                      <input
                        name="severity"
                        type="radio"
                        className="peer sr-only"
                        checked={formData.defectSeverity === "MEDIUM"}
                        onChange={() => handleSeverityChange("MEDIUM")}
                      />
                      <div className="text-center py-2 px-1 rounded border border-outline-variant peer-checked:bg-surface-container-high peer-checked:text-on-surface peer-checked:border-outline transition-all text-xs font-medium">
                        MED
                      </div>
                    </label>
                  </div>
                </div>
              </div>

              {/* Timing */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="dueDate"
                  >
                    Start Date/Time
                  </label>
                  <input
                    name="dueDate"
                    value={formData.dueDate}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none font-mono text-sm"
                    id="dueDate"
                    type="datetime-local"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="requestedDurationMin"
                  >
                    Duration (mins)
                  </label>
                  <input
                    name="requestedDurationMin"
                    value={formData.requestedDurationMin}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none font-mono text-sm"
                    id="requestedDurationMin"
                    placeholder="120"
                    type="number"
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    className="text-xs font-medium text-on-surface-variant uppercase"
                    htmlFor="requestedCrewSize"
                  >
                    Crew Size
                  </label>
                  <input
                    name="requestedCrewSize"
                    value={formData.requestedCrewSize}
                    onChange={handleChange}
                    required
                    className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none font-mono text-sm"
                    id="requestedCrewSize"
                    placeholder="4"
                    type="number"
                  />
                </div>
              </div>

              {/* S&T Specific Toggle */}
              <div className="flex items-center justify-between p-4 bg-surface-container-low rounded-lg border border-outline-variant/50">
                <div>
                  <h4 className="text-lg font-semibold text-on-surface">
                    Disconnection Required
                  </h4>
                  <p className="text-xs font-medium text-on-surface-variant mt-1">
                    Isolate signaling asset from block system during work.
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    name="disconnectionRequired"
                    checked={formData.disconnectionRequired}
                    onChange={handleChange}
                    type="checkbox"
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-surface-variant peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-secondary-container"></div>
                  <span className="ml-3 text-xs uppercase font-bold text-on-surface">
                    Yes / No
                  </span>
                </label>
              </div>

              {/* Remarks */}
              <div className="flex flex-col gap-1">
                <label
                  className="text-xs font-medium text-on-surface-variant uppercase"
                  htmlFor="remarks"
                >
                  Remarks
                </label>
                <textarea
                  name="remarks"
                  value={formData.remarks}
                  onChange={handleChange}
                  className="border border-outline-variant rounded bg-transparent px-3 py-2 text-on-surface focus:border-secondary-container focus:ring-1 focus:ring-secondary-container outline-none resize-none text-sm"
                  id="remarks"
                  placeholder="Provide any additional operational context..."
                  rows="3"
                ></textarea>
              </div>
            </form>
          </div>
        </div>

        {/* Right Sidebar (Col span 4) */}
        <div className="w-full xl:w-[380px] flex flex-col gap-4 shrink-0">
          {/* Dynamic Summary Card */}
          <div className="bg-surface-container-highest rounded-xl p-6 border border-outline-variant/50 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-32 h-32 bg-primary-container opacity-5 rounded-bl-full pointer-events-none"></div>
            <h3 className="text-xl font-semibold text-on-surface border-b border-outline-variant/30 pb-3 mb-4">
              Request Summary
            </h3>
            <div className="space-y-3 text-sm">
              <div className="flex justify-between items-center">
                <span className="text-on-surface-variant">Asset:</span>
                <span className="font-mono font-bold text-on-surface">
                  {formData.assetId || "--"}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-on-surface-variant">Type:</span>
                <span className="text-on-surface font-medium text-right max-w-[150px] truncate">
                  {formData.workType || "--"}
                </span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-on-surface-variant">Severity:</span>
                <span
                  className={`font-medium ${formData.defectSeverity === "CRITICAL" ? "text-error" : formData.defectSeverity === "HIGH" ? "text-secondary-container" : "text-on-surface"}`}
                >
                  {formData.defectSeverity}
                </span>
              </div>
              <div className="flex justify-between text-secondary font-medium">
                <span>Disconnection:</span>
                <span
                  className={formData.disconnectionRequired ? "text-error" : ""}
                >
                  {formData.disconnectionRequired ? "REQUIRED" : "Pending"}
                </span>
              </div>
            </div>
          </div>

          <button
            onClick={handleSubmit}
            disabled={isSubmitting}
            className={`w-full text-on-secondary-container hover:bg-secondary transition-colors duration-200 rounded-lg px-8 py-4 shadow-md text-xs uppercase tracking-wider font-bold flex items-center justify-center gap-2 ${isSubmitting ? "bg-outline text-white" : "bg-secondary-container text-white"}`}
          >
            <span className="material-symbols-outlined">
              {isSubmitting ? "hourglass_empty" : "send"}
            </span>
            {isSubmitting ? "SUBMITTING..." : "SUBMIT S&T MAINTENANCE TASK"}
          </button>

          {/* AI Processing Pipeline */}
          <div className="bg-primary-container text-on-primary-container rounded-xl p-6 shadow-sm flex-1 mt-2">
            <h3 className="text-xl font-semibold text-surface-bright mb-6 flex items-center gap-2">
              <span className="material-symbols-outlined text-tertiary-fixed-dim">
                memory
              </span>
              System Flow
            </h3>
            <div className="relative pl-6 border-l-2 border-outline-variant/20 space-y-8 text-xs font-medium">
              <div className="relative">
                <div className="absolute -left-[31px] top-0 w-4 h-4 rounded-full bg-outline-variant flex items-center justify-center ring-4 ring-primary-container"></div>
                <div className="text-surface-bright/50 uppercase tracking-widest mb-1">
                  Step 1
                </div>
                <div className="text-surface-bright font-bold">
                  SMMS DATA SUBMITTED
                </div>
                <div className="text-on-primary-container/70 text-[10px] mt-1">
                  Awaiting form completion.
                </div>
              </div>

              <div className="relative">
                <div className="absolute -left-[31px] top-0 w-4 h-4 rounded-full bg-surface-container-highest/20 flex items-center justify-center ring-4 ring-primary-container border border-outline-variant/30"></div>
                <div className="text-surface-bright/50 uppercase tracking-widest mb-1">
                  Step 2
                </div>
                <div className="text-surface-bright opacity-50">
                  BACKEND VALIDATION
                </div>
              </div>

              <div className="relative">
                <div className="absolute -left-[31px] top-0 w-4 h-4 rounded-full bg-surface-container-highest/20 flex items-center justify-center ring-4 ring-primary-container border border-outline-variant/30"></div>
                <div className="text-tertiary-fixed-dim/50 uppercase tracking-widest mb-1 flex items-center gap-1">
                  <span className="material-symbols-outlined text-[14px]">
                    auto_awesome
                  </span>{" "}
                  AI Module
                </div>
                <div className="text-surface-bright opacity-50">
                  AI FAILURE RISK
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
};

export default STPage;
