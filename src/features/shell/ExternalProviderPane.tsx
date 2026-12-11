import { QrCode, Send, ShieldCheck, Smartphone } from "lucide-react";
import type { Provider } from "@stores/useUiStore";

const COPY: Record<
  Exclude<Provider, "xmpp">,
  { title: string; icon: typeof Send; steps: string[] }
> = {
  whatsapp: {
    title: "WhatsApp",
    icon: Smartphone,
    steps: [
      "Abra o WhatsApp no celular.",
      "Toque em Aparelhos conectados.",
      "Aponte a câmera para o código que vai aparecer aqui.",
    ],
  },
  telegram: {
    title: "Telegram",
    icon: Send,
    steps: [
      "Informe o número do seu celular.",
      "Digite o código que o Telegram enviar.",
      "Se tiver senha em duas etapas, ela será pedida.",
    ],
  },
};

export const ExternalProviderPane = ({ provider }: { provider: Exclude<Provider, "xmpp"> }) => {
  const { title, icon: Icon, steps } = COPY[provider];
  return (
    <section className="flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_center,rgba(255,159,28,0.06),transparent_60%)]">
      <div className="flex w-[min(440px,90%)] flex-col items-center gap-6 text-center">
        <span className="flex size-20 items-center justify-center rounded-3xl bg-gradient-to-br from-ink-800 to-ink-850 text-ember-400 shadow-xl">
          <Icon className="size-9" />
        </span>
        <div>
          <h2 className="text-xl font-semibold">Conectar {title}</h2>
          <p className="mt-1 text-sm text-ink-400">
            Contatos e conversas ficam só neste computador, separados do chat da empresa.
          </p>
        </div>
        <ol className="w-full space-y-2 text-left">
          {steps.map((step, i) => (
            <li
              key={step}
              className="flex items-center gap-3 rounded-2xl bg-ink-850 px-4 py-3 text-sm text-ink-300"
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-brand-500/15 text-xs font-semibold text-brand-300">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        <button
          disabled
          className="flex h-11 items-center gap-2 rounded-xl bg-ink-800 px-5 text-sm text-ink-500"
        >
          <QrCode className="size-4" />
          Disponível na próxima versão
        </button>
        <p className="flex items-center gap-1.5 text-xs text-ink-500">
          <ShieldCheck className="size-3.5" /> Nada disso passa pelo servidor da empresa.
        </p>
      </div>
    </section>
  );
};
