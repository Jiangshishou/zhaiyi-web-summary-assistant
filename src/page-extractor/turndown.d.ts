declare module "turndown" {
  interface TurndownOptions {
    headingStyle?: "setext" | "atx";
    hr?: string;
    bulletListMarker?: "-" | "+" | "*";
    codeBlockStyle?: "indented" | "fenced";
    fence?: "```" | "~~~";
    emDelimiter?: "_" | "*";
    strongDelimiter?: "**" | "__";
    linkStyle?: "inlined" | "referenced";
    blankReplacement?: (content: string, node: Node, options: TurndownOptions) => string;
    keepReplacement?: (content: string, node: Node, options: TurndownOptions) => string;
    defaultReplacement?: (content: string, node: Node, options: TurndownOptions) => string;
  }

  interface TurndownRule {
    filter: string | string[] | ((node: HTMLElement, options: TurndownOptions) => boolean);
    replacement: (content: string, node: HTMLElement, options: TurndownOptions) => string;
  }

  export default class TurndownService {
    constructor(options?: TurndownOptions);
    turndown(input: string | Node): string;
    addRule(key: string, rule: TurndownRule): this;
    remove(filter: string | string[] | ((node: HTMLElement, options: TurndownOptions) => boolean)): this;
    keep(filter: string | string[] | ((node: HTMLElement, options: TurndownOptions) => boolean)): this;
  }
}
