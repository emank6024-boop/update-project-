<div align="center">

# PakLingo AI

**Empowering Every Pakistani Through AI, Language, and Accessibility**

A multilingual AI super-app bringing healthcare guidance, legal information, agricultural advisory, government services, education, document OCR, and live regional translation across Pakistan's languages.

</div>

---

## Core Modules & Capabilities

| Module | What it does |
|---|---|
| **AI Assistant** | Context-aware conversations with streaming, edit/resend, stop generation, image/file attachments, voice input, and LaTeX math rendering |
| **Medical Assistant** | General health guidance, symptom triage advice, lab/prescription explanation, medicine info, preventive care, and Rescue 1122 / Edhi emergency escalation |
| **Legal Assistant** | Pakistani legal guidance, contract & notice explanation, property/inheritance info, citizen rights, and regional terminology |
| **Farmer Assistant** | Crop advisory, leaf/crop image disease analysis, pest guidance, fertilizer schedules, and agricultural guidance (explicitly marking live weather/mandi/scheme lookup portals) |
| **Government Assistant** | NADRA, Passport, BISP 8171, FBR, and citizen document explanations with verified official portal links |
| **AI Teacher & Student Dashboard** | Curriculum lessons, step-by-step solver, interactive quizzes, audio flashcards, study plan checklists, personal notes CRUD, and quiz performance tracking |
| **Faculty Studio (RBAC)** | Role-protected educator workspace for lesson plans, rubrics, exam question banks, lecture outlines, and assignment sheets with Markdown export |
| **OCR & Document Intelligence** | Extracts, summarizes, and translates JPG/PNG/WebP/PDF files (up to 10 MB) with copy and `.txt` report download |
| **Live Translator & Voice Studio** | 11-language translation (with Auto-Detect and Roman phonetics), Speech-to-Text, and Text-to-Speech |
| **Pakistan Sign Language (PSL)** | Gesture breakdowns and photo/webcam PSL sign recognition |
| **Fact-Check / Fake News Detector** | Verifies claims, URLs, and viral screenshots against verified advisories |
| **Admin Portal (`/admin`)** | Disk-persisted analytics, user management, role updates, system health, and security settings |

## Accessibility & Multilingual Support

Supported across **11 languages** with automatic RTL/LTR layout and font switching:
- English (`en`), Urdu (`ur`), Roman Urdu (`roman_ur`), Punjabi (`pa`), Sindhi (`sd`), Pashto (`ps`), Balochi (`bal`), Saraiki (`skr`), Hindko (`hnd`), Kashmiri (`ks`), and Brahui (`brh`)

Accessibility controls (persisted per user/session):
- High Contrast Mode, Simple UI Mode, Font Size (`small` / `medium` / `large`), Screen Reader Mode, Reduced Motion, Voice Feedback, and Speech Rate (`0.7x` – `1.4x`).

## Architecture & Persistence

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS v4, KaTeX, Lucide React
- **Backend:** Express + TypeScript (`server.ts` on port `3000`)
- **AI Engine:** Server-side Google Gemini SDK (`@google/genai`)
- **Data Persistence:** Server-side JSON stores (`data/admin-store.json` and `data/workspace-store.json`) plus browser `localStorage` fallback for unauthenticated guest sessions (local workspace mode; Firebase setup was declined)
- **Authentication & RBAC:** Verified Google ID token sign-in, email sign-up/sign-in with salted password hashes, least-privilege `student` registration role, role-protected `faculty` endpoints (`/api/teacher/faculty-generate`, `/api/workspace/faculty-resources`), and first-run `/admin` account bootstrap with HMAC-signed tokens.

## Getting Started

### Environment Variables (`.env.example`)

Configure server secrets cleanly via environment variables or `.env`:

```bash
GEMINI_API_KEY=your_gemini_api_key_here
SESSION_SECRET=your_random_session_secret
JWT_SECRET=your_jwt_secret
ADMIN_PASSCODE=optional_bootstrap_passcode
```

### Run & Build

```bash
npm install
npm run dev      # Development server (Express + Vite on port 3000)
npm run build    # Production frontend bundle
npm run start    # Production server
```