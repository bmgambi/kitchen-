import Decimal from 'decimal.js';
import type { BaseUnit } from './types';

// Configure Decimal precision for culinary & financial calculations
Decimal.set({ precision: 20, rounding: Decimal.ROUND_HALF_UP });

/**
 * Safely parse a user-supplied numeric string or number into a Decimal.
 * Returns null if blank, NaN, or non-finite.
 */
export function parseDecimal(value: string | number | null | undefined): Decimal | null {
  if (value === null || value === undefined) {
    return null;
  }
  const normalized = typeof value === 'string' ? value.trim() : String(value);
  if (normalized.length === 0) {
    return null;
  }
  try {
    const dec = new Decimal(normalized);
    if (!dec.isFinite()) {
      return null;
    }
    return dec;
  } catch {
    return null;
  }
}

/**
 * Format a quantity with up to 3 decimal places, stripping trailing zeros.
 * Uses fixed decimal notation so large kitchen amounts never turn into 1e+6.
 */
export function formatQuantityNumber(value: string | number | Decimal | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '0';
  }
  try {
    const dec = value instanceof Decimal ? value : new Decimal(value);
    if (!dec.isFinite()) {
      return '0';
    }
    const fixed = dec.toDecimalPlaces(3, Decimal.ROUND_HALF_UP).toFixed(3);
    return fixed.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1');
  } catch {
    return '0';
  }
}

/**
 * Format a quantity together with its base unit (g, ml, or pcs).
 */
export function formatQuantityWithUnit(
  value: string | number | Decimal | null | undefined,
  unit: BaseUnit | string,
): string {
  return `${formatQuantityNumber(value)} ${unit}`;
}

/**
 * Format a percentage (1.00 to 100.00) with up to 2 decimal places, stripping trailing zeros.
 */
export function formatPercent(value: string | number | Decimal | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '100%';
  }
  try {
    const dec = value instanceof Decimal ? value : new Decimal(value);
    if (!dec.isFinite()) {
      return '100%';
    }
    const fixed = dec.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
    return `${fixed.replace(/(\.\d*?[1-9])0+$|\.0+$/, '$1')}%`;
  } catch {
    return '100%';
  }
}

/**
 * Format money using Decimal and currency code (never JS float arithmetic).
 */
export function formatMoney(
  value: string | number | Decimal | null | undefined,
  currencyCode: string,
  decimals = 2,
): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  try {
    const dec = value instanceof Decimal ? value : new Decimal(value);
    if (!dec.isFinite()) {
      return '—';
    }
    const rounded = dec.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
    const fixed = rounded.toFixed(decimals);
    const [intPart, fracPart] = fixed.split('.');
    const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const formattedNumber = fracPart !== undefined ? `${withCommas}.${fracPart}` : withCommas;
    return `${currencyCode} ${formattedNumber}`;
  } catch {
    return '—';
  }
}

/**
 * Compare two numeric values cleanly using Decimal equality.
 */
export function decimalsEqual(
  a: string | number | Decimal | null | undefined,
  b: string | number | Decimal | null | undefined,
): boolean {
  const decA = parseDecimal(a instanceof Decimal ? a.toString() : a);
  const decB = parseDecimal(b instanceof Decimal ? b.toString() : b);
  if (decA === null && decB === null) {
    return true;
  }
  if (decA === null || decB === null) {
    return false;
  }
  return decA.equals(decB);
}

/**
 * Convert Decimal to a fixed-precision JS number solely for JSON RPC/insert serialization
 * after all Decimal validation and arithmetic is complete.
 */
export function decimalToPayloadNumber(dec: Decimal, maxDecimals = 3): number {
  return Number(dec.toDecimalPlaces(maxDecimals, Decimal.ROUND_HALF_UP).toFixed(maxDecimals));
}

/**
 * Format an ISO timestamp in the business timezone cleanly.
 */
export type EntryUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

export function getEntryUnitsForBase(baseUnit: BaseUnit): EntryUnit[] {
  if (baseUnit === 'g') return ['g', 'kg'];
  if (baseUnit === 'ml') return ['ml', 'L'];
  return ['pcs'];
}

export function entryUnitToBaseDecimal(
  rawValue: string,
  entryUnit: EntryUnit,
  baseUnit: BaseUnit,
): Decimal | null {
  const dec = parseDecimal(rawValue);
  if (!dec) return null;
  if (baseUnit === 'g' && entryUnit === 'kg') {
    return dec.times(1000);
  }
  if (baseUnit === 'ml' && entryUnit === 'L') {
    return dec.times(1000);
  }
  return dec;
}

export function formatTimestamp(isoString: string | null | undefined, timezone?: string): string {
  if (!isoString) {
    return '—';
  }
  try {
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) {
      return '—';
    }
    return new Intl.DateTimeFormat('en-GB', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: timezone || undefined,
    }).format(date);
  } catch {
    return '—';
  }
}
