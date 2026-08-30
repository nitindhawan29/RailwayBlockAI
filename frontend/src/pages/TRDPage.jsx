import React, { useState } from "react";
import SidebarLayout from "../components/layout/SidebarLayout";
import { submitMaintenanceTask } from "../services/api";

const TRDPage = () => {
  // 1. State for TRD Form Data
  const [formData, setFormData] = useState({
    assetId: "",
    sectionId: "",
    workType: "OHE Adjustment",
    defectSeverity: "CRITICAL", // Routine -> LOW, Urgent -> HIGH, Critical -> CRITICAL
    dueDate: "",
    requestedDurationMin: "",
    requestedCrewSize: "",
    powerBlockRequired: true,
    towerWagonRequired: false,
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

    // Build the exact JSON payload expected by the backend for TDMS data
    const payload = {
      assetId: formData.assetId,
      sectionId: formData.sectionId,
      workType: formData.workType,
      defectSeverity: formData.defectSeverity,
      dueDate: formData.dueDate,
      earliestStart: formData.dueDate
        ? new Date(`${formData.dueDate}T00:00:00Z`).toISOString()
        : new Date().toISOString(),
      latestFinish: formData.dueDate
        ? new Date(`${formData.dueDate}T23:59:59Z`).toISOString()
        : new Date().toISOString(),
      requestedDurationMin: parseInt(formData.requestedDurationMin, 10) || 0,
      requestedCrewSize: parseInt(formData.requestedCrewSize, 10) || 0,
      powerBlockRequired: formData.powerBlockRequired, // TRD Specific field
      towerWagonRequired: formData.towerWagonRequired, // TRD Specific field
      remarks: formData.remarks,
    };

    try {
      await submitMaintenanceTask(payload);
      setStatusMsg({
        type: "success",
        text: "TRD Task successfully sent to AI Optimization Pipeline!",
      });

      // Reset form on success
      setFormData({ ...formData, assetId: "", sectionId: "", remarks: "" });
    } catch (error) {
      setStatusMsg({
        type: "error",
        text: "Failed to submit TRD task. Ensure backend is running.",
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <SidebarLayout departmentName="TRD DEPARTMENT">
      {/* 
        LAYOUT FIX: 
        We use w-full and flex-col to wrap the page, then use CSS Grid (grid-cols-12) 
        so the columns stretch dynamically when the sidebar collapses! 
      */}
      <div className="w-full flex flex-col gap-6">
        {/* Header section */}
        <div className="mb-[16px] md:mb-[32px]">
          <h2 className="text-3xl md:text-4xl text-primary font-bold tracking-tight uppercase">
            TRD MAINTENANCE CONTROL
          </h2>
          <p className="text-lg text-on-surface-variant mt-2 flex items-center gap-2">
            <span className="material-symbols-outlined text-secondary text-sm">
              electric_bolt
            </span>
            Traction Distribution and OHE Maintenance Management
          </p>
        </div>

        {/* Grid Layout: Form takes 8 columns, Summary takes 4 columns */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Left Column: Form Area (Span 8) */}
          <div className="xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-[0px_4px_12px_rgba(77,38,38,0.05)] border border-surface-container-highest p-6 md:p-8 transition-all hover:shadow-[0px_8px_24px_rgba(77,38,38,0.08)]">
            {statusMsg && (
              <div
                className={`p-4 mb-6 rounded-lg font-bold text-sm ${statusMsg.type === "success" ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}
              >
                {statusMsg.text}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-8">
              {/* Asset Identification */}
              <div>
                <h3 className="text-xl font-semibold text-on-surface mb-4 border-b border-surface-container pb-2">
                  Asset Identification
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="assetId"
                    >
                      Asset ID
                    </label>
                    <input
                      name="assetId"
                      value={formData.assetId}
                      onChange={handleChange}
                      required
                      className="border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none transition-colors font-mono text-[13px]"
                      id="assetId"
                      placeholder="e.g. TRD-M-4029"
                      type="text"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="sectionId"
                    >
                      Section ID
                    </label>
                    <input
                      name="sectionId"
                      value={formData.sectionId}
                      onChange={handleChange}
                      required
                      className="border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none transition-colors font-mono text-[13px]"
                      id="sectionId"
                      placeholder="e.g. SEC-NW-B12"
                      type="text"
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
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="workType"
                    >
                      Work Type
                    </label>
                    <div className="relative">
                      <select
                        name="workType"
                        value={formData.workType}
                        onChange={handleChange}
                        required
                        className="w-full appearance-none border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none transition-colors text-[14px] pr-10"
                        id="workType"
                      >
                        <option value="OHE Adjustment">OHE Adjustment</option>
                        <option value="OHE Inspection">OHE Inspection</option>
                        <option value="Insulator Replacement">
                          Insulator Replacement
                        </option>
                        <option value="Contact Wire Splicing">
                          Contact Wire Splicing
                        </option>
                        <option value="Emergency Breakdown">
                          Emergency Breakdown
                        </option>
                      </select>
                      <span className="material-symbols-outlined absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-outline-variant">
                        expand_more
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <label className="text-xs font-medium text-on-surface-variant uppercase tracking-wider mb-1">
                      Defect Severity
                    </label>
                    <div className="flex gap-4 items-center h-[42px]">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          name="severity"
                          type="radio"
                          className="text-secondary focus:ring-secondary"
                          checked={formData.defectSeverity === "LOW"}
                          onChange={() => handleSeverityChange("LOW")}
                        />
                        <span className="text-[14px] text-on-surface">
                          Routine
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          name="severity"
                          type="radio"
                          className="text-secondary-container focus:ring-secondary-container"
                          checked={formData.defectSeverity === "HIGH"}
                          onChange={() => handleSeverityChange("HIGH")}
                        />
                        <span className="text-[14px] text-on-surface">
                          Urgent
                        </span>
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          name="severity"
                          type="radio"
                          className="text-error focus:ring-error"
                          checked={formData.defectSeverity === "CRITICAL"}
                          onChange={() => handleSeverityChange("CRITICAL")}
                        />
                        <span className="text-[14px] text-error font-medium">
                          Critical
                        </span>
                      </label>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="dueDate"
                    >
                      Proposed Date
                    </label>
                    <input
                      name="dueDate"
                      value={formData.dueDate}
                      onChange={handleChange}
                      required
                      className="border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none font-mono text-[13px]"
                      id="dueDate"
                      type="date"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="requestedDurationMin"
                    >
                      Duration (mins)
                    </label>
                    <input
                      name="requestedDurationMin"
                      value={formData.requestedDurationMin}
                      onChange={handleChange}
                      required
                      className="border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none font-mono text-[13px]"
                      id="requestedDurationMin"
                      placeholder="120"
                      type="number"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                      htmlFor="requestedCrewSize"
                    >
                      Crew Size
                    </label>
                    <input
                      name="requestedCrewSize"
                      value={formData.requestedCrewSize}
                      onChange={handleChange}
                      required
                      className="border border-outline-variant rounded bg-surface px-4 py-2.5 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none font-mono text-[13px]"
                      id="requestedCrewSize"
                      placeholder="4"
                      type="number"
                    />
                  </div>
                </div>
              </div>

              {/* TRD Specific Toggles */}
              <div className="bg-surface-container-low rounded-lg p-6 border border-surface-container-high">
                <h3 className="text-lg font-semibold text-primary mb-4 flex items-center gap-2">
                  <span className="material-symbols-outlined">gavel</span>{" "}
                  Operational Prerequisites
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="flex items-center justify-between p-4 bg-surface-container-lowest rounded-md border border-outline-variant/50">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-on-surface uppercase tracking-wide">
                        Power Block Required
                      </span>
                      <span className="text-[12px] text-on-surface-variant">
                        Mandatory for high-voltage zones
                      </span>
                    </div>
                    <div className="relative inline-block w-12 mr-2 align-middle select-none transition duration-200 ease-in">
                      <input
                        name="powerBlockRequired"
                        checked={formData.powerBlockRequired}
                        onChange={handleChange}
                        type="checkbox"
                        id="power_block"
                        className="toggle-checkbox absolute block w-6 h-6 rounded-full bg-white border-4 border-surface-dim appearance-none cursor-pointer z-10 top-0 bottom-0 m-auto transition-all duration-200"
                      />
                      <label
                        htmlFor="power_block"
                        className="toggle-label block overflow-hidden h-6 rounded-full bg-surface-dim cursor-pointer transition-colors duration-200"
                      ></label>
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-4 bg-surface-container-lowest rounded-md border border-outline-variant/50">
                    <div className="flex flex-col">
                      <span className="text-xs font-bold text-on-surface uppercase tracking-wide">
                        Tower Wagon Required
                      </span>
                      <span className="text-[12px] text-on-surface-variant">
                        For overhead line access
                      </span>
                    </div>
                    <div className="relative inline-block w-12 mr-2 align-middle select-none transition duration-200 ease-in">
                      <input
                        name="towerWagonRequired"
                        checked={formData.towerWagonRequired}
                        onChange={handleChange}
                        type="checkbox"
                        id="tower_wagon"
                        className="toggle-checkbox absolute block w-6 h-6 rounded-full bg-white border-4 border-surface-dim appearance-none cursor-pointer z-10 top-0 bottom-0 m-auto transition-all duration-200"
                      />
                      <label
                        htmlFor="tower_wagon"
                        className="toggle-label block overflow-hidden h-6 rounded-full bg-surface-dim cursor-pointer transition-colors duration-200"
                      ></label>
                    </div>
                  </div>
                </div>
              </div>

              {/* Remarks */}
              <div className="flex flex-col gap-1">
                <label
                  className="text-xs font-medium text-on-surface-variant uppercase tracking-wider"
                  htmlFor="remarks"
                >
                  Remarks / Special Instructions
                </label>
                <textarea
                  name="remarks"
                  value={formData.remarks}
                  onChange={handleChange}
                  className="border border-outline-variant rounded bg-surface px-4 py-3 text-on-surface focus:border-secondary focus:ring-2 focus:ring-secondary outline-none resize-none text-[14px]"
                  id="remarks"
                  placeholder="Enter any specific localized constraints or safety protocols..."
                  rows="3"
                ></textarea>
              </div>
            </form>
          </div>

          {/* Right Sidebar (Col span 4) */}
          <div className="xl:col-span-4 flex flex-col gap-6 shrink-0">
            {/* Dynamic Summary Card */}
            <div className="bg-surface-container-lowest rounded-xl shadow-[0px_4px_12px_rgba(77,38,38,0.05)] border border-surface-container-highest p-6 flex flex-col h-full">
              <div className="flex items-center justify-between mb-6 pb-4 border-b border-surface-container">
                <h3 className="text-lg font-semibold text-primary">
                  TRD Request Summary
                </h3>
                <span className="material-symbols-outlined text-outline">
                  summarize
                </span>
              </div>
              <div className="flex-1 flex flex-col gap-4">
                <div className="flex justify-between items-center py-2 border-b border-surface-container-low border-dashed">
                  <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    Est. Impact
                  </span>
                  <span
                    className={`font-mono text-[13px] font-medium ${formData.defectSeverity === "CRITICAL" ? "text-error" : formData.defectSeverity === "HIGH" ? "text-secondary-container" : "text-on-surface"}`}
                  >
                    {formData.defectSeverity}
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-surface-container-low border-dashed">
                  <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    Resource Load
                  </span>
                  <span className="font-mono text-[13px] font-medium text-on-surface">
                    {formData.requestedCrewSize || 0} PAX /{" "}
                    {formData.requestedDurationMin || 0} MIN
                  </span>
                </div>
                <div className="flex justify-between items-center py-2 border-b border-surface-container-low border-dashed">
                  <span className="text-xs font-medium text-on-surface-variant uppercase tracking-wider">
                    Power Block
                  </span>
                  <span
                    className={`text-xs font-bold uppercase tracking-wider px-2 py-1 rounded ${formData.powerBlockRequired ? "text-secondary-container bg-secondary-fixed" : "text-outline bg-surface-dim"}`}
                  >
                    {formData.powerBlockRequired ? "Requested" : "Not Required"}
                  </span>
                </div>
              </div>

              <div className="mt-8">
                <button
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                  className={`w-full py-4 rounded-lg text-xs uppercase tracking-widest font-bold shadow-md hover:shadow-lg transition-all duration-200 flex items-center justify-center gap-2 ${isSubmitting ? "bg-outline text-white cursor-not-allowed" : "bg-secondary text-on-secondary hover:-translate-y-0.5 hover:bg-orange-800"}`}
                >
                  {isSubmitting ? "SUBMITTING..." : "SUBMIT TRD TASK"}
                  <span className="material-symbols-outlined text-sm">
                    {isSubmitting ? "hourglass_empty" : "send"}
                  </span>
                </button>
              </div>
            </div>

            {/* AI Flow Widget */}
            <div className="bg-primary-container rounded-xl shadow-[0px_12px_32px_rgba(77,38,38,0.12)] p-6 relative overflow-hidden text-white mt-auto">
              <div className="absolute -right-10 -top-10 w-32 h-32 bg-secondary/10 rounded-full blur-2xl"></div>
              <h3 className="text-xs text-secondary-fixed-dim uppercase tracking-widest mb-6 flex items-center gap-2 font-medium">
                <span className="material-symbols-outlined text-[16px]">
                  memory
                </span>{" "}
                System Processing Flow
              </h3>

              <div className="flex flex-col gap-0 relative">
                <div className="absolute left-[11px] top-4 bottom-4 w-[2px] bg-white/20 z-0"></div>

                <div className="flex gap-4 items-start relative z-10 mb-6">
                  <div className="w-6 h-6 rounded-full bg-secondary-container flex items-center justify-center shrink-0 shadow-[0_0_10px_rgba(252,130,12,0.5)]">
                    <div className="w-2 h-2 rounded-full bg-surface-container-lowest"></div>
                  </div>
                  <div className="pt-1">
                    <p className="font-mono text-[13px] text-secondary-fixed font-bold leading-none">
                      TDMS DATA READY
                    </p>
                    <p className="text-[10px] font-medium text-white/50 mt-1 tracking-wider">
                      Awaiting form submission
                    </p>
                  </div>
                </div>

                <div className="flex gap-4 items-start relative z-10 opacity-50">
                  <div className="w-6 h-6 rounded-full bg-surface-dim flex items-center justify-center shrink-0 border border-white/50"></div>
                  <div className="pt-1">
                    <p className="font-mono text-[13px] text-white font-medium leading-none">
                      BACKEND & AI ROUTING
                    </p>
                    <p className="text-[10px] font-medium text-white/50 mt-1 tracking-wider">
                      Ready for priority analysis
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </SidebarLayout>
  );
};

export default TRDPage;
