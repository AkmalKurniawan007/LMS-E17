// Validasi murni untuk form konsultasi (lead) di web marketing. Aman dipakai di klien maupun server.

export type LeadField = "fullName" | "email" | "phone" | "programInterest";
export type LeadErrorCode = "err_name" | "err_email" | "err_phone" | "err_program";

export type LeadInput = {
  fullName: string;
  email: string;
  phone: string;
  programInterest: string | null;
};

export type LeadValidation =
  | { ok: true; data: LeadInput }
  | { ok: false; errors: Partial<Record<LeadField, LeadErrorCode>> };

const CONTROL_OR_MARKUP = /[\u0000-\u001f\u007f<>]/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Nomor WA ke format internasional tanpa tanda plus (08xx -> 628xx). Null bila tidak valid. */
export function normalizeWhatsAppNumber(value: unknown): string | null {
  const raw = text(value).trim();
  if (raw.length > 32 || !/^\+?[\d\s().-]+$/.test(raw)) return null;
  let digits = raw.replace(/\D/g, "");
  if (digits.startsWith("0")) digits = "62" + digits.slice(1);
  return /^\d{9,15}$/.test(digits) ? digits : null;
}

export function validateLeadInput(raw: { fullName?: unknown; email?: unknown; phone?: unknown; programInterest?: unknown }): LeadValidation {
  const errors: Partial<Record<LeadField, LeadErrorCode>> = {};

  const fullName = text(raw.fullName).trim().replace(/\s+/g, " ");
  if (fullName.length < 2 || fullName.length > 100 || CONTROL_OR_MARKUP.test(fullName)) errors.fullName = "err_name";

  const email = text(raw.email).trim().toLowerCase();
  if (email.length > 254 || !EMAIL.test(email) || CONTROL_OR_MARKUP.test(email)) errors.email = "err_email";

  const phone = normalizeWhatsAppNumber(raw.phone);
  if (!phone) errors.phone = "err_phone";

  const program = text(raw.programInterest).trim();
  if (program && (program.length > 120 || !SLUG.test(program))) errors.programInterest = "err_program";

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, data: { fullName, email, phone: phone!, programInterest: program || null } };
}
