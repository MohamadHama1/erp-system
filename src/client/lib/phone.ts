/**
 * A `tel:` link for a number as it was typed. "(0)" in an international number is only dialled
 * inside the country, so it's left out: +46 (0)70… becomes +4670….
 */
export function telOf(phone: string): string {
  const international = phone.trim().startsWith('+');
  const digits = (international ? phone.replace(/\(\s*0\s*\)/, '') : phone).replace(/\D/g, '');
  return `tel:${international ? '+' : ''}${digits}`;
}
