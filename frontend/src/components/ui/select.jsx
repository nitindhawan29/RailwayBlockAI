import * as React from "react"
import { ChevronDown, Check } from "lucide-react"
import { cn } from "@/lib/utils"

const SelectContext = React.createContext(null)

const Select = ({ value, onValueChange, children, disabled }) => {
  const [isOpen, setIsOpen] = React.useState(false)
  const containerRef = React.useRef(null)

  React.useEffect(() => {
    const handleClickOutside = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false)
      }
    }
    document.addEventListener("mousedown", handleClickOutside)
    return () => document.removeEventListener("mousedown", handleClickOutside)
  }, [])

  return (
    <SelectContext.Provider value={{ value, onValueChange, isOpen, setIsOpen, disabled }}>
      <div ref={containerRef} className="relative w-full">
        {children}
      </div>
    </SelectContext.Provider>
  )
}

const SelectTrigger = React.forwardRef(({ className, children, ...props }, ref) => {
  const { isOpen, setIsOpen, disabled } = React.useContext(SelectContext) || {}
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={() => setIsOpen && setIsOpen(!isOpen)}
      className={cn(
        "flex h-11 w-full items-center justify-between rounded-xl border border-outline-variant bg-surface px-3.5 py-2 text-sm text-on-surface font-medium outline-none transition-all placeholder:text-stone-400 focus:border-secondary focus:ring-2 focus:ring-secondary/30 disabled:cursor-not-allowed disabled:opacity-50 text-left",
        className
      )}
      {...props}
    >
      {children}
      <ChevronDown className="h-4 w-4 opacity-50 shrink-0 transition-transform duration-200" style={{ transform: isOpen ? 'rotate(180deg)' : 'none' }} />
    </button>
  )
})
SelectTrigger.displayName = "SelectTrigger"

const SelectValue = ({ placeholder }) => {
  const { value } = React.useContext(SelectContext) || {}
  return <span>{value || placeholder}</span>
}

const SelectContent = React.forwardRef(({ className, children, ...props }, ref) => {
  const { isOpen } = React.useContext(SelectContext) || {}
  if (!isOpen) return null
  return (
    <div
      ref={ref}
      className={cn(
        "absolute z-50 mt-1.5 max-h-60 w-full overflow-auto rounded-xl border border-outline-variant bg-surface-container-lowest p-1 text-on-surface shadow-lg ring-1 ring-black/5 animate-in fade-in-80",
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
})
SelectContent.displayName = "SelectContent"

const SelectItem = React.forwardRef(({ className, children, value, ...props }, ref) => {
  const { value: selectedValue, onValueChange, setIsOpen } = React.useContext(SelectContext) || {}
  const isSelected = selectedValue === value

  const handleSelect = () => {
    if (onValueChange) onValueChange(value)
    if (setIsOpen) setIsOpen(false)
  }

  return (
    <div
      ref={ref}
      onClick={handleSelect}
      className={cn(
        "relative flex w-full cursor-pointer select-none items-center rounded-lg py-2.5 pl-8 pr-3 text-sm font-medium outline-none hover:bg-surface-container-high transition-colors",
        isSelected && "bg-primary/10 text-secondary font-bold",
        className
      )}
      {...props}
    >
      {isSelected && (
        <span className="absolute left-2.5 flex h-3.5 w-3.5 items-center justify-center text-secondary">
          <Check className="h-4 w-4 stroke-[3]" />
        </span>
      )}
      {children}
    </div>
  )
})
SelectItem.displayName = "SelectItem"

export { Select, SelectTrigger, SelectValue, SelectContent, SelectItem }
