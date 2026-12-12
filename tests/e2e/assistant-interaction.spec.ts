import { expect, test } from '@playwright/test';

const learner = { id: 'chat-learner', email: 'learner@example.test', name: 'Test Learner' };

test.describe('Assistant interaction', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(user => {
      localStorage.setItem('currentUser', JSON.stringify(user));
    }, learner);
    await page.route('**/api/responses/sessions', route => route.fulfill({
      json: { mode: 'responses', sessionId: 'sess_test', responseId: 'resp_bootstrap' },
    }));
    await page.route('**/api/user-points?*', route => route.fulfill({ json: { points: 0 } }));
    await page.route('**/api/audio/tts', route => route.fulfill({ status: 204 }));
    await page.route('**/api/users/balance?*', route => route.fulfill({ json: { coins: 3 } }));
    await page.route('**/api/users/coins?*', route => route.fulfill({ json: { status: 'OFF' } }));
    await page.route('**/api/chat/sessions?*', route => route.fulfill({ json: [] }));
    await page.route('**/api/chat/sessions', route => route.fulfill({ json: { _id: 'chat_test' } }));
    await page.route('**/api/chat/sessions/chat_test/messages', route => route.fulfill({ json: {} }));
    await page.goto('/entities/basic-chat');
  });

  test('enables sending when the learner enters a message', async ({ page }) => {
    const input = page.getByRole('textbox', { name: "הודעה לצ'אט" });
    const send = page.getByRole('button', { name: 'שלח הודעה' });
    await expect(input).toBeEditable();
    await expect(send).toBeDisabled();
    await input.fill('How does a JOIN work?');
    await expect(send).toBeEnabled();
  });

  test('sends the request and renders the streamed response', async ({ page }) => {
    const question = 'How does a JOIN work?';
    const answer = 'A JOIN combines rows from two tables.';
    const events = [
      { type: 'response.created', responseId: 'resp_answer' },
      { type: 'response.output_text.delta', delta: 'A JOIN combines ' },
      { type: 'response.output_text.delta', delta: 'rows from two tables.' },
      { type: 'response.completed', responseId: 'resp_answer', outputText: answer },
    ];
    await page.route('**/api/responses/messages', route => route.fulfill({
      contentType: 'application/x-ndjson',
      body: events.map(event => JSON.stringify(event)).join('\n') + '\n',
    }));
    const request = page.waitForRequest(req =>
      new URL(req.url()).pathname === '/api/responses/messages' && req.method() === 'POST');
    const input = page.getByRole('textbox', { name: "הודעה לצ'אט" });
    await input.fill(question);
    await input.press('Enter');

    expect((await request).postDataJSON()).toMatchObject({
      sessionId: 'sess_test', chatId: 'chat_test', userEmail: learner.email, content: question, stream: true,
    });
    await expect(page.getByText(question, { exact: true })).toBeVisible();
    await expect(page.getByText(answer, { exact: true })).toBeVisible();
  });

  test('selects a composer command with Enter and can remove it', async ({ page }) => {
    const input = page.getByRole('textbox', { name: "הודעה לצ'אט" });
    await input.fill('@explain');
    await expect(page.getByRole('option', { name: /@explain/ })).toBeVisible();
    await input.press('Enter');
    const remove = page.getByRole('button', { name: 'הסר הסבר שלב-שלב' });
    await expect(input).toHaveValue('');
    await expect(remove).toBeVisible();
    await expect(page.getByRole('button', { name: 'שלח הודעה' })).toBeEnabled();
    await remove.click();
    await expect(page.getByRole('button', { name: 'שלח הודעה' })).toBeDisabled();
  });
});

test('uploads a file and displays it in the course file list', async ({ page }) => {
  let uploadedFile: { file_id: string; filename: string; status: string } | undefined;
  await page.route('**/api/responses/files', async route => {
    if (route.request().method() === 'POST') {
      const request = route.request();
      const form = await new Response(new Uint8Array(request.postDataBuffer()!), {
        headers: { 'content-type': request.headers()['content-type'] },
      }).formData();
      const file = form.get('file') as File;
      uploadedFile = { file_id: 'file_test', filename: file.name, status: 'completed' };
      await route.fulfill({ json: { mode: 'responses', fileId: uploadedFile.file_id, vectorStoreId: 'vs_test' } });
      return;
    }
    await route.fulfill({ json: { mode: 'responses', files: uploadedFile ? [uploadedFile] : [], vectorStoreId: 'vs_test' } });
  });

  await page.goto('/entities/file-search');
  await expect(page.getByText('Attach files to test file search')).toBeVisible();
  await page.getByLabel('Attach files', { exact: true }).setInputFiles({
    name: 'joins.txt', mimeType: 'text/plain', buffer: Buffer.from('SQL JOIN notes'),
  });
  await expect(page.getByText('joins.txt', { exact: true })).toBeVisible();
  await expect(page.getByText('completed', { exact: true })).toBeVisible();
});

test.describe('SQL query visualizer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/visualizer');
    await page.getByTitle('ערוך שאילתה').click();
  });

  test('runs a query and displays the filtered rows and selected column', async ({ page }) => {
    await page.getByRole('textbox').fill("SELECT full_name FROM customers WHERE city = 'Haifa'");
    await page.getByRole('button', { name: 'שמור והפעל' }).click();
    await page.getByRole('button', { name: /הקרנת עמודות/ }).click();
    const result = page.getByRole('region', { name: 'Final result rows' });
    await expect(result.getByRole('columnheader')).toHaveCount(1);
    await expect(result.getByRole('row')).toHaveCount(2);
    await expect(result.getByRole('cell', { name: 'Daniel Levi' })).toBeVisible();
  });

  test('explains an invalid query and prevents it from being applied', async ({ page }) => {
    await page.getByRole('textbox').fill('SELECT FROM');
    await expect(page.getByRole('dialog').getByRole('alert')).toContainText(/parse|syntax|expected/i);
    await expect(page.getByRole('button', { name: 'שמור והפעל' })).toBeDisabled();
  });
});
