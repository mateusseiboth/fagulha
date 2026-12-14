/** Progresso do download da atualização, montado com os eventos do plugin updater do Tauri. */
export type DownloadEvent =
  | { event: "Started"; data: { contentLength?: number } }
  | { event: "Progress"; data: { chunkLength: number } }
  | { event: "Finished" };

export interface UpdateProgress {
  downloaded: number;
  total?: number;
  finished: boolean;
}

export const INITIAL_UPDATE_PROGRESS: UpdateProgress = { downloaded: 0, finished: false };

const APPLY: {
  [K in DownloadEvent["event"]]: (
    progress: UpdateProgress,
    event: Extract<DownloadEvent, { event: K }>,
  ) => UpdateProgress;
} = {
  Started: (_progress, { data }) => ({
    ...INITIAL_UPDATE_PROGRESS,
    ...(data.contentLength ? { total: data.contentLength } : {}),
  }),
  Progress: (progress, { data }) => ({
    ...progress,
    downloaded: progress.downloaded + data.chunkLength,
  }),
  Finished: (progress) => ({ ...progress, finished: true }),
};

export const applyDownloadEvent = (progress: UpdateProgress, event: DownloadEvent) =>
  (APPLY[event.event] as (p: UpdateProgress, e: DownloadEvent) => UpdateProgress)(progress, event);

export const percentOf = ({ downloaded, total, finished }: UpdateProgress) => {
  if (finished) return 100;
  if (!total) return undefined;
  return Math.min(100, Math.round((downloaded / total) * 100));
};
