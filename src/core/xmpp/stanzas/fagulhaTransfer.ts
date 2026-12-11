/**
 * Modo nativo Fagulha ↔ Fagulha (estilo LocalSend): quem envia serve os arquivos por HTTP na rede
 * local (Rust, porta aleatória, token de uso único) e a oferta vai por XMPP nesta extensão.
 * Só é usado quando o recurso do outro lado anuncia `FAGULHA_TRANSFER_NS` no disco.
 *
 * Oferta (IQ set): `<offer id token>` com `<file id name size mime/>` e `<url>` de cada IP local.
 * Resposta (IQ result): `<accepted url>` com os `<file id/>` aceitos, ou `<unreachable/>` quando
 * nenhuma URL conectou (quem envia cai para SI: SOCKS5 pelo proxy e IBB). Recusa é erro `forbidden`.
 * Depois, quem recebe avisa por IQ set `<done>`, `<failed>` ou `<cancel>` (e quem envia, `<cancel>`).
 */
import { xml, type Element } from "@xmpp/xml";

export const FAGULHA_TRANSFER_NS = "urn:fagulha:transfer:0";

export interface NativeFile {
  id: string;
  name: string;
  size: number;
  mime: string;
}

export interface NativeOffer {
  from: string;
  id: string;
  token: string;
  urls: string[];
  files: NativeFile[];
}

export type NativeReply =
  | { kind: "accepted"; url: string; files: string[] }
  | { kind: "unreachable" };

export type NativeNoticeKind = "done" | "failed" | "cancel";

export const NATIVE_NOTICE_KINDS: readonly NativeNoticeKind[] = ["done", "failed", "cancel"];

export const buildNativeOffer = ({ to, offer }: { to: string; offer: Omit<NativeOffer, "from"> }) =>
  xml(
    "iq",
    { type: "set", to },
    xml(
      "offer",
      { xmlns: FAGULHA_TRANSFER_NS, id: offer.id, token: offer.token },
      ...offer.files.map((f) =>
        xml("file", { id: f.id, name: f.name, size: f.size, mime: f.mime }),
      ),
      ...offer.urls.map((url) => xml("url", {}, url)),
    ),
  );

const toNativeFile = (el: Element): NativeFile | undefined => {
  const { id, name, size, mime } = el.attrs;
  if (!id || !name) return undefined;
  return { id, name, size: Number(size ?? 0), mime: mime ?? "application/octet-stream" };
};

export const parseNativeOffer = (iq: Element): NativeOffer | undefined => {
  const offer = iq.getChild("offer", FAGULHA_TRANSFER_NS);
  const files = (offer?.getChildren("file") ?? [])
    .map(toNativeFile)
    .filter((f): f is NativeFile => !!f);
  const urls = (offer?.getChildren("url") ?? []).map((u) => u.text().trim()).filter(Boolean);
  if (!offer?.attrs.id || !offer.attrs.token || files.length === 0 || urls.length === 0)
    return undefined;
  return { from: iq.attrs.from ?? "", id: offer.attrs.id, token: offer.attrs.token, urls, files };
};

export const buildNativeAccepted = ({ url, files }: { url: string; files: readonly string[] }) =>
  xml("accepted", { xmlns: FAGULHA_TRANSFER_NS, url }, ...files.map((id) => xml("file", { id })));

export const buildNativeUnreachable = () => xml("unreachable", { xmlns: FAGULHA_TRANSFER_NS });

export const parseNativeReply = (iq: Element): NativeReply => {
  const accepted = iq.getChild("accepted", FAGULHA_TRANSFER_NS);
  if (!accepted) return { kind: "unreachable" };
  return {
    kind: "accepted",
    url: accepted.attrs.url ?? "",
    files: accepted.getChildren("file").map((f) => f.attrs.id ?? ""),
  };
};

export const buildNativeNotice = ({
  to,
  kind,
  offerId,
  fileId,
}: {
  to: string;
  kind: NativeNoticeKind;
  offerId: string;
  fileId: string;
}) =>
  xml(
    "iq",
    { type: "set", to },
    xml(kind, { xmlns: FAGULHA_TRANSFER_NS, id: offerId, file: fileId }),
  );

export const parseNativeNotice = (iq: Element) => {
  const el = iq.getChildElements().find((c) => c.getNS() === FAGULHA_TRANSFER_NS);
  if (!el || !NATIVE_NOTICE_KINDS.includes(el.name as NativeNoticeKind)) return undefined;
  return {
    kind: el.name as NativeNoticeKind,
    from: iq.attrs.from ?? "",
    offerId: el.attrs.id ?? "",
    fileId: el.attrs.file ?? "",
  };
};
