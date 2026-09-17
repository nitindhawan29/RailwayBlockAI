import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-bold tracking-wide transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.99] cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-r from-[#3B82F6] to-[#2563EB] text-white hover:from-[#2563EB] hover:to-[#0F172A] shadow-md shadow-[#3B82F6]/25 hover:shadow-lg hover:shadow-[#3B82F6]/35",
        destructive:
          "bg-[#4F46E5] text-white hover:bg-[#4338CA] shadow-sm",
        outline:
          "border border-[#1E3A8A]/25 bg-white text-[#0F172A] hover:bg-[#F0F9FF] hover:border-[#3B82F6] hover:text-[#2563EB]",
        secondary:
          "bg-[#0F172A] text-[#38BDF8] hover:bg-[#1E3A8A] hover:text-white shadow-sm",
        ghost:
          "text-[#1E3A8A] hover:bg-[#1E3A8A]/10 hover:text-[#0F172A]",
        link:
          "text-[#2563EB] underline-offset-4 hover:underline hover:text-[#0F172A] p-0 h-auto font-semibold",
      },
      size: {
        default: "h-11 px-5 py-2.5",
        sm: "h-9 rounded-lg px-3 text-xs",
        lg: "h-12 rounded-xl px-8 text-base",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

const Button = React.forwardRef(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button"
  return (
    <Comp
      className={cn(buttonVariants({ variant, size, className }))}
      ref={ref}
      {...props}
    />
  )
})
Button.displayName = "Button"

export { Button, buttonVariants }
