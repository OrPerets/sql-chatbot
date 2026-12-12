# Michael - SQL Teaching Assistant

An AI-powered SQL teaching assistant platform designed to help students master database queries through interactive learning, personalized homework assignments, and intelligent AI analysis.


## Project Overview

Michael is a comprehensive web-based learning platform that provides:

- **Interactive SQL Chat Assistant**: Real-time AI-powered chat interface that helps students learn SQL through conversation and guided assistance
- **Homework Management System**: Create, assign, and grade SQL homework assignments with automatic grading capabilities
- **Student Profiling & Analytics**: Track student progress, analyze learning patterns, and identify areas for improvement using AI-powered analysis
- **Admin Dashboard**: Comprehensive administrative interface for managing students, homework, datasets, and system analytics
- **AI-Powered Learning Insights**: Automatic analysis of student behavior, performance trends, and knowledge gaps using OpenAI's GPT models
- **Practice Mode**: Interactive SQL practice sessions with immediate feedback
- **Voice Interface**: Voice-enabled interactions for enhanced accessibility

### Technology Stack

- **Framework**: Next.js 14 (React 18)
- **Language**: TypeScript
- **Database**: MongoDB
- **AI Integration**: OpenAI Responses API (`gpt-6-luna` for tutor chat, `gpt-5.4` for admin/evals)
- **SQL Execution**: sql.js
- **UI Libraries**: Styled Components, React Three Fiber (3D avatars), Monaco Editor (code editor)
- **Testing**: Jest, Playwright, React Testing Library

## Installation Guide

### Prerequisites

- **Node.js**: Version 18 or higher
- **npm** or **yarn**: Package manager
- **MongoDB**: Access to a MongoDB instance (local or cloud)
- **OpenAI API Key**: For AI assistant functionality

### Step 1: Clone the Repository

```bash
git clone <repository-url>
cd sql-chatbot
```

### Step 2: Install Dependencies

```bash
npm install
```

### Step 3: Environment Configuration

Create a `.env.local` file in the project root directory:

```bash
cp .env.example .env.local
```

Configure the following environment variables in `.env.local`:

```bash
# OpenAI API Configuration
OPENAI_API_KEY=your_openai_api_key_here
OPENAI_API_MODE=responses
OPENAI_MODEL=gpt-6-luna
OPENAI_VECTOR_STORE_ID=
OPENAI_ASSISTANT_ID_GPT5=
USE_GPT5_ASSISTANT=false
OPENAI_VOICE_MODE=chained
OPENAI_VOICE_RESPONSE_MODEL=gpt-6-luna
OPENAI_VOICE_TRANSCRIPTION_MODEL=gpt-4o-transcribe
OPENAI_VOICE_TTS_MODEL=gpt-4o-mini-tts

# Database Configuration
MONGODB_URI=mongodb://127.0.0.1:27017
DB_NAME=your_database_name

# Feature Flags (optional)
FEATURE_VOICE=1
```

See the [credential and student-export release steps](docs/private-data-release.md) before promoting a branch containing historical exports.

**Important**: 
- Replace all placeholder values with your actual credentials
- Never commit `.env.local` to version control
- The `.env.local` file is already included in `.gitignore`

### Step 4: Database Setup

If you're setting up a new database instance, run the database setup script:

```bash
npm run setup-database
```

This script will:
- Create necessary database collections
- Set up indexes for optimal performance
- Validate the database connection

### Step 5: Run the Development Server

Start the development server:

```bash
npm run dev
```

The application will be available at `http://localhost:3000`

### Step 6: Verify Installation

1. Open your browser and navigate to `http://localhost:3000`
2. You should see the login page
3. If everything is configured correctly, you should be able to access the application

## Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build for production
- `npm run start` - Start production server
- `npm run lint` - Run ESLint
- `npm test` - Run Jest tests
- `npm run test:watch` - Run tests in watch mode
- `npm run test:coverage` - Run tests with coverage report
- `npm run test:e2e` - Run Playwright end-to-end tests
- `npm run test:component` - Run component tests
- `npm run test:api` - Run API tests
- `npm run setup-database` - Set up database collections and indexes
- `npm run verify-deployment` - Verify deployment configuration
- `npm run cleanup-tokens` - Clean up expired tokens
- `npm run maintenance` - Run maintenance tasks

### Chromium browser tests

