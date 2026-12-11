/**
 * Gravação de mensagem de voz no próprio app. Usa o primeiro formato que o webview souber gravar:
 * OGG/Opus vira mensagem de voz no WhatsApp; os outros vão como áudio comum.
 */
import { useRef, useState } from "react";

const FORMATS = [
  { mime: "audio/ogg;codecs=opus", file: "audio.ogg", type: "audio/ogg" },
  { mime: "audio/webm;codecs=opus", file: "audio.webm", type: "audio/webm" },
  { mime: "audio/mp4", file: "audio.m4a", type: "audio/mp4" },
  { mime: "audio/webm", file: "audio.webm", type: "audio/webm" },
] as const;

export interface Recording {
  bytes: Uint8Array<ArrayBuffer>;
  name: string;
  mime: string;
}

export const useVoiceRecorder = () => {
  const [recording, setRecording] = useState(false);
  const [startedAt, setStartedAt] = useState(0);
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const chunks = useRef<Blob[]>([]);
  const format = useRef<(typeof FORMATS)[number]>(FORMATS[0]);

  const start = async () => {
    const supported = FORMATS.find(
      (f) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(f.mime),
    );
    if (!supported) throw new Error("Este computador não consegue gravar áudio.");
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {
      throw new Error("Microfone indisponível. Confira a permissão do microfone.");
    });
    format.current = supported;
    chunks.current = [];
    const next = new MediaRecorder(stream, { mimeType: supported.mime });
    next.ondataavailable = (event) => chunks.current.push(event.data);
    next.start();
    recorder.current = next;
    setStartedAt(Date.now());
    setRecording(true);
  };

  const finish = () =>
    new Promise<Recording | undefined>((resolve) => {
      const current = recorder.current;
      if (!current) return resolve(undefined);
      current.onstop = async () => {
        current.stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: format.current.type });
        resolve({
          bytes: new Uint8Array(await blob.arrayBuffer()),
          name: format.current.file,
          mime: format.current.type,
        });
      };
      current.stop();
      recorder.current = undefined;
      setRecording(false);
    });

  const cancel = () => {
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
    recorder.current?.stop();
    recorder.current = undefined;
    setRecording(false);
  };

  return { recording, startedAt, start, finish, cancel };
};
