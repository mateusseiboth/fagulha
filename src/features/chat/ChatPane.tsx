import { Logo } from "@components/ui/Logo";
import { useChatStore } from "@stores/useChatStore";
import { ChatHeader } from "@features/chat/ChatHeader";
import { Composer } from "@features/chat/Composer";
import { MessageList } from "@features/chat/MessageList";

const EmptyChat = () => (
  <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
    <Logo className="size-24 opacity-90 drop-shadow-[0_12px_40px_rgba(255,90,10,0.25)]" />
    <div>
      <p className="text-lg font-semibold">Bem-vindo ao Fagulha</p>
      <p className="text-sm text-ink-400">Escolha uma conversa ou um contato para começar.</p>
    </div>
  </div>
);

export const ChatPane = () => {
  const activeId = useChatStore((s) => s.activeId);
  const kind = useChatStore((s) => (s.activeId ? s.conversations[s.activeId]?.kind : undefined));

  if (!activeId || !kind) return <EmptyChat />;

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-[radial-gradient(ellipse_at_top,rgba(255,90,10,0.05),transparent_55%)]">
      <ChatHeader conversationId={activeId} kind={kind} />
      <MessageList key={`lista-${activeId}`} conversationId={activeId} kind={kind} />
      <Composer key={`composer-${activeId}`} conversationId={activeId} kind={kind} />
    </section>
  );
};
