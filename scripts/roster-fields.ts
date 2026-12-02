// A roster describes learners. Account credentials and verification data belong only in the user store.
const rosterFields = [
  '_id', 'id', 'email', 'name', 'firstName', 'lastName', 'studentIdNumber',
  'year', 'semester', 'class', 'classId', 'isFirst',
] as const;

export const rosterProjection = Object.fromEntries(rosterFields.map(key => [key, 1]));

export function selectRosterFields<T extends { email: string }>(record: T) {
  const fields = Object.entries(record).filter(([key]) => Object.hasOwn(rosterProjection, key));
  return { ...Object.fromEntries(fields), email: record.email };
}
