import { normalizeCurrency, parseMajorToMinor, type TxnKind } from '../domain';
import { parsePaylahTimestampToUtc } from './dbsPaylahTime';
import type {
  ParsedTransaction,
  ParseResult,
  ProviderParser,
  RawMessage,
} from './index';

export const DBS_PAYLAH_PROVIDER_ID = 'dbs-paylah' as const;
export const DBS_PAYLAH_PARSER_VERSION = 'dbs-paylah@1.0.0' as const;

export interface DbsPaylahParserOptions {
  readonly allowSyntheticSenders?: boolean | undefined;
}

interface TemplateSpec {
  readonly kind: TxnKind;
  readonly markerRe: RegExp;
  readonly counterpartyLabels: readonly string[];
}

const OFFICIAL_DBS_HOST = ['dbs', 'com'].join('.');
const SYNTHETIC_ALLOWED_DOMAINS = new Set(['example.com', 'example.invalid']);
const ALLOWED_LOCAL_PARTS = new Set(['paylah.alert', 'ibanking.alert']);
const ANGLE_EMAIL_RE = /<([^<>]+)>/;
const PAYLAH_MARKER_RE = /paylah!?/i;

const TEMPLATE_SPECS: readonly TemplateSpec[] = [
  {
    kind: 'merchant_payment',
    markerRe: /\bPayment Made via PayLah!?/i,
    counterpartyLabels: ['Merchant'],
  },
  {
    kind: 'bill_payment',
    markerRe: /\bBill Payment via PayLah!?/i,
    counterpartyLabels: ['Biller'],
  },
  {
    kind: 'transfer_sent',
    markerRe: /\bTransfer Sent via PayLah!?/i,
    counterpartyLabels: ['Recipient', 'To'],
  },
  {
    kind: 'refund',
    markerRe: /\bRefund Credited to PayLah!?/i,
    counterpartyLabels: ['Merchant', 'From'],
  },
  {
    kind: 'inflow',
    markerRe: /\bYou Received Money on PayLah!?/i,
    counterpartyLabels: ['Sender', 'From'],
  },
];

const GENERIC_COUNTERPARTY_LABELS: readonly string[] = [
  'Merchant',
  'Biller',
  'Recipient',
  'Sender',
  'To',
  'From',
];
const AMOUNT_LABELS: readonly string[] = ['Amount'];
const TIMESTAMP_LABELS: readonly string[] = ['Date & Time', 'Date'];
const REF_LABELS: readonly string[] = [
  'Transaction Ref',
  'Reference No.',
  'Reference No',
  'Ref',
];

const S_DOLLAR_AMOUNT_RE = /^S\$\s*([0-9][0-9,]*(?:\.[0-9]+)?)$/i;
const ISO_AMOUNT_RE = /^([A-Za-z]{3})\s*([0-9][0-9,]*(?:\.[0-9]+)?)$/;

function normalizeWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function escapeRegex(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSenderAddress(
  rawFrom: string,
): { localPart: string; domain: string } | null {
  const angleMatch = ANGLE_EMAIL_RE.exec(rawFrom);
  const candidate = (angleMatch !== null ? String(angleMatch[1]) : rawFrom)
    .trim()
    .toLowerCase();
  const parts = candidate.split('@');
  if (parts.length !== 2) {
    return null;
  }
  const localPart = String(parts[0]).trim();
  const domain = String(parts[1]).trim();
  if (localPart.length === 0 || domain.length === 0) {
    return null;
  }
  return { localPart, domain };
}

function extractLabeledField(
  lines: readonly string[],
  labels: readonly string[],
): string | null {
  for (const label of labels) {
    const pattern = new RegExp(`^${escapeRegex(label)}\\s*:(.*)$`, 'i');
    for (const line of lines) {
      const match = pattern.exec(line.trim());
      if (match !== null) {
        return normalizeWhitespace(String(match[1]));
      }
    }
  }
  return null;
}

function parsePaylahAmount(
  rawAmount: string | null,
): { amountMinor: number; currency: string } | null {
  if (rawAmount === null || rawAmount.length === 0) {
    return null;
  }

  let rawCurrency: string;
  let rawMajor: string;

  const sDollarMatch = S_DOLLAR_AMOUNT_RE.exec(rawAmount);
  if (sDollarMatch !== null) {
    rawCurrency = 'SGD';
    rawMajor = String(sDollarMatch[1]);
  } else {
    const isoMatch = ISO_AMOUNT_RE.exec(rawAmount);
    if (isoMatch === null) {
      return null;
    }
    rawCurrency = String(isoMatch[1]);
    rawMajor = String(isoMatch[2]);
  }

  try {
    const currency = normalizeCurrency(rawCurrency);
    const amountMinor = parseMajorToMinor(rawMajor, currency);
    if (amountMinor <= 0) {
      return null;
    }
    return { amountMinor, currency };
  } catch {
    return null;
  }
}

interface PartialInputs {
  readonly kind?: TxnKind | undefined;
  readonly providerRef?: string | undefined;
  readonly amountMinor?: number | undefined;
  readonly currency?: string | undefined;
  readonly counterparty?: string | undefined;
  readonly occurredAt?: string | undefined;
}

function buildPartialTransaction(
  fields: PartialInputs,
): Partial<ParsedTransaction> {
  const partial: Partial<ParsedTransaction> = {
    providerId: DBS_PAYLAH_PROVIDER_ID,
    parserVersion: DBS_PAYLAH_PARSER_VERSION,
  };
  if (fields.kind !== undefined) {
    partial.kind = fields.kind;
  }
  if (fields.providerRef !== undefined) {
    partial.providerRef = fields.providerRef;
  }
  if (fields.amountMinor !== undefined && fields.currency !== undefined) {
    partial.amountMinor = fields.amountMinor;
    partial.currency = fields.currency;
  }
  if (fields.counterparty !== undefined) {
    partial.counterparty = fields.counterparty;
  }
  if (fields.occurredAt !== undefined) {
    partial.occurredAt = fields.occurredAt;
  }
  return partial;
}

/**
 * Pure, synchronous, deterministic ProviderParser for DBS PayLah! alert emails.
 */
export class DbsPaylahParser implements ProviderParser {
  readonly id = DBS_PAYLAH_PROVIDER_ID;
  private readonly allowSyntheticSenders: boolean;

  constructor(options: DbsPaylahParserOptions = {}) {
    this.allowSyntheticSenders = options.allowSyntheticSenders ?? false;
  }

  matches(msg: RawMessage): boolean {
    const sender = parseSenderAddress(msg.from);
    if (sender === null) {
      return false;
    }
    if (!ALLOWED_LOCAL_PARTS.has(sender.localPart)) {
      return false;
    }
    const domainAllowed =
      sender.domain === OFFICIAL_DBS_HOST ||
      (this.allowSyntheticSenders &&
        SYNTHETIC_ALLOWED_DOMAINS.has(sender.domain));
    if (!domainAllowed) {
      return false;
    }
    return (
      PAYLAH_MARKER_RE.test(msg.subject) || PAYLAH_MARKER_RE.test(msg.bodyText)
    );
  }

  parse(msg: RawMessage): ParseResult {
    const normalizedSubject = msg.subject.replace(/\r\n/g, '\n');
    const normalizedBody = msg.bodyText.replace(/\r\n/g, '\n');
    const combinedText = `${normalizedSubject}\n${normalizedBody}`;
    const lines = normalizedBody.split('\n');

    const matchedSpecs = TEMPLATE_SPECS.filter((spec) =>
      spec.markerRe.test(combinedText),
    );
    const resolvedSpec =
      matchedSpecs.length === 1 ? matchedSpecs[0] : undefined;

    const counterpartyLabels =
      resolvedSpec !== undefined
        ? resolvedSpec.counterpartyLabels
        : GENERIC_COUNTERPARTY_LABELS;

    const parsedAmount = parsePaylahAmount(
      extractLabeledField(lines, AMOUNT_LABELS),
    );
    const rawTimestamp = extractLabeledField(lines, TIMESTAMP_LABELS);
    const occurredAt =
      rawTimestamp !== null ? parsePaylahTimestampToUtc(rawTimestamp) : null;
    const rawCounterparty = extractLabeledField(lines, counterpartyLabels);
    const counterparty =
      rawCounterparty !== null && rawCounterparty.length > 0
        ? rawCounterparty
        : undefined;
    const rawRef = extractLabeledField(lines, REF_LABELS);
    const providerRef =
      rawRef !== null && rawRef.length > 0 ? rawRef : null;

    const partial = buildPartialTransaction({
      kind: resolvedSpec?.kind,
      providerRef: providerRef ?? undefined,
      amountMinor: parsedAmount?.amountMinor,
      currency: parsedAmount?.currency,
      counterparty,
      occurredAt: occurredAt ?? undefined,
    });

    if (matchedSpecs.length > 1) {
      return { status: 'review', reason: 'CONFLICTING_TXN_KIND', partial };
    }
    if (resolvedSpec === undefined) {
      return { status: 'review', reason: 'UNRECOGNIZED_TEMPLATE', partial };
    }
    if (parsedAmount === null) {
      return { status: 'review', reason: 'INVALID_AMOUNT', partial };
    }
    if (occurredAt === null) {
      return { status: 'review', reason: 'INVALID_TIMESTAMP', partial };
    }
    if (counterparty === undefined) {
      return { status: 'review', reason: 'MISSING_COUNTERPARTY', partial };
    }

    return {
      status: 'ok',
      txn: {
        providerId: DBS_PAYLAH_PROVIDER_ID,
        providerRef,
        kind: resolvedSpec.kind,
        amountMinor: parsedAmount.amountMinor,
        currency: parsedAmount.currency,
        counterparty,
        occurredAt,
        parserVersion: DBS_PAYLAH_PARSER_VERSION,
      },
    };
  }
}
