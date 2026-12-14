import { Download, Loader2, X } from "lucide-react";
import { useState } from "react";
import { Button } from "@components/ui/Button";
import { percentOf } from "@core/update/updateProgress";
import type { AvailableUpdate } from "@lib/platform";
import { useAvailableUpdate, useInstallUpdate } from "@features/update/useAppUpdate";

const InstallProgress = ({ percent }: { percent: number | undefined }) => (
  <span className="flex items-center gap-2 text-xs text-ink-400">
    <Loader2 className="size-4 animate-spin" />
    {percent === undefined ? "Baixando" : `Baixando ${percent}%`}
  </span>
);

const UpdateCard = ({ update, onLater }: { update: AvailableUpdate; onLater: () => void }) => {
  const install = useInstallUpdate();
  return (
    <div className="pointer-events-auto flex animate-pop-in items-center gap-3 rounded-2xl border border-brand-500/30 bg-ink-850/95 p-4 shadow-2xl shadow-black/50 backdrop-blur">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-300">
        <Download className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">Versão {update.version} disponível</p>
        {install.error ? (
          <p className="text-xs text-red-300">Não foi possível atualizar. Tente de novo.</p>
        ) : (
          <p className="text-xs text-ink-400">O Fagulha reinicia depois de instalar.</p>
        )}
      </div>
      {install.isPending ? (
        <InstallProgress percent={percentOf(install.progress)} />
      ) : (
        <Button className="h-9" onClick={() => install.mutate(update)}>
          Atualizar e reiniciar
        </Button>
      )}
      {install.isPending ? null : (
        <button onClick={onLater} className="text-ink-500 hover:text-ink-200" aria-label="Depois">
          <X className="size-4" />
        </button>
      )}
    </div>
  );
};

/** Aviso no rodapé quando há versão nova. "Depois" esconde só esta versão. */
export const UpdateBanner = () => {
  const { data: update } = useAvailableUpdate();
  const [dismissed, setDismissed] = useState<string>();
  if (!update || update.version === dismissed) return null;
  return (
    <div className="pointer-events-none fixed right-4 bottom-4 z-40 w-[min(460px,90vw)]">
      <UpdateCard update={update} onLater={() => setDismissed(update.version)} />
    </div>
  );
};
