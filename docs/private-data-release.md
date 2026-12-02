# Credential and student-export cleanup

The MongoDB connection requires `MONGODB_URI`. Store it in the deployment secret store and in a gitignored environment file for local use. Place student exports in an access-controlled location with the institution's retention policy. The repository and Vercel upload rules exclude the top-level `exports/` and `output/` directories.

Roster exports include profile fields only. Importing a roster updates profile fields by email and preserves existing account IDs, credentials, and roles. Newly imported accounts use the [individual password setup flow](account-credentials.md).

## Release sequence for the repository owner

1. Restrict access to the exposed repository and involve the institution's designated security or privacy contact. Review who could access the exports and preserve the relevant access and provider logs.
2. Provision a replacement database credential scoped to the application's database. Update every deployment, background job and authorized local consumer, verify connectivity with the replacement, and revoke the exposed credential. Review Atlas access and activity for the exposure period.
3. Revoke the exposed SMTP app password, configure a replacement in the mail service's secret store, and validate delivery to a designated test mailbox. Password setup and recovery depend on mail delivery.
4. Coordinate a history cleanup across affected branches, tags, cached views, releases and forks. Removing exports in a later commit leaves earlier blobs accessible. Coordinate rewritten refs with collaborators and arrange fresh clones. Repository owners can request assistance from the hosting provider for retained sensitive objects.
5. Before publication, inspect the proposed branch history and deployment artifact for student exports and credential values. Verify that replacement credentials are active and that the old credentials have been revoked.
