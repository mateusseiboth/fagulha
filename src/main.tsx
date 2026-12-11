import "@lib/zod-setup";
import "./index.css";
import "@features/settings/applyTheme";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@features/shell/App";
import { useChatStore } from "@stores/useChatStore";
import { disconnectXmpp, getSession } from "@features/xmpp/xmppRuntime";
import "@features/notifications/openFromNotification";

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
);

// Só em desenvolvimento: deixa a store inspecionável no console (e nos testes de tela headless).
if (import.meta.env.DEV)
  Object.assign(window, {
    fagulhaChat: useChatStore,
    fagulhaLogout: disconnectXmpp,
    fagulhaSession: getSession,
  });
