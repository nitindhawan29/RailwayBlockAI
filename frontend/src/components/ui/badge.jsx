import * as React from "react"
import { cva } from "class-variance-authority"
import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-secondary-container text-on-secondary-container font-bold shadow hover:bg-secondary-container/80",
        secondary:
          "border-transparent bg-surface-container-high text-on-surface hover:bg-surface-container-high/80",
        destructive:
          "border-transparent bg-error-container text-on-error-container font-bold hover:bg-error-container/80",
        outline: "text-on-surface border-outline-variant",
        success: "border-transparent bg-emerald-100 text-emerald-800 font-bold",
        critical: "border-transparent bg-red-100 text-red-800 font-bold",
        primary: "border-transparent bg-primary-container text-on-primary-container font-bold",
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
