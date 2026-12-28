import {
  createContext,
  useContext,
  useId,
  useState,
  type ReactNode,
} from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "../../lib/utils";

type AccordionType = "single" | "multiple";

interface AccordionContextValue {
  type: AccordionType;
  openValues: string[];
  toggle: (value: string) => void;
}

const AccordionContext = createContext<AccordionContextValue | null>(null);

export interface AccordionProps {
  type?: AccordionType;
  defaultValue?: string | string[];
  value?: string | string[];
  onValueChange?: (value: string[]) => void;
  className?: string;
  children: ReactNode;
}

function normalizeValue(val: string | string[] | undefined): string[] {
  if (val === undefined) return [];
  return Array.isArray(val) ? val : [val];
}

export function Accordion({
  type = "single",
  defaultValue,
  value: controlledValue,
  onValueChange,
  className,
  children,
}: AccordionProps) {
  const [internalValues, setInternalValues] = useState<string[]>(() =>
    normalizeValue(defaultValue)
  );

  const openValues =
    controlledValue !== undefined
      ? normalizeValue(controlledValue)
      : internalValues;

  const toggle = (itemValue: string) => {
    const isOpen = openValues.includes(itemValue);
    let next: string[];
    if (type === "single") {
      next = isOpen ? [] : [itemValue];
    } else {
      next = isOpen
        ? openValues.filter((v) => v !== itemValue)
        : [...openValues, itemValue];
    }

    if (controlledValue === undefined) {
      setInternalValues(next);
    }
    onValueChange?.(next);
  };

  return (
    <AccordionContext.Provider value={{ type, openValues, toggle }}>
      <div
        className={cn(
          "w-full divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/60 overflow-hidden",
          className
        )}
      >
        {children}
      </div>
    </AccordionContext.Provider>
  );
}

export interface AccordionItemProps {
  value?: string;
  title: ReactNode;
  description?: ReactNode;
  defaultOpen?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
  className?: string;
  triggerClassName?: string;
  contentClassName?: string;
  children: ReactNode;
}

export function AccordionItem({
  value,
  title,
  description,
  defaultOpen = false,
  open: controlledOpen,
  onOpenChange,
  disabled = false,
  className,
  triggerClassName,
  contentClassName,
  children,
}: AccordionItemProps) {
  const ctx = useContext(AccordionContext);
  const generatedId = useId();
  const triggerId = `${generatedId}-trigger`;
  const panelId = `${generatedId}-panel`;
  const [localOpen, setLocalOpen] = useState(defaultOpen);

  const useGroup = Boolean(ctx && value !== undefined);
  const isOpen = useGroup
    ? ctx!.openValues.includes(value!)
    : (controlledOpen ?? localOpen);

  const handleToggle = () => {
    if (disabled) return;
    if (useGroup) {
      ctx!.toggle(value!);
      return;
    }
    const next = !isOpen;
    if (controlledOpen === undefined) {
      setLocalOpen(next);
    }
    onOpenChange?.(next);
  };

  return (
    <div
      data-state={isOpen ? "open" : "closed"}
      className={cn(
        !ctx && "rounded-xl border border-zinc-800 bg-zinc-950/60 overflow-hidden",
        className
      )}
    >
      <button
        id={triggerId}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        disabled={disabled}
        onClick={handleToggle}
        className={cn(
          "flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-medium text-zinc-100",
          "transition-colors duration-150 hover:bg-zinc-900/70 disabled:opacity-50 disabled:pointer-events-none",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-500/70",
          "motion-reduce:transition-none cursor-pointer",
          triggerClassName
        )}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate">{title}</div>
          {description && (
            <div className="mt-0.5 text-xs font-normal text-zinc-400">
              {description}
            </div>
          )}
        </div>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-200 motion-reduce:transition-none",
            isOpen && "rotate-180 text-indigo-400"
          )}
        />
      </button>

      <div
        id={panelId}
        role="region"
        aria-labelledby={triggerId}
        hidden={!isOpen}
        className={cn(
          "border-t border-zinc-800/70 px-4 py-3 text-sm text-zinc-300",
          "transition-opacity duration-150 motion-reduce:transition-none",
          contentClassName
        )}
      >
        {children}
      </div>
    </div>
  );
}
