/**
 * Mecanismo SASL do login. O Openfire da empresa não tem TLS: PLAIN mandaria a senha legível na
 * rede, então só SCRAM-SHA-1 é aceito. Se o servidor não oferecer, o login para aqui.
 */
export const SAFE_SASL_MECHANISMS = ["SCRAM-SHA-1"] as const;

export class InsecureLoginError extends Error {
  constructor() {
    super("Servidor não oferece login seguro.");
    this.name = new.target.name;
  }
}

export const pickSaslMechanism = (offered: readonly string[]) => {
  const mechanism = SAFE_SASL_MECHANISMS.find((m) => offered.includes(m));
  if (!mechanism) throw new InsecureLoginError();
  return mechanism;
};
