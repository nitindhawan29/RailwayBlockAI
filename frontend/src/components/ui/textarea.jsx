import * as React from "react"
import { cn } from "@/lib/utils"

const Textarea = React.forwardRef(({ className, error, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[80px] w-full rounded-xl border border-[#1E3A8A]/25 bg-white px-3.5 py-2.5 text-sm text-[#0F172A] font-medium outline-none transition-all placeholder:text-stone-400 focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/30 disabled:cursor-not-allowed disabled:opacity-50 resize-none",
        error && "border-[#4F46E5] ring-1 ring-[#4F46E5]/30",
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
