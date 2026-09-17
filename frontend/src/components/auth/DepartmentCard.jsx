import React from "react";
import { Wrench, Radio, Zap, Check } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription
} from "../ui/card";

// Icon map helper for dynamic icon rendering based on department string name
const iconMap = {
  Wrench: Wrench,
  Radio: Radio,
  Zap: Zap,
};

/**
 * DepartmentCard Component
 * Display Railway department card with visual selection indicator.
 * Does NOT trigger navigation or form submission.
 */
const DepartmentCard = ({ department, isSelected, onClick }) => {
  const IconComponent = iconMap[department.iconName] || Wrench;

  const handleClick = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (onClick) {
      onClick(department);
    }
  };

  return (
    <Card
      type="button"
      onClick={handleClick}
      className={`group relative flex flex-col justify-between text-left p-0 transition-all duration-200 overflow-hidden cursor-pointer bg-white ${isSelected
        ? "border-2 border-[#2563EB] shadow-lg shadow-[#2563EB]/15 ring-2 ring-[#2563EB]/20 bg-[#F0F9FF]/50"
        : "border-[#1E3A8A]/15 hover:border-[#3B82F6] hover:shadow-lg hover:shadow-[#3B82F6]/10 hover:-translate-y-1"
        }`}
    >
      {/* Top hover/selected accent bar */}
      <div
        className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#1E3A8A] via-[#3B82F6] to-[#38BDF8] transition-opacity duration-300 ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
      />

      <CardHeader className="py-2 px-1 flex flex-col items-center justify-center gap-1.5 space-y-0 text-center">
        <div
          className={`p-1.5 rounded-lg transition-colors duration-300 shadow-sm shrink-0 ${isSelected
            ? "bg-[#2563EB] text-white"
            : "bg-[#F0F9FF] text-[#1E3A8A] group-hover:bg-[#3B82F6] group-hover:text-white"
            }`}
        >
          <IconComponent className="h-4 w-4" />
        </div>
        <CardTitle
          className={`text-[10px] sm:text-[11px] tracking-wider uppercase transition-colors w-full ${isSelected ? "text-[#2563EB] font-bold" : "text-[#0F172A] font-semibold group-hover:text-[#2563EB]"
            }`}
        >
          {department.name}
        </CardTitle>
      </CardHeader>
    </Card>
  );
};

export default DepartmentCard;
