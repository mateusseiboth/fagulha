/**
 * Transferência de arquivo como o Dino custom e o Spark fazem neste servidor (sem HTTP Upload):
 * oferta SI (XEP-0096, perfil file-transfer) e o conteúdo por SOCKS5 Bytestreams (XEP-0065,
 * `@core/xmpp/stanzas/bytestreams`) ou por IBB (XEP-0047), em blocos base64 dentro de IQs.
 */
import { xml, type Element } from "@xmpp/xml";
import { fromBase64, toBase64 } from "@core/encoding/base64";

export const SI_NS = "http://jabber.org/protocol/si";
export const SI_FT_NS = "http://jabber.org/protocol/si/profile/file-transfer";
export const FEATURE_NEG_NS = "http://jabber.org/protocol/feature-neg";
export const IBB_NS = "http://jabber.org/protocol/ibb";
const DATA_FORMS_NS = "jabber:x:data";

export interface FileOffer {
  from: string;
  sid: string;
  name: string;
  size: number;
  mime: string;
}

export const buildSiOffer = ({
  id,
  to,
  sid,
  name,
  size,
  mime,
  methods = [IBB_NS],
}: { id: string; to: string; methods?: readonly string[] } & Omit<FileOffer, "from">) =>
  xml(
    "iq",
    { type: "set", id, to },
    xml(
      "si",
      { xmlns: SI_NS, id: sid, "mime-type": mime, profile: SI_FT_NS },
      xml("file", { xmlns: SI_FT_NS, name, size }),
      xml(
        "feature",
        { xmlns: FEATURE_NEG_NS },
        xml(
          "x",
          { xmlns: DATA_FORMS_NS, type: "form" },
          xml(
            "field",
            { var: "stream-method", type: "list-single" },
            ...methods.map((method) => xml("option", {}, xml("value", {}, method))),
          ),
        ),
      ),
    ),
  );

const offeredMethods = (si: Element) =>
  si
    .getChild("feature", FEATURE_NEG_NS)
    ?.getChild("x", DATA_FORMS_NS)
    ?.getChildren("field")
    .filter((f) => f.attrs.var === "stream-method")
    .flatMap((f) => f.getChildren("option").map((o) => o.getChildText("value") ?? "")) ?? [];

/** Métodos que a oferta lista, na ordem de quem ofereceu. */
export const parseSiOfferMethods = (iq: Element) => {
  const si = iq.getChild("si", SI_NS);
  return si ? offeredMethods(si) : [];
};

export const parseSiOffer = (iq: Element): (FileOffer & { supportsIbb: boolean }) | undefined => {
  const si = iq.getChild("si", SI_NS);
  const file = si?.getChild("file", SI_FT_NS);
  if (!si || !file || si.attrs.profile !== SI_FT_NS || !si.attrs.id) return undefined;
  return {
    from: iq.attrs.from ?? "",
    sid: si.attrs.id,
    name: file.attrs.name ?? "arquivo",
    size: Number(file.attrs.size ?? 0),
    mime: si.attrs["mime-type"] ?? "application/octet-stream",
    supportsIbb: offeredMethods(si).includes(IBB_NS),
  };
};

/**
 * Aceite. Com mais de um método o Smack (Spark) monta um negociador tolerante: tenta o primeiro e,
 * se falhar, aceita o seguinte. Por isso o aceite pode listar vários valores.
 */
export const buildSiAccept = (methods: readonly string[] = [IBB_NS]) =>
  xml(
    "si",
    { xmlns: SI_NS },
    xml(
      "feature",
      { xmlns: FEATURE_NEG_NS },
      xml(
        "x",
        { xmlns: DATA_FORMS_NS, type: "submit" },
        xml(
          "field",
          { var: "stream-method" },
          ...methods.map((method) => xml("value", {}, method)),
        ),
      ),
    ),
  );

/** Quem responde sem o formulário aceitou do jeito padrão: o Dino assume IBB, nós também. */
export const parseSiAcceptedMethod = (iq: Element) =>
  iq
    .getChild("si", SI_NS)
    ?.getChild("feature", FEATURE_NEG_NS)
    ?.getChild("x", DATA_FORMS_NS)
    ?.getChild("field")
    ?.getChildText("value") ?? IBB_NS;

/** Todos os métodos que o outro lado aceitou (o Spark responde com bytestreams E IBB). */
export const parseSiAcceptedMethods = (iq: Element) => {
  const values =
    iq
      .getChild("si", SI_NS)
      ?.getChild("feature", FEATURE_NEG_NS)
      ?.getChild("x", DATA_FORMS_NS)
      ?.getChild("field")
      ?.getChildren("value")
      .map((v) => v.text().trim()) ?? [];
  return values.length > 0 ? values : [IBB_NS];
};

export const buildIbbOpen = ({
  to,
  sid,
  blockSize,
}: {
  to: string;
  sid: string;
  blockSize: number;
}) =>
  xml(
    "iq",
    { type: "set", to },
    xml("open", { xmlns: IBB_NS, sid, "block-size": blockSize, stanza: "iq" }),
  );

export const buildIbbData = ({
  to,
  sid,
  seq,
  data,
}: {
  to: string;
  sid: string;
  seq: number;
  data: Uint8Array;
}) => xml("iq", { type: "set", to }, xml("data", { xmlns: IBB_NS, sid, seq }, toBase64(data)));

export const buildIbbClose = ({ to, sid }: { to: string; sid: string }) =>
  xml("iq", { type: "set", to }, xml("close", { xmlns: IBB_NS, sid }));

export type IbbPacket =
  | { kind: "open"; from: string; sid: string; blockSize: number }
  | { kind: "data"; from: string; sid: string; seq: number; data: Uint8Array }
  | { kind: "close"; from: string; sid: string };

type IbbReader = (el: Element, from: string) => IbbPacket | undefined;

const IBB_READERS: Record<IbbPacket["kind"], IbbReader> = {
  open: (el, from) => ({
    kind: "open",
    from,
    sid: el.attrs.sid ?? "",
    blockSize: Number(el.attrs["block-size"] ?? 0),
  }),
  data: (el, from) => {
    const data = fromBase64(el.text().replace(/\s/g, ""));
    if (!data) return undefined;
    return { kind: "data", from, sid: el.attrs.sid ?? "", seq: Number(el.attrs.seq ?? -1), data };
  },
  close: (el, from) => ({ kind: "close", from, sid: el.attrs.sid ?? "" }),
};

export const parseIbb = (iq: Element): IbbPacket | undefined => {
  const child = iq.getChildElements().find((c) => c.getNS() === IBB_NS);
  const read = child ? IBB_READERS[child.name as IbbPacket["kind"]] : undefined;
  return child && read ? read(child, iq.attrs.from ?? "") : undefined;
};
