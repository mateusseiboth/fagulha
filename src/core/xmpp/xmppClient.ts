/**
 * Adaptador do xmpp.js: única parte do núcleo que conhece a lib. Entrega uma `XmppConnection`
 * para a sessão e responde quem o Fagulha é (disco#info e versão), que é como o Dino e o Spark
 * descobrem que do outro lado tem um Fagulha.
 *
 * Na rede da empresa sem TLS (decisão do dono do servidor): `ws://`. Por fora, `wss://` do túnel
 * da Cloudflare (`@core/xmpp/serviceAddress`). Login só por SCRAM-SHA-1 nos dois casos.
 */
import { client, type XmppClient } from "@xmpp/client";
import { xml } from "@xmpp/xml";
import { FAGULHA_DISCO } from "@core/xmpp/caps";
import { bareJid } from "@core/xmpp/jid";
import { NS } from "@core/xmpp/namespaces";
import { pickSaslMechanism } from "@core/xmpp/sasl";
import { ScramSha1Mechanism } from "@core/xmpp/scramSha1";
import type { XmppConnection } from "@core/xmpp/xmppSession";

export interface XmppAccount {
  service: string;
  domain: string;
  username: string;
  password: string;
  resource: string;
}

export const APP_VERSION = "0.1.0";

export const buildDiscoInfoQuery = (node?: string) =>
  xml(
    "query",
    { xmlns: NS.DISCO_INFO, node },
    ...FAGULHA_DISCO.identities.map((i) =>
      xml("identity", { category: i.category, type: i.type, name: i.name }),
    ),
    ...FAGULHA_DISCO.features.map((f) => xml("feature", { var: f })),
  );

const buildVersionQuery = () =>
  xml("query", { xmlns: NS.VERSION }, xml("name", {}, "Fagulha"), xml("version", {}, APP_VERSION));

const answerIdentity = (entity: XmppClient) => {
  entity.iqCallee.get(NS.DISCO_INFO, "query", ({ element }) =>
    buildDiscoInfoQuery(element.attrs.node),
  );
  entity.iqCallee.get(NS.VERSION, "query", () => buildVersionQuery());
};

export const createXmppClient = (account: XmppAccount) => {
  // A senha muda quando o usuário troca: a reconexão automática tem que usar a nova.
  let password = account.password;
  const entity = client({
    service: account.service,
    domain: account.domain,
    resource: account.resource,
    credentials: async (authenticate, mechanisms) =>
      authenticate({ username: account.username, password }, pickSaslMechanism(mechanisms)),
  });
  // O build de navegador do xmpp.js vem sem SCRAM: o nosso (WebCrypto) entra no lugar.
  entity.saslFactory.use(ScramSha1Mechanism);
  answerIdentity(entity);

  const connection: XmppConnection = {
    get me() {
      return bareJid(entity.jid?.toString() ?? `${account.username}@${account.domain}`);
    },
    get fullJid() {
      return entity.jid?.toString();
    },
    send: (element) => entity.send(element),
    request: (element, timeoutMs) => entity.iqCaller.request(element, timeoutMs),
    onIqSet: (ns, name, handler) => entity.iqCallee.set(ns, name, ({ stanza }) => handler(stanza)),
  };

  return {
    entity,
    connection,
    isPassword: (candidate: string) => candidate === password,
    setPassword: (next: string) => void (password = next),
  };
};
