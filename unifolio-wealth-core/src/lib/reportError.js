import { writeAudit } from '@/lib/auditLog';

/**
 * Structured error reporter. In development: console.error. In production:
 * fire-and-forget audit log. Never throws.
 *
 * @param {string} context - Short tag identifying the call site, e.g. 'LiveDataContext.stockApiFetch'
 * @param {unknown} err
 */
export function reportError(context, err) {
  const message = err?.message || String(err);
  if (import.meta.env.DEV) {
    console.error(`[${context}]`, message, err);
  } else {
    writeAudit('runtime_error', { context, message });
  }
}
