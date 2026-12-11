import logo from "@assets/logo.svg";
import { cn } from "@lib/cn";

export const Logo = ({ className }: { className?: string }) => (
  <img src={logo} alt="Fagulha" className={cn("select-none", className)} draggable={false} />
);
