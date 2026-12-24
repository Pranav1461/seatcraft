# SeatCraft — System Architecture (Stage 1)

**Domain:** Exam Administration & Optimization  
**Users:** Exam cells, invigilators, and academic departments  
**Hosting:** GitHub (source) · Vercel (frontend) · Render (backend API)

---

## 1. Overview
Exam cells usually build seating plans by hand in spreadsheets. That breaks down when classrooms aren't neat rectangles—some benches are broken, pillars block rows, and certain students need ground-floor or aisle seats—while still needing to keep same-subject students and consecutive roll numbers apart.

**SeatCraft** models the physical classrooms, scores every seating plan with a transparent penalty breakdown, and runs an automatic swap-and-improve optimizer. It also supports live seat-swap testing and fast exam-morning fixes without starting over.

---

## 2. System Components
There is no external database; rooms, rules, and rosters are plain JSON and CSV files.

### Frontend (`frontend/` — React + TypeScript + Vite on Vercel)
* **Bench Grid & Room Editor:** Renders each room as a CSS Grid. In Editor mode, clicking a cell cycles its state (`normal → broken → pillar → accessible`).
* **Roster Manager:** Loads 1-click preset rosters (115+ students) or imports/exports `roster.csv`.
* **Live Swap & Penalty Inspector:** Clicking two seats previews the exact score delta (`-40 PTS` / `+100 PTS`) before/after swapping, with conflicting seats highlighted.
* **Exam-Day Utilities:** Instant roll-number lookup across rooms and a `@media print` chart per room.

### Backend (`backend/` — Node.js + Express + TypeScript on Render)
* **REST API:** Stateless endpoints for room management, CSV parsing, scoring, and optimization.
* **Penalty Scorer (`scorer.ts`):** Pure function that checks every seat against its neighbors and room constraints, returning `{ totalPenalty, breakdown, conflicts }`.
* **Auto-Assigner (`optimizer.ts`):**
  1. *Greedy Pass:* Places accessibility-required students into `accessible` seats first, then interleaves remaining students by subject.
  2. *Swap-and-Improve Loop:* Tests pair swaps and keeps any move that lowers the penalty until `0` or convergence.
  3. *Late-Change Fix (`fixAffectedSeats`):* When a bench breaks or a student is added on exam morning, re-seats only impacted/unseated students so the rest of the room stays intact.

### Shared Contracts (`shared/`)
* Single source of truth for `Room`, `CellType`, `Student`, `RuleWeights`, and `PenaltyReport` interfaces so frontend and backend never drift.

---

## 3. Data Models & Penalty Rules

### `Room` (`room.json`)
```json
{
  "id": "room-101",
  "name": "Room 101 — Ground Floor",
  "floor": 0,
  "rows": 6,
  "cols": 8,
  "cells": [
    { "r": 0, "c": 0, "type": "accessible" },
    { "r": 0, "c": 3, "type": "pillar" },
    { "r": 1, "c": 1, "type": "broken" }
  ]
}
```

### `Student` (`roster.csv`)
```csv
rollNo,name,subject,needsAccessible
CS101,Student 01,CS,false
```

### Penalty Weights & Rationale
| Rule | Weight | Why It Matters |
| :--- | :---: | :--- |
| **Unseated student** | `500` | Plan is invalid if any student lacks a usable bench. |
| **Same subject side-by-side** | `100` | Highest copying risk; horizontal neighbors see each other's papers easily. |
| **Accessibility mismatch** | `80` | A student needing ground-floor/aisle access cannot safely use a standard seat. |
| **Same subject front/back** | `50` | Moderate copying risk compared to side-by-side, but still discouraged. |
| **Adjacent roll numbers (same subject)** | `30` | Consecutive roll numbers often know each other or sit together by habit. |

---

## 4. API Endpoints
| Method | Route | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Health check for Render monitoring |
| `GET` | `/api/rooms` | Returns saved/default room layouts |
| `POST` | `/api/rooms` | Validates and saves updated room layouts |
| `POST` | `/api/rosters/parse` | Parses uploaded CSV or returns the 115-student preset |
| `POST` | `/api/score` | Scores a plan and returns conflict coordinates |
| `POST` | `/api/optimize` | Runs greedy placement + swap-and-improve optimization |
| `POST` | `/api/fix-affected` | Re-optimizes only affected seats after a late change |

---

## 5. Key Edge Cases Handled
* **Tight Capacity / Overflow:** Broken benches and pillars are excluded from usable capacity before assignment; any overflow is flagged clearly in the unseated queue (`500` pts/student).
* **Skewed Subject Ratios:** If one subject has >50% of students, perfect separation may be impossible—the optimizer still minimizes conflicts and explains the remaining unavoidable ones.
* **Exam-Morning Disruption:** Marking a seat `broken` moves only that student to the unseated queue and finds the lowest-penalty open seat without reshuffling the whole room.

---

## 6. Repo Structure
```text
seatcraft/
├── frontend/   # React + TypeScript + Vite (Vercel)
├── backend/    # Node.js + Express + TypeScript (Render)
├── shared/     # Shared TS types & default rules
├── data/       # 3 real room JSONs + 115-student preset CSV
└── docs/       # Stage 1 Architecture, Tech Stack, and Diagrams
```
