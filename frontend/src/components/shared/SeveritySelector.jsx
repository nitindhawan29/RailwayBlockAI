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
                    ? "bg-red-50 text-red-700 border-red-500 font-bold hover:bg-red-100"
                    : item.key === "HIGH"
                    ? "bg-amber-50 text-amber-700 border-amber-500 font-bold hover:bg-amber-100"
                    : "bg-surface-container-high border-outline text-on-surface font-bold"
                  : "hover:bg-surface-variant text-on-surface border-outline-variant"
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
