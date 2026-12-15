# Neo Cash AI — Intelligent Financial Ecosystem

Neo Cash AI is a modern, high-performance web application designed for cashless financial management and automated digital transactions across academic institutions. Built with React 19, TypeScript, TanStack Start, Tailwind CSS 4, and Supabase.

---

## 🚀 Key Features

- **Multi-Tenant Academic Setup**: Isolated databases for multiple institutions. Configurable departments, classes, sections, and fee assignments.
- **Advanced Identity Verification**: WebAuthn Biometrics, NID Uploads, and AI-powered Signature Verification (via Gemini).
- **Payment & Ledger System**: Integration with SSLCommerz (Sandbox), automated wallet top-ups, partial fee applications, and cryptographically secure receipts.
- **Role-Based Workflows**: Strictly enforced workflows between Students, Admins, and Heads.
- **Robust Notifications**: Database-driven transactional notifications (via PostgreSQL triggers) tailored to staff and students.
- **Isolated Demo Mode**: A local-only state engine (`useNeoStore`) built-in for presentations and demonstrations without requiring a live backend.

---

## 🛠️ Tech Stack & Architecture

- **Frontend**: React 19 + TypeScript, TanStack React Router, Tailwind CSS 4, shadcn/ui.
- **Backend & APIs**: TanStack Start (Nitro SSR), Cloudflare Workers runtime.
- **Database**: Supabase PostgreSQL with rigorous Row Level Security (RLS).
- **Integrations**: SSLCommerz IPN (Payment), Google Vertex AI (Verification), SimpleWebAuthn.

---

## 📦 Getting Started & Setup

### Prerequisites

- Node.js (v18+)
- Supabase CLI (for running migrations and tests)

### 1. Installation

```bash
git clone <repository-url>
cd neo-cash-clone
npm install
```

### 2. Environment Variables (`.env`)

Create a `.env` file in the project root. **Required variables:**

```env
# Supabase Configuration
VITE_SUPABASE_URL=https://your-supabase-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

# External Services
VITE_VERIFICATION_DEMO_MODE=true
SSLCOMMERZ_STORE_ID=testbox
SSLCOMMERZ_STORE_PASS=qwerty
VERTEX_AI_PROJECT_ID=your-gcp-project
VERTEX_AI_LOCATION=us-central1
```

### 3. Database Migration Order

To set up a fresh Supabase instance, migrations must be executed strictly in chronological order:

1. `20261001000000_phase1_full_schema.sql` (Base Schema & RLS)
2. `20261002000000_phase2_institution.sql` (Provisioning & Roles)
3. `20261003000000_phase3_sslcommerz.sql` (IPN & Validation)
4. `20261004000000_phase4_webauthn.sql` (Biometrics)
5. `20261005000000_phase5_partial_payments.sql` (Approvals Workflow)
6. `20261006000000_phase6_notifications_receipts.sql` (Notifications & Storage)
7. `20261007000000_phase7_signatures.sql` (AI Verification)
8. `20261009000000_phase9_sync_functions.sql` (RPC Definitions)
9. `20261011000000_phase11_academic_roster.sql` (Rosters & Fee Triggers)
10. `20261012000000_phase12_partial_payment_drafts.sql` (App State Machine)
11. `20261013000000_phase13_notifications.sql` (DB Triggers)
12. `20261014000000_phase14_payments_settlement.sql` (Final Ledgers)

### 4. Running the App

**Development:**

```bash
npm run dev
```

**Production Build:**

```bash
npm run build
npm run start
```

---

## 🧪 Testing Commands

Unit and integration tests are handled via Vitest. Ensure you have a local Supabase instance running (`supabase start`) if testing DB functions.

```bash
# Run all tests
npx vitest run

# Run specific domain tests
npx vitest run tests/payments_ipn.test.ts
npx vitest run tests/academic.test.ts
```

---

## 🎨 Demo Mode vs Production Source of Truth

**Demo Mode (`useNeoStore`)**:
By default, the UI utilizes a robust Zustand local-storage store (`src/lib/neo-cash-store.ts`) allowing dynamic role-switching (Student ↔ Admin ↔ Head) and instant UI feedback. **This is strictly isolated and intended for presentations.**

**Production Mode (`useNeoData`)**:
Real data fetching relies on TanStack React Query (`src/hooks/use-neo-data.ts`) connecting to Supabase via `@supabase/supabase-js`.
_Note:_ The UI components have not yet been fully decoupled from `useNeoStore`. See blockers below.

---

## 🚥 Verification Status & Blockers

| Feature                      | Status        | Notes                                                                                                                                                         |
| ---------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| UI Design & Layout           | ✅ Verified   | Responsive, interactive, matches brand palette.                                                                                                               |
| Database Schema & RLS        | ✅ Verified   | Tested via rigorous SQL migrations and pgTap constraints.                                                                                                     |
| Server/RPC Functions         | ✅ Verified   | Built securely in Nitro/Supabase endpoints.                                                                                                                   |
| Authentication Guard         | ✅ Verified   | Middleware route protection is operational.                                                                                                                   |
| **End-to-End Test Runner**   | ⚠️ Unverified | Vitest fails in Vite/Cloudflare environment (`module is not defined`).                                                                                        |
| **Frontend Supabase Wiring** | ❌ Blocked    | `useNeoStore` must be replaced with `useNeoData` across all panels. Requires real Supabase credentials and a running instance for safe E2E verification.      |
| **IPN Webhook Routing**      | ⚠️ Unverified | `server.ts` manually intercepts POST requests, bypassing TanStack Router beta limitations. Unverified locally without a real public IP/tunnel for SSLCommerz. |

---

## License

MIT License.
