# SeatCraft

SeatCraft is an exam seating plan tool for college exam cells and invigilators.

Most colleges still make seating charts by hand in spreadsheets, which gets messy once you have broken benches, pillars, accessible seats, and paper sets. With SeatCraft, you map your actual rooms, upload a simple CSV of student names and subjects, and let it build and score the plan in a few milliseconds. If something changes on exam morning, you can swap seats or fix a broken bench without starting over.

## What it does

- **Seating Dashboard (Planner):** Shows each room as a grid with color-coded subjects (including auto-colors for extra subjects from your CSV), paper sets (`Set A–D`), and row/column seat numbers (`R1C1`). Hovering a second seat previews how the penalty score changes before you swap. Includes `Ctrl+Z`/`Ctrl+Y` undo/redo, `Ctrl+K` cross-room search, filters, and print views for one room or all rooms.
- **Room Editor:** Paint benches as `Normal`, `Broken`, `Pillar`, or `Accessible` (or click to cycle through them). You can resize rooms, add new classrooms, duplicate an existing layout with a new name, delete rooms, and export `rooms.json`.
- **Rosters:** Upload a simple 2-column CSV (`Name,Subject & Paper Set`, like `Vikram Reddy,CS - Set A`). SeatCraft strips Excel UTF-8 BOMs, handles commas inside quotes, auto-generates IDs (`CS-101`, `EC-101`, …), and keeps working with the older 4-column format. You can also toggle accessibility `[A]` inline, remove students, clear the roster, or reload the 115-student demo preset. Everything stays saved in `localStorage`.
- **Compare:** Score SeatCraft's plan against a sequential baseline or upload a past hand-made seating CSV (`6-, 7-, or 8-column` formats).
- **Alerts & Logs:** Shows active rule conflicts, `Insufficient space` warnings when a roster doesn't fit, and a timestamped activity log you can export as JSON.
- **Settings:** Adjust penalty weights live (including `Same Paper Set`), pick optimizer depth (`1k`, `2.5k`, `6k`), toggle Dark/Light mode, compact grid, or coordinate labels, and customize the print header.

## Stack

- **Frontend:** React 19, TypeScript, Vite 6, CSS Grid, `@media print`
- **Backend:** Node.js 20+, Express 4, TypeScript, Vitest (`11` passing tests)
- **Shared code (`shared/`):** Shared types, penalty scorer (`O(1)` delta scoring), and CSV parser used by both frontend and backend
- **Data:** No database — just JSON/CSV files and browser `localStorage`

## Folder layout

```text
seatcraft/
├── frontend/          # React + Vite app
├── backend/           # Express API
├── shared/            # Types, scorer.ts, and csv.ts
├── data/
│   ├── rooms.json         # 3 sample classrooms (124 usable seats)
│   ├── preset_115.csv     # 115-student sample roster
│   └── roster_300.csv     # 300 unique students, 5 subjects, Set A–D
├── prototype/         # Stage 2 wireframe prototype
├── docs/              # Architecture, diagrams, and final report
└── render.yaml        # Render config for the backend
```

## Run it locally

```bash
# Terminal 1 — Backend (http://localhost:4000)
cd backend
npm install
npm test
npm run build
npm start

# Terminal 2 — Frontend (http://localhost:5173)
cd frontend
npm install
npm run dev
```

## CSV format

```csv
Name,Subject & Paper Set
Vikram Reddy,CS - Set A
Priya Chauhan,EC - Set A
Neha Nair,ME - Set A
Ishita Kulkarni,IT - Set A
```

It also accepts formats like `CS / Set B`, `CS (Set C)`, or just `CS` (it assigns `Set A–D` automatically).

## Docs

- [Architecture](docs/ARCHITECTURE.md)
- [Tech Stack](docs/TECH_STACK.md)
- [Diagrams](docs/DIAGRAMS.md)
- [Stage 2 Wireframe Prototype](prototype/index.html)
- [Stage 3 Notes](docs/STAGE3_NOTES.md)
- [Final Report](docs/FINAL_REPORT.md)
