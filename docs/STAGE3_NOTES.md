# SeatCraft — Stage 3: What Works & What Is Left

## What Works So Far (End-to-End)
1. **Shared Data Models & Sample Data (`shared/`, `data/`):**
   - 3 mapped classrooms (`Room 101`, `Room 102`, `Lab 201`) with broken benches, pillars, and accessible seats.
   - 115-student preset roster across 3 subjects (`CS`, `EC`, `ME`) with accessibility flags.
2. **Backend Engine & API (`backend/`):**
   - `scorer.ts`: Computes total penalty and exact conflict coordinates (`unseated`, `sameSubjectSide`, `sameSubjectFrontBack`, `adjacentRoll`, `accessibilityMismatch`).
   - `optimizer.ts`: Greedy placement + swap-and-improve hill-climbing loop.
   - Express REST API (`/api/health`, `/api/rooms`, `/api/rosters/preset`, `/api/score`, `/api/optimize`).
   - Automated unit tests (`npm test` via Vitest).
3. **Plain Working Frontend (`frontend/`):**
   - Loads rooms & 115-student preset from the backend API.
   - Runs **Auto-Assign** across all 3 rooms.
   - Supports **Live Seat-Swap** (click any two seats to swap and see the live penalty update from `/api/score`).

---

## What Is Still Left (Stage 4 & Stage 5)
1. **Room Editor Mode (in React):** Toggle `normal / broken / pillar / accessible` cells and save changes.
2. **CSV Import & Export:** Upload custom `roster.csv` files and export the generated seating plan.
3. **Exam-Morning Emergency Fix (`/api/fix-affected`):** Mark a bench broken or add a late student and re-seat only affected students.
4. **Roll-Number Lookup & Printable Chart:** Highlight any student's bench by roll number and add `@media print` styling.
5. **Past Plan Comparison & Polish:** Score an anonymized past hand-made plan vs. SeatCraft, apply the final UI styling, deploy to **Render + Vercel**, and record the 3+ minute demo video.
