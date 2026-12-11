/** Helpers de JID em string: o Fagulha guarda JID como texto, não como objeto. */
export const bareJid = (jid: string) => jid.split("/")[0] ?? jid;

export const resourceOf = (jid: string) => {
  const at = jid.indexOf("/");
  return at < 0 ? "" : jid.slice(at + 1);
};

export const localOf = (jid: string) => {
  const bare = bareJid(jid);
  const at = bare.indexOf("@");
  return at < 0 ? bare : bare.slice(0, at);
};

export const isSameBare = (a: string | undefined, b: string) => !!a && bareJid(a) === bareJid(b);
