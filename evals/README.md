# Michael release evaluations

The Michael evals workflow runs on pushes and pull requests targeting dev. It starts the real Next.js routes with a fresh MongoDB service, two synthetic accounts and a temporary OpenAI vector store. The workflow uses the repository secret OPENAI_API_KEY and deletes its uploaded fixtures afterward.

The 46 cases cover Hebrew and English tutoring, guarded homework hints, multi-turn context, equivalent and incorrect SQL submissions, chat and attachment ownership, instructor roles and source visibility. Grading scores are provisional targets for synthetic answers. Lecturer calibration against reviewed work is a separate measurement.

Promptfoo writes each case, assertion result and response to the Michael eval results artifact. Inspect failures before changing a threshold. The checked-in workflow has the reproducible seed, runtime and CLI commands. Use a fresh loopback database for each run because grading creates private drafts.

## Course file visibility

The file manager at `/entities/file-search` lets an administrator release course material or restrict a new upload to one assignment. The server reads the course identifier from MICHAEL_COURSE_ID, defaulting to sql-course. Existing unclassified materials require an explicit release before student retrieval. The lecturer preflight is on the assignment publication screen, and its latest report can be reopened there.
