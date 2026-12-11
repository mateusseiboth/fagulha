/** Avatar sem foto: iniciais (primeiro e último nome) e uma cor da paleta escolhida pelo JID. */
export const AVATAR_COLORS = [
  "from-orange-500 to-amber-400",
  "from-rose-500 to-orange-400",
  "from-amber-500 to-yellow-400",
  "from-teal-500 to-emerald-400",
  "from-sky-500 to-cyan-400",
  "from-violet-500 to-fuchsia-400",
  "from-lime-500 to-green-400",
  "from-pink-500 to-rose-400",
] as const;

export const initialsOf = (name: string) => {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts.at(-1)?.[0] ?? "") : "";
  return (first + last).toUpperCase() || "?";
};

const hashOf = (text: string) => [...text].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export const avatarColorOf = (jid: string) => AVATAR_COLORS[hashOf(jid) % AVATAR_COLORS.length]!;
