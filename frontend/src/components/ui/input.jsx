import * as React from "react"
import { cn } from "../../lib/utils"

const Input = React.forwardRef(({ className, type, error, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-11 w-full rounded-xl border bg-white px-3.5 py-2 text-sm text-[#2B211E] font-medium outline-none transition-all placeholder:text-stone-400 disabled:cursor-not-allowed disabled:opacity-50",
        error
          ? "border-red-500 ring-1 ring-red-500/30"
          : "border-[#6B3418]/25 hover:border-[#6B3418]/50 focus:border-[#F97316] focus:ring-2 focus:ring-[#F97316]/30",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = "Input"

export { Input }
