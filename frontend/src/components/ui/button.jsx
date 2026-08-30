import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva } from "class-variance-authority"
import { cn } from "../../lib/utils"

const buttonVariants = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-xl text-sm font-bold tracking-wide transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.99] cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-gradient-to-r from-[#F97316] to-[#EA580C] text-white hover:from-[#EA580C] hover:to-[#3B1F16] shadow-md shadow-[#F97316]/25 hover:shadow-lg hover:shadow-[#F97316]/35",
        destructive:
          "bg-red-600 text-white hover:bg-red-700 shadow-sm",
        outline:
          "border border-[#6B3418]/25 bg-white text-[#3B1F16] hover:bg-[#FFF8EE] hover:border-[#F97316] hover:text-[#EA580C]",
        secondary:
          "bg-[#3B1F16] text-[#F4B942] hover:bg-[#6B3418] hover:text-white shadow-sm",
        ghost:
          "text-[#6B3418] hover:bg-[#6B3418]/10 hover:text-[#3B1F16]",
        link:
          "text-[#EA580C] underline-offset-4 hover:underline hover:text-[#3B1F16] p-0 h-auto font-semibold",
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
