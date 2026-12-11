/** Erros de transferência com o texto que vai para a tela. */
export class RecipientOfflineError extends Error {
  constructor() {
    super("O contato precisa estar conectado para receber arquivos.");
    this.name = new.target.name;
  }
}

export class FileDeclinedError extends Error {
  constructor() {
    super("O contato recusou o arquivo.");
    this.name = new.target.name;
  }
}

export class TransferCancelledError extends Error {
  constructor() {
    super("Envio cancelado.");
    this.name = new.target.name;
  }
}
