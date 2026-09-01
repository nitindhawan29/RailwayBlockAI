import React from "react";
import { Card } from "@/components/ui/card";
import { Cpu } from "lucide-react";

export const ProcessingPipeline = ({ title = "System Processing Flow", steps = [] }) => {
  const defaultSteps = [
    {
      step: "Step 1",
      title: "DATA SUBMITTED",
      subtitle: "Awaiting form completion.",
      status: "active",
    },
    {
      step: "Step 2",
      title: "BACKEND VALIDATION",
      subtitle: "Payload syntax & rule check.",
      status: "pending",
    },
    {
      step: "Step 3",
      title: "AI FAILURE RISK MODEL",
      subtitle: "AI Optimization Pipeline.",
      isAi: true,
      status: "pending",
    },
  ];

  const activeSteps = steps.length > 0 ? steps : defaultSteps;

  return (
    <Card className="bg-primary-container text-on-primary-container p-6 shadow-sm flex-1 mt-2 border-none">
      <h3 className="text-xl font-semibold text-surface-bright mb-6 flex items-center gap-2">
        <Cpu className="h-5 w-5 text-secondary-container" />
        {title}
      </h3>
      <div className="relative pl-6 border-l-2 border-outline-variant/20 space-y-8 text-xs font-medium">
        {activeSteps.map((item, idx) => (
          <div key={idx} className="relative">
            <div
              className={`absolute -left-[31px] top-0 w-4 h-4 rounded-full flex items-center justify-center ring-4 ring-primary-container ${
                item.status === "active"
                  ? "bg-secondary-container"
                  : "bg-surface-container-highest/20 border border-outline-variant/30"
              }`}
            ></div>
            <div
              className={`uppercase tracking-widest mb-1 ${
                item.isAi ? "text-secondary-container flex items-center gap-1" : "text-surface-bright/50"
              }`}
            >
              {item.isAi && <Cpu className="h-3.5 w-3.5" />}
              {item.step}
            </div>
            <div
              className={`font-bold ${
                item.status === "active" ? "text-surface-bright" : "text-surface-bright/50"
              }`}
            >
              {item.title}
            </div>
            {item.subtitle && (
              <div className="text-on-primary-container/70 text-[10px] mt-1">
                {item.subtitle}
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
};

export default ProcessingPipeline;
