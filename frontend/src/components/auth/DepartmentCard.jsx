import React from "react";
import { useNavigate } from "react-router-dom";
import { Wrench, Radio, Zap, ArrowUpRight } from "lucide-react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "../ui/card";

// Icon map helper for dynamic icon rendering based on department string name
const iconMap = {
  Wrench: Wrench,
  Radio: Radio,
  Zap: Zap,
};

/**
 * DepartmentCard Component
 * Reusable component using shadcn/ui Card primitives to display Railway department quick access options
 * (Engineering, S&T, TRD) with hover animations and themed styling.
 */
const DepartmentCard = ({ department, onClick }) => {
  const navigate = useNavigate();
  const IconComponent = iconMap[department.iconName] || Wrench;

  const handleClick = () => {
    // 1. If the parent (LoginForm) passed an onClick, fire it
    if (onClick) {
      onClick(department);
    }

    // 2. Redirect to the department's specific path (e.g., "/trd")
    if (department.path) {
      navigate(department.path);
    }
  };

  return (
    <Card
      onClick={handleClick}
      className="group relative flex flex-col justify-between text-left p-0 border-[#6B3418]/15 hover:border-[#F97316] hover:shadow-lg hover:shadow-[#F97316]/10 hover:-translate-y-1 overflow-hidden cursor-pointer bg-white"
    >
      {/* Top hover accent bar */}
      <div className="absolute top-0 left-0 right-0 h-1 bg-gradient-to-r from-[#6B3418] via-[#F97316] to-[#F4B942] opacity-0 group-hover:opacity-100 transition-opacity duration-300" />

      <CardHeader className="p-3.5 pb-2">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <div className="p-2 rounded-lg bg-[#FFF8EE] text-[#6B3418] group-hover:bg-[#F97316] group-hover:text-white transition-colors duration-300 shadow-sm">
              <IconComponent className="h-4 w-4" />
            </div>
            <CardTitle className="group-hover:text-[#EA580C] transition-colors">
              {department.name}
            </CardTitle>
          </div>
          <span className="text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full bg-[#3B1F16]/5 text-[#6B3418] border border-[#6B3418]/10 group-hover:border-[#F97316]/30 group-hover:bg-[#FFF8EE]">
            {department.code}
          </span>
        </div>

        <CardDescription className="line-clamp-2">
          {department.description}
        </CardDescription>
      </CardHeader>

      <CardContent className="px-3.5 pb-3.5 pt-0">
        <div className="pt-2 border-t border-stone-100 flex items-center justify-between text-[11px] font-semibold text-[#6B3418] group-hover:text-[#F97316] transition-colors">
          <span>Quick Access</span>
          <ArrowUpRight className="h-3.5 w-3.5 opacity-60 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
        </div>
      </CardContent>
    </Card>
  );
};

export default DepartmentCard;
