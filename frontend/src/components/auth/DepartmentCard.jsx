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
        ? "border-2 border-[#EA580C] shadow-lg shadow-[#EA580C]/15 ring-2 ring-[#EA580C]/20 bg-[#FFF8EE]/50"
        : "border-[#6B3418]/15 hover:border-[#F97316] hover:shadow-lg hover:shadow-[#F97316]/10 hover:-translate-y-1"
        }`}
    >
      {/* Top hover/selected accent bar */}
      <div
        className={`absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#6B3418] via-[#F97316] to-[#F4B942] transition-opacity duration-300 ${isSelected ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          }`}
      />

      <CardHeader className="p-3.5 pb-2">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div
              className={`p-2 rounded-lg transition-colors duration-300 shadow-sm ${isSelected
                ? "bg-[#EA580C] text-white"
                : "bg-[#FFF8EE] text-[#6B3418] group-hover:bg-[#F97316] group-hover:text-white"
                }`}
            >
              <IconComponent className="h-4 w-4" />
            </div>
            <CardTitle
              className={`transition-colors ${isSelected ? "text-[#EA580C] font-bold" : "group-hover:text-[#EA580C]"
                }`}
            >
              {department.name}
            </CardTitle>
          </div>
          {isSelected ? (
            <span className="flex items-center gap-1 text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#EA580C] text-white">
              <Check className="h-3 w-3" />
              Selected
            </span>
          ) : (
            <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#3B1F16]/5 text-[#6B3418] border border-[#6B3418]/10 group-hover:border-[#F97316]/30 group-hover:bg-[#FFF8EE]">
              {department.code}
            </span>
          )}
        </div>

        <CardDescription className="line-clamp-2">
          {department.description}
        </CardDescription>
      </CardHeader>
    </Card>
  );
};

export default DepartmentCard;