The full suite signs in synthetic students and lecturers against a disposable, loopback MongoDB instance. With that instance running on port 27018, run the following in a subshell:

```sh
(
  set -e
  export MONGODB_URI=mongodb://127.0.0.1:27018
  export GRADING_E2E_MONGODB_URI="$MONGODB_URI" DB_NAME=sql_chatbot_grading_test
  export AUTH_SESSION_SECRET=disposable-browser-test-session-secret OPENAI_API_KEY=synthetic-browser-test-key
  npx playwright install chromium
  npm run test:e2e -- --project=chromium --workers=1
)
```

Playwright starts the app on port 3107. To match CI, build with `NEXT_PUBLIC_INTERACTIVE_LEARNING=1 NEXT_PUBLIC_QUERY_VISUALIZER=1 npm run build` in the same subshell, then run the tests with `PLAYWRIGHT_USE_BUILD=1`.

## Project Structure

```
sql-chatbot/
├── app/                    # Next.js app directory (pages, components, API routes)
│   ├── api/               # API endpoints
│   ├── components/        # React components
│   └── [routes]/          # Application routes
├── lib/                   # Core libraries and services
│   ├── database.ts        # MongoDB connection and utilities
│   ├── ai-analysis.ts     # AI analysis engine
│   ├── homework.ts        # Homework service
│   └── ...                # Other service modules
├── scripts/               # Utility scripts
├── docs/                  # Documentation
├── public/                # Static assets
└── __tests__/             # Test files
```

## Features Documentation

For detailed documentation on specific features, see the `docs/` directory:

- [Database Setup](./docs/database-setup.md) - Database configuration and migration
- [Sprint 2 Implementation](./docs/sprint2-implementation.md) - Student profiling system
- [Sprint 3 Implementation](./docs/sprint3-implementation.md) - AI-powered knowledge score updates
- [Conversation Summary System](./docs/conversation-summary-system.md) - AI conversation analysis
- [Admin Panel Enhancement](./docs/admin-panel-enhancement.md) - Admin dashboard features
- [Responses API Runbook](./docs/responses-api-runbook.md) - rollout, monitoring, rollback
- [OpenAI Capability Roadmap](./docs/openai-capability-roadmap.md) - recommended features, tools, and skills roadmap

## Interactive Learning

The Interactive Learning experience lives at `/interactive-learning` and is behind a feature flag.

### Enable the feature

Set the following in your `.env.local`:

```bash
NEXT_PUBLIC_INTERACTIVE_LEARNING=1
```

### PDF source and manifest

- PDFs live under `docs/pdfs/` and are served via `/api/learning/pdfs/[filename]`.
- The manifest that maps PDFs to weeks/concepts is defined in `lib/learning-content.ts`.
- To add a new PDF, place it in `docs/pdfs/` and add an entry to `BASE_LEARNING_PDFS`.

### Notes export

Students can export their notes from the Interactive Learning page. The export endpoint is
`GET /api/learning/notes/export?userId=...`, returning a JSON file with all notes for the user.

### PDF summaries with Michael

Students can generate PDF summaries (full or highlights) directly from Interactive Learning:

- `POST /api/learning/summarize` with `{ userId, pdfId, summaryMode }` to generate and persist a summary.
- `GET /api/learning/summaries?userId=...&pdfId=...&summaryMode=...` to load the latest stored summary.

For performance, the summarization flow limits input to the first 12k characters of extracted PDF
text and reports when truncation is applied.

## Troubleshooting

### Database Connection Issues

If you encounter database connection errors:

1. Verify your MongoDB connection string is correct
2. Ensure your IP address is whitelisted (for MongoDB Atlas)
3. Check that your database credentials are valid
4. Verify network connectivity

### OpenAI API Issues

If the AI assistant is not working:

1. Verify your `OPENAI_API_KEY` is set correctly
2. Verify `OPENAI_API_MODE=responses`
3. Check your OpenAI account has available credits
4. Ensure the API key has proper permissions

### Port Already in Use

If port 3000 is already in use:

```bash
# Kill the process using port 3000 (macOS/Linux)
lsof -ti:3000 | xargs kill -9

# Or specify a different port
PORT=3001 npm run dev
```

## Contributing

1. Create a feature branch
2. Make your changes
3. Write/update tests
4. Ensure all tests pass (`npm test`)
5. Submit a pull request

## License

See the [LICENSE](./LICENSE) file for details.
