/** Histórico no servidor (MAM v2), paginado de trás para frente por RSM. */
import { xml, type Element } from "@xmpp/xml";
import { NS } from "@core/xmpp/namespaces";

export interface MamQuery {
  queryId: string;
  /** Conversa direta: o contato. */
  with?: string;
  /** Sala: a consulta vai PARA a sala. */
  room?: string;
  /** Id do servidor da mensagem mais antiga já carregada. Vazio = página mais recente. */
  before?: string;
  /** Só o que o servidor arquivou A PARTIR deste instante (ISO). */
  start?: string;
  /** Só o que o servidor arquivou ATÉ este instante (ISO). Serve para atravessar rajadas. */
  end?: string;
  max: number;
}

const field = (name: string, value: string, type?: string) =>
  xml("field", { var: name, type }, xml("value", {}, value));

export const buildMamQuery = (q: MamQuery) =>
  xml(
    "iq",
    { type: "set", to: q.room },
    xml(
      "query",
      { xmlns: NS.MAM, queryid: q.queryId },
      xml(
        "x",
        { xmlns: NS.DATA_FORMS, type: "submit" },
        field("FORM_TYPE", NS.MAM, "hidden"),
        q.with ? field("with", q.with) : undefined,
        q.start ? field("start", q.start) : undefined,
        q.end ? field("end", q.end) : undefined,
      ),
      xml(
        "set",
        { xmlns: NS.RSM },
        xml("max", {}, String(q.max)),
        xml("before", {}, q.before ?? ""),
      ),
    ),
  );

export interface MamFin {
  complete: boolean;
  first?: string;
  last?: string;
}

export const parseMamFin = (el: Element): MamFin => {
  const fin = el.getChild("fin", NS.MAM);
  const set = fin?.getChild("set", NS.RSM);
  const first = set?.getChildText("first");
  const last = set?.getChildText("last");
  return {
    complete: fin?.attrs.complete === "true",
    ...(first ? { first } : {}),
    ...(last ? { last } : {}),
  };
};
