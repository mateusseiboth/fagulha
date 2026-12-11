/** Estado de WhatsApp/Telegram na tela: status, conversas e mensagens sem duplicar. Puro. */
import { describe, expect, test } from "bun:test";
import {
  applyChats,
  applyMessages,
  emptyProviderState,
  totalUnread,
  isMuted,
} from "@core/sidecar/providerReducer";
import type { SidecarMessage } from "@core/sidecar/sidecarTypes";

const msg = (over: Partial<SidecarMessage>): SidecarMessage => ({
  id: "m",
  chatId: "c1",
  senderId: "s",
  senderName: "Ana",
  fromMe: false,
  timestamp: 1,
  text: "oi",
  ...over,
});

describe("providerReducer", () => {
  test("conversas substituem e ordenam da mais recente para a mais antiga", () => {
    const s = applyChats(emptyProviderState(), [
      {
        id: "a",
        title: "A",
        kind: "direct",
        unread: 0,
        lastMessage: msg({ chatId: "a", timestamp: 1 }),
      },
      {
        id: "b",
        title: "B",
        kind: "group",
        unread: 2,
        lastMessage: msg({ chatId: "b", timestamp: 5 }),
      },
    ]);
    expect(s.chatOrder).toEqual(["b", "a"]);
    expect(totalUnread(s)).toBe(2);
  });

  test("mensagens da mesma conversa não duplicam (o Telegram reenvia a minha como evento) e ficam em ordem", () => {
    const s1 = applyMessages(emptyProviderState(), [
      msg({ id: "2", timestamp: 20 }),
      msg({ id: "1", timestamp: 10 }),
    ]);
    const s2 = applyMessages(s1, [msg({ id: "2", timestamp: 20, text: "editada" })]);
    expect(s2.messages.c1?.map((m) => [m.id, m.text])).toEqual([
      ["1", "oi"],
      ["2", "editada"],
    ]);
  });

  test("id de mensagem só é único dentro da conversa (Telegram)", () => {
    const s = applyMessages(emptyProviderState(), [
      msg({ id: "7", chatId: "c1" }),
      msg({ id: "7", chatId: "c2" }),
    ]);
    expect(s.messages.c1).toHaveLength(1);
    expect(s.messages.c2).toHaveLength(1);
  });
});

describe("silenciadas e arquivadas", () => {
  const agora = 1_000_000;

  test("silenciada não notifica; prazo vencido volta a valer", () => {
    expect(isMuted({ id: "a", title: "A", kind: "group", unread: 0, muted: true }, agora)).toBe(
      true,
    );
    expect(
      isMuted(
        { id: "a", title: "A", kind: "group", unread: 0, muted: true, mutedUntil: agora + 1 },
        agora,
      ),
    ).toBe(true);
    expect(
      isMuted(
        { id: "a", title: "A", kind: "group", unread: 0, muted: true, mutedUntil: agora - 1 },
        agora,
      ),
    ).toBe(false);
    expect(isMuted({ id: "a", title: "A", kind: "group", unread: 0 }, agora)).toBe(false);
  });

  test("não lidas do ícone ignoram silenciadas e arquivadas", () => {
    const s = applyChats(emptyProviderState(), [
      { id: "a", title: "A", kind: "direct", unread: 2 },
      { id: "b", title: "B", kind: "group", unread: 1142, muted: true },
      { id: "c", title: "C", kind: "channel", unread: 19734, archived: true },
    ]);
    expect(totalUnread(s, agora)).toBe(2);
  });
});
