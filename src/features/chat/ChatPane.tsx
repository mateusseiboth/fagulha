import { useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { platform } from "@lib/platform";
import { Logo } from "@components/ui/Logo";
import { useComposerStore } from "@stores/useComposerStore";
import { useChatStore } from "@stores/useChatStore";
import { ChatHeader } from "@features/chat/ChatHeader";
import { Composer } from "@features/chat/Composer";
import { SelectionBar } from "@features/chat/SelectionBar";
import { ForwardDialog } from "@features/chat/ForwardDialog";
import { useSelecting } from "@stores/useForwardStore";
import { MessageList } from "@features/chat/MessageList";
import { useMarkDisplayed } from "@features/chat/useMarkDisplayed";
import { useFileHistory } from "@features/transfer/useFileHistory";
import { SPARK_HISTORY_KEY, useSparkHistory } from "@features/spark/useSparkHistory";
import { GalleryPanel } from "@features/gallery/GalleryPanel";
import { ConversationSearch } from "@features/search/ConversationSearch";
import { useSearchShortcut } from "@features/search/useSearchShortcut";
import { useUiStore } from "@stores/useUiStore";
import { useEscapeToClose } from "@hooks/useEscapeToClose";

const EmptyChat = () => (
  <div className="flex flex-1 flex-col items-center justify-center gap-4 text-center">
    <Logo className="size-24 opacity-90 drop-shadow-[0_12px_40px_rgba(255,90,10,0.25)]" />
    <div>
      <p className="text-lg font-semibold">Selecione uma conversa</p>
      <p className="text-sm text-ink-400">Ou escolha um contato para começar a conversar.</p>
    </div>
  </div>
);

/** Esc fecha uma coisa por vez, como no WhatsApp Web: resposta, busca, galeria e, por fim, a conversa. */
const ESCAPE_STEPS: { when: () => boolean; run: () => void }[] = [
  {
    when: () => !!useChatStore.getState().replyTo,
    run: () => useChatStore.getState().setReplyTo(undefined),
  },
  {
    when: () => useUiStore.getState().searchOpen,
    run: () => useUiStore.getState().setSearchOpen(false),
  },
  {
    when: () => useUiStore.getState().galleryOpen,
    run: () => useUiStore.getState().toggleGallery(),
  },
  { when: () => true, run: () => useChatStore.getState().closeConversation() },
];

const closeOneStep = () => ESCAPE_STEPS.find((step) => step.when())?.run();

/** Mensagens que ficam na memória de uma conversa que saiu da tela. */
const KEEP_WHEN_HIDDEN = 80;

/**
 * Ao trocar de conversa, a anterior fica só com as últimas mensagens e o cache do histórico dela é
 * descartado: voltando, o React Query busca de novo (sem buraco entre o que ficou e o antigo).
 */
const useTrimOnLeave = (activeId: string | undefined) => {
  const queryClient = useQueryClient();
  useEffect(
    () => () => {
      if (!activeId) return;
      useChatStore.getState().trimConversation(activeId, KEEP_WHEN_HIDDEN);
      queryClient.removeQueries({ queryKey: ["history", activeId] });
      // A volta para a conversa recoloca o importado que o corte tirou da memória.
      queryClient.removeQueries({ queryKey: [SPARK_HISTORY_KEY, activeId] });
    },
    [activeId, queryClient],
  );
};

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

/** Soltar arquivo em qualquer ponto da conversa: vai para a bandeja de anexos. */
const useFileDrop = (conversationId: string | undefined) => {
  const [dragging, setDragging] = useState(false);
  const depth = useRef(0);
  const addAttachments = useComposerStore((s) => s.addAttachments);

  // App instalado: o arrastar do sistema vem pelo evento nativo (o HTML não recebe o arquivo).
  useEffect(
    () =>
      platform.onFileDrop({
        onHover: setDragging,
        onDrop: (files) => {
          const target = useChatStore.getState().activeId;
          if (target && files.length > 0) useComposerStore.getState().addAttachments(target, files);
        },
      }),
    [],
  );

  const handlers = {
    onDragEnter: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth.current += 1;
      setDragging(true);
    },
    onDragOver: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
    },
    onDragLeave: () => {
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDragging(false);
    },
    onDrop: (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth.current = 0;
      setDragging(false);
      if (conversationId)
        addAttachments(
          conversationId,
          [...event.dataTransfer.files].map((file) => ({ file })),
        );
    },
  };
  return { dragging, handlers };
};

const DropOverlay = () => (
  <div className="pointer-events-none absolute inset-3 z-40 flex animate-fade-in flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-brand-400/70 bg-ink-950/80 backdrop-blur-sm">
    <span className="flex size-16 items-center justify-center rounded-2xl bg-brand-500/15 text-brand-300">
      <Upload className="size-8" />
    </span>
    <p className="text-base font-medium">Solte para anexar</p>
  </div>
);

export const ChatPane = () => {
  const activeId = useChatStore((s) => s.activeId);
  const kind = useChatStore((s) => (s.activeId ? s.conversations[s.activeId]?.kind : undefined));
  const { dragging, handlers } = useFileDrop(activeId);
  useMarkDisplayed(activeId ?? "");
  useFileHistory(activeId);
  useSparkHistory(activeId);
  useTrimOnLeave(activeId);
  useSearchShortcut();
  useEscapeToClose(closeOneStep);
  const searchOpen = useUiStore((s) => s.searchOpen);
  const galleryOpen = useUiStore((s) => s.galleryOpen);
  const selecting = useSelecting(activeId ?? "");

  if (!activeId || !kind) return <EmptyChat />;

  return (
    <>
      <section
        {...handlers}
        className="relative flex min-w-0 flex-1 flex-col bg-[radial-gradient(ellipse_at_top,rgba(255,90,10,0.05),transparent_55%)]"
      >
        {dragging ? <DropOverlay /> : null}
        <ChatHeader conversationId={activeId} kind={kind} />
        {searchOpen ? (
          <ConversationSearch key={`busca-${activeId}`} conversationId={activeId} kind={kind} />
        ) : null}
        <MessageList key={`lista-${activeId}`} conversationId={activeId} kind={kind} />
        {selecting ? (
          <SelectionBar />
        ) : (
          <Composer key={`composer-${activeId}`} conversationId={activeId} kind={kind} />
        )}
      </section>
      <ForwardDialog />
      {galleryOpen ? <GalleryPanel conversationId={activeId} /> : null}
    </>
  );
};
