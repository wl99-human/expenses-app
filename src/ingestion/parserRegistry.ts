import type { ProviderParser, RawMessage } from './index';
import type { ParserLookup, RegistryParseOutcome } from './ports';

/**
 * Deterministic ordered registry for ProviderParser implementations.
 * Catches unexpected parser exceptions and routes them to Needs-Review.
 */
export class ProviderParserRegistry implements ParserLookup {
  private readonly parsers: ProviderParser[] = [];
  private readonly parserIds = new Set<string>();

  constructor(initialParsers: readonly ProviderParser[] = []) {
    for (const parser of initialParsers) {
      this.register(parser);
    }
  }

  register(parser: ProviderParser): this {
    if (parser.id.trim().length === 0) {
      throw new Error('ProviderParser id must be a non-empty string.');
    }
    if (this.parserIds.has(parser.id)) {
      throw new Error(`Duplicate ProviderParser id: ${parser.id}`);
    }
    this.parserIds.add(parser.id);
    this.parsers.push(parser);
    return this;
  }

  list(): readonly ProviderParser[] {
    return Object.freeze([...this.parsers]);
  }

  match(msg: RawMessage): ProviderParser | null {
    for (const parser of this.parsers) {
      if (parser.matches(msg)) {
        return parser;
      }
    }
    return null;
  }

  parse(msg: RawMessage): RegistryParseOutcome {
    const parser = this.match(msg);
    if (parser === null) {
      return { matched: false };
    }
    try {
      return {
        matched: true,
        parserId: parser.id,
        result: parser.parse(msg),
      };
    } catch {
      return {
        matched: true,
        parserId: parser.id,
        result: {
          status: 'review',
          reason: 'PARSER_EXCEPTION',
        },
      };
    }
  }
}
