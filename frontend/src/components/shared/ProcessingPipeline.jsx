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
    <Card className="bg-[#0F172A]/80 backdrop-blur-xl border border-white/20 text-white p-6 shadow-xl mt-2 relative overflow-hidden shrink-0">
      <div className="absolute inset-0 bg-gradient-to-br from-[#1E3A8A]/20 to-transparent pointer-events-none"></div>
      <div className="relative z-10">
      <h3 className="text-xl font-semibold text-white mb-6 flex items-center gap-2">
        <Cpu className="h-5 w-5 text-[#38BDF8]" />
        {title}
      </h3>
      <div className="relative pl-6 border-l-2 border-white/20 space-y-8 text-xs font-medium">
        {activeSteps.map((item, idx) => (
          <div key={idx} className="relative">
            <div
              className={`absolute -left-[31px] top-0 w-4 h-4 rounded-full flex items-center justify-center ring-4 ring-[#0F172A] ${
                item.status === "active"
                  ? "bg-[#38BDF8]"
                  : "bg-[#1E3A8A] border border-white/30"
              }`}
            ></div>
            <div
              className="uppercase tracking-widest mb-1 text-[#38BDF8] flex items-center gap-1"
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
              <div className="text-slate-300 text-[10px] mt-1">
                {item.subtitle}
              </div>
            )}
          </div>
        ))}
      </div>
      </div>
    </Card>
  );
};

export default ProcessingPipeline;
