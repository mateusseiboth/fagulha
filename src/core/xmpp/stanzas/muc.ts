/** Salas (MUC) e favoritos de sala: o formato antigo do Spark e o PEP do Dino. */
import { xml, type Element } from "@xmpp/xml";
import { NS } from "@core/xmpp/namespaces";

export interface RoomBookmark {
  room: string;
  name?: string;
  autojoin: boolean;
  nick?: string;
}

/** Histórico zero na entrada: ele vem pelo MAM, paginado, em vez de 20 mensagens soltas. */
export const buildRoomJoin = ({
  room,
  nick,
  password,
}: {
  room: string;
  nick: string;
  password?: string;
}) =>
  xml(
    "presence",
    { to: `${room}/${nick}` },
    xml(
      "x",
      { xmlns: NS.MUC },
      xml("history", { maxstanzas: 0 }),
      password ? xml("password", {}, password) : undefined,
    ),
  );

export const buildRoomLeave = ({ room, nick }: { room: string; nick: string }) =>
  xml("presence", { to: `${room}/${nick}`, type: "unavailable" });

export const buildLegacyBookmarksQuery = () =>
  xml(
    "iq",
    { type: "get" },
    xml("query", { xmlns: NS.PRIVATE }, xml("storage", { xmlns: NS.BOOKMARKS_LEGACY })),
  );

export const buildBookmarks2Query = () =>
  xml(
    "iq",
    { type: "get" },
    xml("pubsub", { xmlns: NS.PUBSUB }, xml("items", { node: NS.BOOKMARKS2 })),
  );

const isTrue = (value?: string) => value === "true" || value === "1";

const optionalText = <K extends string>(key: K, value: string | null | undefined) =>
  (value ? { [key]: value } : {}) as Partial<Record<K, string>>;

const readLegacy = (conference: Element): RoomBookmark => ({
  room: conference.attrs.jid ?? "",
  ...optionalText("name", conference.attrs.name),
  autojoin: isTrue(conference.attrs.autojoin),
  ...optionalText("nick", conference.getChildText("nick")),
});

const readBookmark2 = (item: Element): RoomBookmark => {
  const conference = item.getChild("conference", NS.BOOKMARKS2);
  return {
    room: item.attrs.id ?? "",
    ...optionalText("name", conference?.attrs.name),
    autojoin: isTrue(conference?.attrs.autojoin),
    ...optionalText("nick", conference?.getChildText("nick")),
  };
};

export const parseBookmarks = (el: Element): RoomBookmark[] => {
  const legacy =
    el
      .getChild("query", NS.PRIVATE)
      ?.getChild("storage", NS.BOOKMARKS_LEGACY)
      ?.getChildren("conference") ?? [];
  const pep = el.getChild("pubsub", NS.PUBSUB)?.getChild("items")?.getChildren("item") ?? [];
  return [...legacy.map(readLegacy), ...pep.map(readBookmark2)].filter((b) => b.room);
};
