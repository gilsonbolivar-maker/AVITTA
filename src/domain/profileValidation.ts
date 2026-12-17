import type { UserProfile } from '../types/avitta';

export interface ProfileValidationErrors {
  name?: string;
  phone?: string;
  email?: string;
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function validateUserProfile(
  draft: Partial<UserProfile>,
  fieldsToCheck: Array<'name' | 'phone' | 'email'> = ['name', 'phone', 'email']
): ProfileValidationErrors {
  const errors: ProfileValidationErrors = {};

  if (fieldsToCheck.includes('name')) {
    const name = (draft.name ?? '').trim();
    if (name.length < 2) {
      errors.name = 'Informe seu nome completo ou como prefere ser chamada.';
    }
  }

  if (fieldsToCheck.includes('phone')) {
    const digits = normalizePhoneDigits(draft.phone ?? '');
    if (digits.length < 8 || digits.length > 15) {
      errors.phone = 'Informe um telefone válido com DDD (8 a 15 dígitos).';
    }
  }

  if (fieldsToCheck.includes('email')) {
    const email = (draft.email ?? '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Informe um endereço de e-mail válido.';
    }
  }

  return errors;
}

export function getMissingProfileFields(
  profile?: UserProfile
): Array<'name' | 'phone' | 'email'> {
  const missing: Array<'name' | 'phone' | 'email'> = [];
  if (!profile) return ['name', 'phone', 'email'];
  if ((profile.name ?? '').trim().length < 2) missing.push('name');
  const digits = normalizePhoneDigits(profile.phone ?? '');
  if (digits.length < 8 || digits.length > 15) missing.push('phone');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((profile.email ?? '').trim())) missing.push('email');
  return missing;
}

export function isProfileComplete(profile?: UserProfile): boolean {
  return getMissingProfileFields(profile).length === 0;
}

export function getFirstName(profile?: UserProfile): string {
  const raw = (profile?.name ?? '').trim();
  if (!raw) return '';
  return raw.split(/\s+/)[0] ?? '';
}
