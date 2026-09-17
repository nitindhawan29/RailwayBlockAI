import React from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";

export const SeveritySelector = ({
  value = "MEDIUM",
  onChange,
  options = [
    { key: "CRITICAL", label: "CRITICAL" },
    { key: "HIGH", label: "HIGH" },
    { key: "MEDIUM", label: "MED" },
  ],
  label = "Defect Severity",
}) => {
  return (
    <div className="flex flex-col gap-1.5">
      {label && <Label>{label}</Label>}
      <div className="flex gap-2">
        {options.map((item) => {
          const isSelected = value === item.key;
          return (
            <Button
              key={item.key}
              type="button"
              variant="outline"
              onClick={() => onChange && onChange(item.key)}
              className={`flex-1 h-11 text-xs font-semibold transition-all ${
                isSelected
                  ? item.key === "CRITICAL"
                    ? "bg-[#4F46E5]/10 text-[#4338CA] border-[#4F46E5] font-bold hover:bg-[#4F46E5]/20"
                    : item.key === "HIGH"
                    ? "bg-[#0EA5E9]/10 text-[#0369A1] border-[#0EA5E9] font-bold hover:bg-[#0EA5E9]/20"
                    : "bg-[#0F172A]/10 border-[#0F172A] text-[#0F172A] font-bold"
                  : "hover:bg-[#F8FAFC] text-slate-600 border-slate-300"
              }`}
            >
              {item.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
};

export default SeveritySelector;
