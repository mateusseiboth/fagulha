import type { ClientFamily } from "@core/encryption/encryptionPolicy";
import { Logo } from "@components/ui/Logo";
import { cn } from "@lib/cn";

const LABEL: Record<Exclude<ClientFamily, "other">, string> = {
  fagulha: "Fagulha",
  dino: "Dino",
  spark: "Spark",
};

const ICON: Record<Exclude<ClientFamily, "other">, React.ReactNode> = {
  fagulha: <Logo className="size-3" />,
  dino: <span className="text-[9px] leading-none">🦕</span>,
  spark: <span className="text-[9px] leading-none">⚡</span>,
};

const BACKGROUND: Record<Exclude<ClientFamily, "other">, string> = {
  fagulha: "bg-ink-900",
  dino: "bg-emerald-950",
  spark: "bg-sky-600",
};

/** Selo do programa que o contato está usando, no canto da foto (a presença fica no outro canto). */
export const ClientBadge = ({
  client,
  all,
  className,
}: {
  client: Exclude<ClientFamily, "other">;
  all: readonly ClientFamily[];
  className?: string;
}) => {
  const names = [
    ...new Set(all.filter((c): c is Exclude<ClientFamily, "other"> => c !== "other")),
  ].map((c) => LABEL[c]);
  return (
    <span
      title={`Usando ${names.join(" e ")}`}
      className={cn(
        "flex size-4 items-center justify-center rounded-full ring-2 ring-ink-900",
        BACKGROUND[client],
        className,
      )}
    >
      {ICON[client]}
    </span>
  );
};
