/** XEP-0077: troca de senha da própria conta, com a sessão aberta. */
import { xml } from "@xmpp/xml";
import { NS } from "@core/xmpp/namespaces";

export const buildPasswordChange = ({
  domain,
  username,
  password,
}: {
  domain: string;
  username: string;
  password: string;
}) =>
  xml(
    "iq",
    { type: "set", to: domain },
    xml(
      "query",
      { xmlns: NS.REGISTER },
      xml("username", {}, username),
      xml("password", {}, password),
    ),
  );
