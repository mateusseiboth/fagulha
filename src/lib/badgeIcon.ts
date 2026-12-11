/**
 * Bolinha com o número de não lidas, em PNG. O Windows não desenha texto no ícone da barra de
 * tarefas: só aceita uma imagem pequena no canto. 32 px porque ele reduz para 16 (e usa inteira em
 * tela com escala).
 */
const SIZE = 32;
const CENTER = SIZE / 2;
/** Letra menor conforme o texto cresce, para "99+" caber. */
const FONT_PX_BY_LENGTH: Record<number, number> = { 1: 24, 2: 20, 3: 15 };

export const drawBadgeIcon = async (label: string): Promise<number[]> => {
  const canvas = Object.assign(document.createElement("canvas"), { width: SIZE, height: SIZE });
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Sem canvas para desenhar o contador.");

  ctx.beginPath();
  ctx.arc(CENTER, CENTER, CENTER, 0, Math.PI * 2);
  ctx.fillStyle = "#dc2626";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `bold ${FONT_PX_BY_LENGTH[label.length] ?? 15}px "Segoe UI", sans-serif`;
  ctx.fillText(label, CENTER, CENTER + 1);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Não foi possível desenhar o contador.");
  return [...new Uint8Array(await blob.arrayBuffer())];
};
