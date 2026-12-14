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

export interface VcardPhone {
  label: string;
  number: string;
}

/** O que a ficha do contato mostra. Campo vazio não aparece. */
export interface VcardInfo {
  fullName?: string;
  nickname?: string;
  title?: string;
  organization?: string;
  unit?: string;
  emails: string[];
  phones: VcardPhone[];
}

/** Tipo do telefone pelas marcas do vCard, na ordem em que vale. */
const PHONE_LABELS: ReadonlyArray<[string, string]> = [
  ["CELL", "Celular"],
  ["WORK", "Trabalho"],
  ["HOME", "Casa"],
  ["FAX", "Fax"],
];

const phoneLabelOf = (tel: Element) =>
  PHONE_LABELS.find(([mark]) => tel.getChild(mark))?.[1] ?? "Telefone";

const textOf = (el: Element | undefined, name: string) =>
  el?.getChildText(name)?.trim() || undefined;

const optionalField = <K extends keyof VcardInfo>(key: K, value: string | undefined) =>
  (value ? { [key]: value } : {}) as Partial<VcardInfo>;

export const parseVcardInfo = (iq: Element): VcardInfo => {
  const card = iq.getChild("vCard", NS.VCARD);
  const org = card?.getChild("ORG");
  return {
    ...optionalField("fullName", textOf(card, "FN")),
    ...optionalField("nickname", textOf(card, "NICKNAME")),
    ...optionalField("title", textOf(card, "TITLE")),
    ...optionalField("organization", textOf(org, "ORGNAME")),
    ...optionalField("unit", textOf(org, "ORGUNIT")),
    emails: (card?.getChildren("EMAIL") ?? [])
      .map((e) => textOf(e, "USERID"))
      .filter((e): e is string => !!e),
    phones: (card?.getChildren("TEL") ?? [])
      .map((tel) => ({ label: phoneLabelOf(tel), number: textOf(tel, "NUMBER") ?? "" }))
      .filter((p) => p.number),
  };
};
