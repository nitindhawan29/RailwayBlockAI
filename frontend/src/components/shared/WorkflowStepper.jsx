import React from "react";
import { Check } from "lucide-react";

export const WorkflowStepper = ({ steps = [], currentStep = 1 }) => {
  return (
    <div className="flex items-start relative w-full max-w-4xl mx-auto">
      {steps.map((step, idx) => {
        const stepNum = idx + 1;
        const isActive = currentStep >= stepNum;
        const IconComponent = step.icon;

        return (
          <div
            key={idx}
            className={`flex-1 flex flex-col items-center gap-2 transition-all duration-500 relative ${
              isActive ? "opacity-100" : "opacity-40 grayscale"
            }`}
          >
            {/* Background Line to next step */}
            {idx < steps.length - 1 && (
              <div className="absolute top-5 left-1/2 w-full h-0.5 bg-outline-variant/40 -z-10"></div>
            )}
            {/* Active Line to next step */}
            {idx < steps.length - 1 && (
              <div
                className="absolute top-5 left-1/2 h-0.5 bg-[#3B82F6] -z-10 transition-all duration-700"
                style={{ width: currentStep > stepNum ? "100%" : "0%" }}
              ></div>
            )}

            <div
              className={`w-10 h-10 rounded-full border-2 flex items-center justify-center bg-white ${
                isActive
                  ? "border-[#3B82F6] bg-[#3B82F6]/10 text-[#3B82F6]"
                  : "border-slate-300 text-slate-400"
              }`}
            >
              {IconComponent ? (
                <IconComponent className="h-4 w-4" />
              ) : isActive && currentStep > stepNum ? (
                <Check className="h-4 w-4" />
              ) : (
                stepNum
              )}
            </div>
            <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider text-center px-1">
              {step.title}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export default WorkflowStepper;
