# Account setup and migration

Configure `NEXT_PUBLIC_BASE_URL` with the public HTTPS origin and `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` and `SMTP_FROM` with the mail provider. Production links use this configured origin. SMTP must support TLS with a trusted certificate. Keep `AUTH_SESSION_SECRET` in the deployment secret store.

Deploy the new app and roster writers before running the migration. New or imported accounts start without a password. The admin creation screen emails an individual setup link. Roster imports do not send mail. Students can request their own links from the first-login/reset button. Homework self-enrollment verifies ownership of the email address before granting access. If an admin sees a delivery failure after creating an account, use the send-link button on that existing account.

Set the intended `MONGODB_URI` and `DB_NAME` in the execution environment. Preview the affected counts with the first command. Run the second during rollout to convert stored personal passwords to salted scrypt hashes, retire the shared roster passwords, invalidate legacy plaintext reset tokens and create the new indexes.

```sh
npx ts-node --project tsconfig.scripts.json scripts/migrate-password-credentials.ts
npx ts-node --project tsconfig.scripts.json scripts/migrate-password-credentials.ts --apply
```

Rows that change concurrently are skipped. Rerun until the dry run reports zero legacy credentials and tokens. The command prints counts and sends no email. Personal passwords also upgrade at successful login. Students formerly using a shared password must choose an individual password through their email. Older reset links need to be requested again. Only the latest link can be redeemed, once, within one hour. Choosing a new password revokes older authenticated sessions. Test a complete round trip with a designated mailbox during deployment.
