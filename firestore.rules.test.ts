// Verification matrix for SeedShelf Firestore security rules (Dirty Dozen invariants)
export const DIRTY_DOZEN_CASES = [
  { id: 1, name: 'Unverified email blocked on private profile create', expected: 'PERMISSION_DENIED' },
  { id: 2, name: 'Self-assigned admin role blocked on private profile create', expected: 'PERMISSION_DENIED' },
  { id: 3, name: 'Unverified admin email spoof blocked on admin read', expected: 'PERMISSION_DENIED' },
  { id: 4, name: 'Ghost field injection blocked by hasOnly allowlist', expected: 'PERMISSION_DENIED' },
  { id: 5, name: 'Owner UID spoofing blocked on torrent create', expected: 'PERMISSION_DENIED' },
  { id: 6, name: 'Path variable ID poisoning blocked by isValidId', expected: 'PERMISSION_DENIED' },
  { id: 7, name: 'Unbounded or non-string tracker array blocked', expected: 'PERMISSION_DENIED' },
  { id: 8, name: 'Cross-user PII read on usersPrivate blocked', expected: 'PERMISSION_DENIED' },
  { id: 9, name: 'Unapproved torrent list query by non-owner blocked', expected: 'PERMISSION_DENIED' },
  { id: 10, name: 'Forged client timestamp blocked by request.time check', expected: 'PERMISSION_DENIED' },
  { id: 11, name: 'Non-admin approval escalation on torrent update blocked', expected: 'PERMISSION_DENIED' },
  { id: 12, name: 'Non-admin update on handled takedown report blocked', expected: 'PERMISSION_DENIED' },
] as const;
