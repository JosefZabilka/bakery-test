// Live password rules on sign-up and new password (same as the API: ≥ 8 chars, a letter, a digit).
export type PasswordRule = { key: 'length' | 'letter' | 'digit'; label: string; ok: boolean };

export function passwordRules(password: string): PasswordRule[] {
  return [
    { key: 'length', label: 'Aspoň 8 znaků', ok: [...password].length >= 8 },
    { key: 'letter', label: 'Aspoň jedno písmeno', ok: /\p{L}/u.test(password) },
    { key: 'digit', label: 'Aspoň jedna číslice', ok: /\d/.test(password) },
  ];
}

export function passwordOk(password: string): boolean {
  return passwordRules(password).every((r) => r.ok);
}

/** Token from the e-mail link: `#token=…` (never sent to the server in the URL, no referrer leak). */
export function tokenFromHash(hash: string): string | null {
  const t = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return t && t.length >= 10 ? t : null;
}
