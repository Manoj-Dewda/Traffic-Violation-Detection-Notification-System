/**
 * Indian vehicle registration plate helpers.
 *
 * Standard format: SS DD AAA NNNN, e.g. UP32AB1234 / DL3CAF0001
 *   SS   state code (2 letters)
 *   DD   RTO district code (1-2 digits)
 *   AAA  series (0-3 letters)
 *   NNNN number (1-4 digits, usually zero padded to 4)
 * Bharat series: YY BH NNNN AA, e.g. 22BH1234AA
 */
const STANDARD = /^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}$/;
const BHARAT = /^\d{2}BH\d{4}[A-Z]{1,2}$/;

export function normalizePlate(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function isValidPlate(input: string): boolean {
  const plate = normalizePlate(input);
  return STANDARD.test(plate) || BHARAT.test(plate);
}

/** Human-readable spacing: UP32AB1234 -> "UP 32 AB 1234" */
export function formatPlate(input: string): string {
  const plate = normalizePlate(input);
  const bh = plate.match(/^(\d{2})(BH)(\d{4})([A-Z]{1,2})$/);
  if (bh) return bh.slice(1).join(" ");
  const std = plate.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/);
  if (std) return std.slice(1).filter(Boolean).join(" ");
  return plate;
}
