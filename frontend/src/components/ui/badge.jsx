import * as React from "react"
import { cva } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-[#3B82F6] text-white font-bold shadow hover:bg-[#2563EB]",
        secondary:
          "border-transparent bg-slate-100 text-[#0F172A] hover:bg-slate-200",
        destructive:
          "border-transparent bg-[#4F46E5] text-white font-bold hover:bg-[#4F46E5]/80",
        outline: "text-[#0F172A] border-slate-300",
        success: "border-transparent bg-[#0D9488]/10 text-[#0F766E] font-bold",
        critical: "border-transparent bg-[#4F46E5]/10 text-[#4338CA] font-bold",
        primary: "border-transparent bg-[#1E3A8A] text-white font-bold",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({ className, variant, ...props }) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
