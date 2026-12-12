/** @jest-environment node */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connectToDatabase } from '../../lib/database';
import { convertExcelToUser } from '../../scripts/extract-excel-users';
import { rosterProjection } from '../../scripts/roster-fields';
import { uploadUsersToMongo } from '../../scripts/upload-users-to-mongo';

jest.mock('../../lib/database', () => ({
  connectToDatabase: jest.fn(),
  COLLECTIONS: { USERS: 'users' },
}));
jest.mock('exceljs', () => ({}));

const row = {
  email: 'Learner@example.test', firstName: 'Test', lastName: 'Learner',
  password: 'old-password', passwordHash: 'old-hash', passwordSetup: { digest: 'old-digest' },
};

it('keeps credentials out of exported and imported roster fields', () => {
  const result = convertExcelToUser({ ...row, 'סיסמה': 'old-password' }, 0);
  expect(result).toMatchObject({ email: row.email, firstName: 'Test', isFirst: true });
  for (const field of ['password', 'passwordHash', 'passwordSetup', 'סיסמה']) {
    expect(result).not.toHaveProperty(field);
    expect(rosterProjection).not.toHaveProperty(field);
  }
});

it('preserves existing account IDs and credentials when importing a legacy roster', async () => {
  const updateOne = jest.fn().mockResolvedValue({});
  jest.mocked(connectToDatabase).mockResolvedValue({
    db: { collection: () => ({ updateOne }) },
  } as unknown as Awaited<ReturnType<typeof connectToDatabase>>);
  const directory = mkdtempSync(join(tmpdir(), 'roster-test-'));
  try {
    const file = join(directory, 'roster.json');
    writeFileSync(file, JSON.stringify({ documents: [{ ...row, _id: 'old-id', isFirst: false }] }));
    await uploadUsersToMongo(file);
    expect(updateOne).toHaveBeenCalledWith(
      { email: 'learner@example.test' },
      { $set: { email: 'learner@example.test', accountEmailKey: 'learner@example.test', firstName: 'Test', lastName: 'Learner' }, $setOnInsert: { isFirst: true } },
      { upsert: true, collation: { locale: 'en', strength: 2 } },
    );
  } finally {
    rmSync(directory, { recursive: true });
  }
});
