export const DOMAIN_LAYER = 'domain' as const;

export const DEFAULT_CURRENCY = 'SGD' as const;

export type TxnKind =
  | 'merchant_payment'
  | 'bill_payment'
  | 'transfer_sent'
  | 'refund'
  | 'inflow';

/** Exhaustiveness guard for discriminated unions and TxnKind switches. */
export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}

export * from './money';
export * from './spend';
export * from './categorization';
