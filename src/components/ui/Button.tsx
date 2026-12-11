import type { ButtonHTMLAttributes } from "react";
import { cn } from "@lib/cn";

type Variant = "primary" | "ghost" | "subtle" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-gradient-to-b from-brand-400 to-brand-600 text-white shadow-lg shadow-brand-900/30 hover:from-brand-300 hover:to-brand-500 disabled:from-ink-700 disabled:to-ink-700 disabled:text-ink-400 disabled:shadow-none",
  ghost: "text-ink-300 hover:bg-ink-750 hover:text-ink-100",
  subtle: "bg-ink-750 text-ink-100 hover:bg-ink-700",
  danger: "bg-red-600/90 text-white hover:bg-red-500",
};

export const Button = ({
  variant = "primary",
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) => (
  <button
    className={cn(
      "inline-flex h-10 items-center justify-center gap-2 rounded-xl px-4 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-400 disabled:cursor-not-allowed",
      VARIANTS[variant],
      className,
    )}
    {...props}
  />
);

export const IconButton = ({
  className,
  active,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) => (
  <button
    className={cn(
      "inline-flex size-9 items-center justify-center rounded-xl text-ink-400 transition-colors hover:bg-ink-750 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-brand-400 disabled:opacity-40",
      active && "bg-brand-500/15 text-brand-300 hover:bg-brand-500/20 hover:text-brand-200",
      className,
    )}
    {...props}
  />
);
