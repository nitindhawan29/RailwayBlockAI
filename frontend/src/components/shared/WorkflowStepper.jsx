import React from "react";
import { Check } from "lucide-react";

export const WorkflowStepper = ({ steps = [], currentStep = 1 }) => {
  return (
    <div className="flex justify-between items-center relative max-w-4xl mx-auto">
      {/* Connecting Line Background */}
      <div className="absolute left-10 right-10 top-1/2 h-0.5 bg-outline-variant/40 -z-10 -translate-y-1/2"></div>
      {/* Connecting Line Progress (Animated) */}
      <div
        className="absolute left-10 top-1/2 h-0.5 bg-secondary-container -z-10 -translate-y-1/2 transition-all duration-700 ease-in-out"
        style={{
          width: `${
            steps.length > 1
              ? (Math.min(currentStep - 1, steps.length - 1) / (steps.length - 1)) * 100
              : 0
          }%`,
        }}
      ></div>

      {steps.map((step, idx) => {
        const stepNum = idx + 1;
        const isActive = currentStep >= stepNum;
        const IconComponent = step.icon;

        return (
          <div
            key={idx}
            className={`flex flex-col items-center gap-2 transition-all duration-500 ${
              isActive ? "opacity-100" : "opacity-40 grayscale"
            }`}
          >
            <div
              className={`w-10 h-10 rounded-full border-2 flex items-center justify-center ${
                isActive
                  ? "border-secondary-container bg-secondary-container/10 text-secondary-container"
                  : "border-outline-variant bg-surface text-outline"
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
            <span className="text-[10px] font-bold text-on-surface uppercase tracking-wider">
              {step.title}
            </span>
          </div>
        );
      })}
    </div>
  );
};

export default WorkflowStepper;
