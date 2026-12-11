/** Lista de contatos (roster). */
import { xml, type Element } from "@xmpp/xml";
import { localOf } from "@core/xmpp/jid";
import { NS } from "@core/xmpp/namespaces";

export interface RosterContact {
  jid: string;
  name: string;
  subscription: string;
  groups: string[];
}

export const buildRosterQuery = () =>
  xml("iq", { type: "get" }, xml("query", { xmlns: NS.ROSTER }));

export const buildRosterSet = (contact: { jid: string; name?: string; groups?: string[] }) =>
  xml(
    "iq",
    { type: "set" },
    xml(
      "query",
      { xmlns: NS.ROSTER },
      xml(
        "item",
        { jid: contact.jid, name: contact.name },
        ...(contact.groups ?? []).map((g) => xml("group", {}, g)),
      ),
    ),
  );

const readItem = (item: Element): RosterContact => {
  const jid = item.attrs.jid ?? "";
  return {
    jid,
    name: item.attrs.name || localOf(jid),
    subscription: item.attrs.subscription ?? "none",
    groups: item.getChildren("group").map((g) => g.text()),
  };
};

const mergeDuplicates = (contacts: RosterContact[]) => {
  const byJid = new Map<string, RosterContact>();
  contacts.forEach((c) => {
    const known = byJid.get(c.jid);
    byJid.set(
      c.jid,
      known ? { ...known, groups: [...new Set([...known.groups, ...c.groups])] } : c,
    );
  });
  return [...byJid.values()];
};

/** O Openfire repete o item quando o contato está em mais de um grupo compartilhado. */
export const parseRoster = (el: Element): RosterContact[] =>
  mergeDuplicates(
    (el.getChild("query", NS.ROSTER)?.getChildren("item") ?? [])
      .filter((i) => i.attrs.jid)
      .map(readItem),
  );
