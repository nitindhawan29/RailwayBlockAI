import * as React from "react"
import { cn } from "@/lib/utils"

const Input = React.forwardRef(({ className, type, error, ...props }, ref) => {
  return (
    <input
      type={type}
      className={cn(
        "flex h-11 w-full rounded-xl border bg-white px-3.5 py-2 text-sm text-[#0F172A] font-medium outline-none transition-all placeholder:text-stone-400 disabled:cursor-not-allowed disabled:opacity-50",
        error
          ? "border-[#4F46E5] ring-1 ring-[#4F46E5]/30"
          : "border-[#1E3A8A]/25 hover:border-[#1E3A8A]/50 focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/30",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Input.displayName = "Input"

export { Input }
