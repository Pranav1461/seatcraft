# SeatCraft — Tech Stack & Reasons (Stage 1)

Every tool in SeatCraft was picked to keep the codebase modular, fast to test, and easy to deploy with **no database**.

---

## 1. Frontend (Hosted on Vercel)
| Tool | Why We Use It |
| :--- | :--- |
| **React + TypeScript** | Clean component separation for the Bench Grid, Room Editor, Roster Panel, and Penalty Inspector. TypeScript catches mismatched room/student data shapes at compile time. |
| **Vite** | Near-instant dev server and fast production builds for Vercel. |
| **CSS Grid** | Chosen over HTML5 `<canvas>` because classrooms are discrete `rows × cols` grids. CSS Grid makes cell clicking, responsive resizing, accessibility badges, and text rendering straightforward. |
| **`@media print` CSS** | Turns the live room grid directly into a clean, ink-friendly printable seating chart without needing a separate PDF library. |

---

## 2. Backend (Hosted on Render)
| Tool | Why We Use It |
| :--- | :--- |
| **Node.js + Express (TypeScript)** | Lightweight REST API that runs the scoring and optimization loops cleanly and parses uploaded CSV rosters. |
| **Vitest** | Fast unit tests for `scorer.ts` and `optimizer.ts`, letting us verify every penalty rule and edge case before connecting the UI. |
| **Plain JSON & CSV Files** | Keeps the system zero-database as required: room layouts, rule weights, and rosters are portable files anyone can read, edit, or back up. |

---

## 3. Hosting & Workflow
| Service | Role |
| :--- | :--- |
| **GitHub** | Monorepo (`frontend/`, `backend/`, `shared/`, `data/`, `docs/`) with automatic deploys on push. |
| **Vercel** | Hosts the React + Vite frontend with zero-config previews and HTTPS. |
| **Render** | Hosts the Node.js + Express API service. |
