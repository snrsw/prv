/** One line that mentions a symbol. `line` is 1-based. */
export type SymbolHit = { path: string; line: number; text: string };

/** What `/api/symbol` answers: where a name is declared, and where else it appears. */
export type SymbolResult = {
  definitions: SymbolHit[];
  references: SymbolHit[];
  /** More lines matched than were returned. */
  truncated: boolean;
};
