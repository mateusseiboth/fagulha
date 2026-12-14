/** Progresso do download da atualização, a partir dos eventos do plugin updater do Tauri. */
import { describe, expect, test } from "bun:test";
import {
  INITIAL_UPDATE_PROGRESS,
  applyDownloadEvent,
  percentOf,
  type DownloadEvent,
} from "@core/update/updateProgress";

const run = (events: DownloadEvent[]) => events.reduce(applyDownloadEvent, INITIAL_UPDATE_PROGRESS);

describe("updateProgress", () => {
  test("soma os pedaços e calcula a porcentagem", () => {
    const progress = run([
      { event: "Started", data: { contentLength: 200 } },
      { event: "Progress", data: { chunkLength: 50 } },
      { event: "Progress", data: { chunkLength: 50 } },
    ]);
    expect(progress).toEqual({ downloaded: 100, total: 200, finished: false });
    expect(percentOf(progress)).toBe(50);
  });

  test("sem tamanho informado não inventa porcentagem", () => {
    const progress = run([
      { event: "Started", data: {} },
      { event: "Progress", data: { chunkLength: 10 } },
    ]);
    expect(percentOf(progress)).toBeUndefined();
  });

  test("terminado é 100%", () => {
    const progress = run([{ event: "Started", data: {} }, { event: "Finished" }]);
    expect(percentOf(progress)).toBe(100);
  });

  test("porcentagem nunca passa de 100", () => {
    const progress = run([
      { event: "Started", data: { contentLength: 10 } },
      { event: "Progress", data: { chunkLength: 30 } },
    ]);
    expect(percentOf(progress)).toBe(100);
  });
});
