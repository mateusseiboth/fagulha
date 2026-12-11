/** vCard-temp: a foto de perfil que o Spark e o Dino leem e gravam. */
import { xml, type Element } from "@xmpp/xml";
import { fromBase64 } from "@core/encoding/base64";
import { sniffImageMime } from "@core/encoding/imageMime";
import { NS } from "@core/xmpp/namespaces";

export interface VcardPhoto {
  mime: string;
  /** Base64, sem quebras de linha. */
  data: string;
}

/** Sem `to` pede o meu próprio vCard. */
export const buildVcardQuery = (to?: string) =>
  xml("iq", { type: "get", to }, xml("vCard", { xmlns: NS.VCARD }));

export const parseVcardPhoto = (iq: Element): VcardPhoto | undefined => {
  const photo = iq.getChild("vCard", NS.VCARD)?.getChild("PHOTO");
  const data = photo?.getChildText("BINVAL")?.replace(/\s/g, "");
  if (!data) return undefined;
  const bytes = fromBase64(data);
  const mime = (bytes && sniffImageMime(bytes)) ?? photo?.getChildText("TYPE") ?? "image/png";
  return { mime, data };
};

/** Troca só a foto e mantém o resto do vCard (nome, e-mail, cargo) que outro cliente gravou. */
export const buildVcardWithPhoto = (current: Element | undefined, photo: VcardPhoto) => {
  const keep =
    current
      ?.getChild("vCard", NS.VCARD)
      ?.getChildElements()
      .filter((c) => c.name !== "PHOTO") ?? [];
  return xml(
    "iq",
    { type: "set" },
    xml(
      "vCard",
      { xmlns: NS.VCARD },
      ...keep,
      xml("PHOTO", {}, xml("TYPE", {}, photo.mime), xml("BINVAL", {}, photo.data)),
    ),
  );
};
