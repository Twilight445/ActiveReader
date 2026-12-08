# 🧠 SocSci Flow (ActiveReader 2.0)

**The AI-Powered Intelligent Textbook Reader for Social Science Students.**

![Status](https://img.shields.io/badge/Status-Active_Development-green) ![Tech](https://img.shields.io/badge/Tech-React_|_Vite_|_Gemini_AI-blue) ![Sync](https://img.shields.io/badge/Sync-Firebase_Cloud-orange)

**SocSci Flow** redefines digital reading. It's not just a PDF viewer; it's an **Active Learning Platform**. By combining a high-performance PDF engine with **Google Gemini**, it turns static text into an interactive classroom—generating quizzes, timelines, concept maps, and summaries in real-time as you read.

---

## ✨ Key Features

### 📖 The Smart Reader Engine
*   **Hybrid Rendering**: Seamlessly handles both digital (text-layer) PDFs and scanned textbook pages.
*   **Smart Context**: Automatically converts the last 3-5 pages of reading into context for the AI, even extracting text from images via OCR.
*   **Annotation Tools**:
    *   **Highlighter**: Multi-color highlighting that snaps to text or works freely.
    *   **Paint Mode**: Draw diagrams or circle key points directly on the page.
*   **Manual & Auto Modes**: Choose to finish chapters at your own pace or let the AI prompt you at natural checkpoints.

### 🤖 Gemini AI Tutor
*   **Auto-Generated Activities**:
    *   **🧠 Micro-Quizzes**: MCQ sets to test understanding of the pages you just read.
    *   **🗺️ Concept Maps**: Visual Mermaid.js flowcharts generated instantly to explain complex topics.
    *   **⏳ Timeline Games**: Interactive drag-and-drop history timelines. **(Toggleable in Settings)**
*   **🍌 "Nano Banana" Visualization**: The AI imagines a visual scene to represent abstract concepts and generates a prompt for image creation.
*   **📝 Quick Recap**: Concise, bullet-pointed summaries appear after each activity for rapid review. Now scrollable for easy reading on any screen.

### ⚙️ Customizable Learning
*   **Feature Toggles**: Enable or disable specific activities like Timeline Games via the Settings menu.
*   **AI Flexibility**: Choose your preferred AI provider (Gemini, Pawan, etc.) and configure context limits.

### ☁️ Robust Cloud Sync (Firebase)
*   **Cross-Device Harmony**: Start reading on your laptop, continue on your tablet.
*   **Full Data Sync**: Syncs your:
    *   📚 Library & Reading Progress
    *   🖊️ Highlights & Notes
    *   🏆 XP, Level & Streaks
    *   🧠 Saved Activities (PDF/EPUB files and image galleries stay on the device)
*   **Batch Auto-Save**: Optimized background syncing ensures your data is safe without freezing the UI.

### 📓 The Notebook
A dedicated "Second Brain" for every book:
*   **Summaries Tab**: Review your typed notes.
*   **Highlights Tab**: Browse all your color-coded highlights.
*   **Activities Tab**: Replay any quiz or map you favorited.
*   **Gallery Tab**: View all AI-generated concept images for the book.

---

## 🛠️ Tech Stack & Architecture

*   **Frontend**: React 19, Vite, Tailwind CSS.
*   **State Management**: Zustand (with Persistence & Batched Updates).
*   **AI Engine**: Gemini REST API with current Flash/Flash-Lite model selection, retries, and optional configured Pawan providers.
*   **Backend / Sync**: Firebase Authentication and private, owner-scoped Firestore synchronization.
*   **PDF Core**: `react-pdf` with custom canvas layers.
*   **Visualizations**: `mermaid` (Graphs), `framer-motion` (Animations).

---

## 🚀 Getting Started

### 1. Prerequisites
*   Node.js 22.12+
*   npm or yarn

### 2. Installation

```bash
# Clone the repository
git clone https://github.com/Twilight445/ActiveReader.git

# Enter directory
cd ActiveReader

# Install dependencies
npm install
```

### 3. Configuration (.env)

Create a `.env` file in the root directory. You will need API keys for the AI and Firebase services.

```env
# Google Gemini AI (Required)
VITE_GEMINI_API_KEY=your_gemini_key_here

# Firebase Configuration (Required for Sync)
VITE_FIREBASE_API_KEY=your_firebase_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
VITE_FIREBASE_STORAGE_BUCKET=your_project.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=your_sender_id
VITE_FIREBASE_APP_ID=your_app_id
```

### 4. Run Locally

```bash
npm run dev
```

Open `http://localhost:5176` to start reading!

---

## 🤝 Contributing

We welcome contributions! Please fork the repo and create a Pull Request.

**Roadmap**:
*   [ ] Local LLM Support (Ollama).
*   [ ] Social Features (Classroom Groups).
*   [ ] Native Mobile Wrapper (Capacitor).

---

**Built with ❤️ for Students.**


## Verification and deployment

Run `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`. Deploy the generated `dist/` directory. Vercel uses the included Freepik rewrite. Other hosts need an equivalent route for Freepik image generation.

Readers can enter provider keys in Settings. Vite embeds `VITE_*` variables in the public client bundle, so use per-user keys for a shared deployment. Gemini Auto starts with `gemini-3.5-flash-lite`, retries transient failures with backoff, and attempts other compatible Flash models using the same key. A legacy `gemini-2.5-flash` setting migrates to Auto. Use Settings → API Keys → Test Gemini connection to verify actual generation, or Load available models to list supported models. A specific selected model is pinned; use Auto to enable model fallback. Other AI providers are only used automatically when configured. Google HTTP 503 means temporary service unavailability; the app cannot guarantee availability during an outage. Optional AI chapter detection is off by default to avoid extra API calls while opening books. Open the Firebase setup guide before enabling cloud sync with personal data.

The browser regression test exercises desktop reading, mobile quiz generation, provider failures, and scanned PDFs using generated books and simulated AI responses. With Python packages `playwright` and `reportlab` installed, run `playwright install chromium`, build the app, then run `python tests/browser_smoke.py`. Set `CHROMIUM_PATH` to use an existing Chromium executable.
