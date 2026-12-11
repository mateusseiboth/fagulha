/** Linha de status do contato no WhatsApp/Telegram: digitando, online, visto por último. Puro. */
import { describe, expect, test } from "bun:test";
import { describeContactStatus, TYPING_EXPIRES_MS } from "@core/sidecar/providerPresence";

const agora = new Date(2026, 11, 11, 15, 0).getTime();

describe("describeContactStatus", () => {
  test("digitando e gravando vencem o resto", () => {
    expect(
      describeContactStatus({
        typing: { state: "composing", senderName: "Ana", at: agora - 1000 },
        presence: { online: true },
        now: agora,
        group: false,
      }),
    ).toBe("digitando…");
    expect(
      describeContactStatus({
        typing: { state: "recording", senderName: "Ana", at: agora },
        now: agora,
        group: false,
      }),
    ).toBe("gravando áudio…");
  });

  test("em grupo diz quem está digitando", () => {
    expect(
      describeContactStatus({
        typing: { state: "composing", senderName: "Bia", at: agora },
        now: agora,
        group: true,
      }),
    ).toBe("Bia está digitando…");
  });

  test("digitando sem aviso de parar expira", () => {
    expect(
      describeContactStatus({
        typing: { state: "composing", senderName: "Ana", at: agora - TYPING_EXPIRES_MS - 1 },
        presence: { online: true },
        now: agora,
        group: false,
      }),
    ).toBe("online");
  });

  test("visto por último: hoje, ontem e data", () => {
    expect(
      describeContactStatus({
        presence: { online: false, lastSeen: new Date(2026, 11, 11, 9, 5).getTime() },
        now: agora,
        group: false,
      }),
    ).toBe("visto por último hoje às 09:05");
    expect(
      describeContactStatus({
        presence: { online: false, lastSeen: new Date(2026, 11, 10, 22, 0).getTime() },
        now: agora,
        group: false,
      }),
    ).toBe("visto por último ontem às 22:00");
    expect(
      describeContactStatus({
        presence: { online: false, lastSeen: new Date(2026, 10, 3, 8, 0).getTime() },
        now: agora,
        group: false,
      }),
    ).toBe("visto por último em 03/11");
  });

  test("sem informação não inventa nada", () => {
    expect(describeContactStatus({ now: agora, group: false })).toBeUndefined();
  });
});
