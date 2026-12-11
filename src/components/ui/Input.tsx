import { forwardRef, type InputHTMLAttributes } from "react";
import { cn } from "@lib/cn";

export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
  ({ className, ...props }, ref) => (
    <input
      ref={ref}
      className={cn(
        "h-10 w-full rounded-xl border border-ink-700 bg-ink-850 px-3 text-sm text-ink-100 placeholder:text-ink-500 transition-colors outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/25 selectable",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Field = ({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) => (
  <label className="flex flex-col gap-1.5">
    <span className="text-xs font-medium tracking-wide text-ink-300">{label}</span>
    {children}
    {hint ? <span className="text-xs text-ink-500">{hint}</span> : null}
  </label>
);
