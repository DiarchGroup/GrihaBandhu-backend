/**
 * Minimal {{var}} interpolation — no template-engine dependency.
 * Unknown placeholders are left untouched so a missing var is visible, not silent.
 */
export function renderTemplate(
  template: string,
  vars: Record<string, unknown> = {},
): string {
  return template.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (match, key: string) => {
    const value = vars[key];
    if (value === undefined || value === null) return match;
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') {
      return String(value);
    }
    return JSON.stringify(value);
  });
}
