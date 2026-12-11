// O xmpp.js não publica tipos. Aqui vai só o que o Fagulha usa, para o resto do código ser tipado.
declare module "@xmpp/xml" {
  export type XmlChild = Element | string | number | null | undefined | false | XmlChild[];
  export type XmlAttrs = Record<string, string | number | boolean | null | undefined>;

  export class Element {
    name: string;
    attrs: Record<string, string | undefined>;
    children: Array<Element | string>;
    parent: Element | null;
    constructor(name: string, attrs?: XmlAttrs);
    is(name: string, xmlns?: string): boolean;
    getName(): string;
    getNS(): string | undefined;
    getChild(name: string, xmlns?: string): Element | undefined;
    getChildren(name: string, xmlns?: string): Element[];
    getChildElements(): Element[];
    getChildText(name: string, xmlns?: string): string | null;
    getText(): string;
    text(): string;
    getAttr(name: string): string | undefined;
    append(...children: Array<Element | string>): Element;
    toString(): string;
  }

  export function xml(name: string, attrs?: XmlAttrs | null, ...children: XmlChild[]): Element;
  export default xml;
}

declare module "@xmpp/client" {
  import type { Element } from "@xmpp/xml";

  export interface XmppJid {
    local: string;
    domain: string;
    resource: string;
    bare(): XmppJid;
    toString(): string;
  }

  export interface ClientOptions {
    service: string;
    domain: string;
    resource?: string;
    username?: string;
    password?: string;
    credentials?: (
      authenticate: (
        credentials: { username: string; password: string },
        mechanism: string,
      ) => Promise<void>,
      mechanisms: string[],
    ) => Promise<void>;
  }

  export interface XmppClient {
    jid: XmppJid | null;
    status: string;
    start(): Promise<XmppJid>;
    stop(): Promise<void>;
    send(element: Element): Promise<void>;
    on(event: "stanza", handler: (element: Element) => void): void;
    on(event: "online", handler: (jid: XmppJid) => void): void;
    on(event: "offline" | "disconnect", handler: () => void): void;
    on(event: "error", handler: (error: Error) => void): void;
    on(event: "status", handler: (status: string) => void): void;
    removeAllListeners(): void;
    iqCaller: { request(element: Element, timeout?: number): Promise<Element> };
    iqCallee: {
      get(
        xmlns: string,
        name: string,
        handler: (ctx: { stanza: Element; element: Element }) => Element | object,
      ): void;
      set(
        xmlns: string,
        name: string,
        handler: (ctx: {
          stanza: Element;
          element: Element;
        }) => Promise<Element | true> | Element | true,
      ): void;
    };
    reconnect: { delay: number };
    saslFactory: { use(mechanism: new () => object): void };
  }

  export function client(options: ClientOptions): XmppClient;
}

declare module "ltx" {
  import type { Element } from "@xmpp/xml";
  export function parse(xml: string): Element;
}
