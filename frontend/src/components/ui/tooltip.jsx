import * as React from "react"
import { cn } from "@/lib/utils"

const TooltipProvider = ({ children }) => children

const Tooltip = ({ children, content }) => {
  const [isVisible, setIsVisible] = React.useState(false)

  return (
    <div
      className="relative inline-block"
      onMouseEnter={() => setIsVisible(true)}
      onMouseLeave={() => setIsVisible(false)}
    >
      {children}
      {isVisible && content && (
        <div className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-50 whitespace-nowrap rounded-md bg-inverse-surface px-2.5 py-1 text-[11px] font-medium text-inverse-on-surface shadow-md animate-in fade-in-50">
          {content}
        </div>
      )}
    </div>
  )
}

export { Tooltip, TooltipProvider }
