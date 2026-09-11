import React from "react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ClipboardCheck } from "lucide-react";

export const MaintenanceSummary = ({ title = "Request Summary", items = [] }) => {
  return (
    <Card className="bg-surface-container-lowest p-6 border-outline-variant/30 flex flex-col shadow-md">
      <div className="flex items-center gap-2 border-b border-outline-variant/30 pb-3 mb-4">
        <ClipboardCheck className="h-5 w-5 text-secondary" />
        <h3 className="text-xl font-semibold text-on-surface">{title}</h3>
      </div>
      <div className="space-y-3 text-sm flex-1 flex flex-col justify-between">
        {items.map((item, idx) => (
          <div key={idx} className="flex justify-between items-center py-1 border-b border-outline-variant/10">
            <span className="text-on-surface-variant">{item.label}:</span>
            {item.isBadge ? (
              <Badge variant={item.badgeVariant || "default"}>
                {item.value}
              </Badge>
            ) : (
              <span className={`font-medium ${item.className || "text-on-surface"}`}>
                {item.value || "--"}
              </span>
            )}
          </div>
        ))}
      </div>
    </Card>
  );
};

export default MaintenanceSummary;
