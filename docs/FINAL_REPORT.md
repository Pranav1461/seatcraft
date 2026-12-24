# SeatCraft — Final Project Report (Stage 5)

**Domain:** Exam Administration & Optimization  
**Live Frontend (Vercel):** `https://<your-vercel-app>.vercel.app`  
**Live Backend API (Render):** `https://<your-render-service>.onrender.com`  
**GitHub Repository:** `https://github.com/Pranav1461/seatcraft`  
**Demo Video:** `https://<your-video-link>`

---

## 1. Problem Statement
Every exam season, college exam cells spend hours building seating plans in spreadsheets. Generic seating tools assume neat rectangular rooms and ignore broken benches, pillars, paper sets, and accessibility needs—and a single late-added student or broken bench on exam morning forces a manual restart.

**SeatCraft** models actual irregular classrooms, imports simple 2-column teacher CSVs (`Name,Subject & Paper Set`), scores every plan transparently, runs an `O(1)` delta swap-and-improve optimizer in milliseconds, and handles exam-morning disruptions without scrambling the whole room.

---

## 2. Rules & Penalty Weights
*(Add your campus interview date/department note here before submitting.)*

| Rule | Default Weight | Why |
| :--- | :---: | :--- |
| Unseated student | `500` | Plan is invalid if any student lacks a usable bench. |
| Same subject side-by-side | `100` | Highest copying risk between horizontal neighbors. |
| Accessibility mismatch | `80` | Ground-floor / aisle access required for eligible students. |
| Same subject front/back | `50` | Moderate vertical copying risk. |
| Same paper set (same subject) | `40` | Extra penalty if neighbors hold the exact same question paper set (`Set A–D`). |
| Adjacent roll numbers (same subject) | `30` | Reduces collusion between consecutive roll numbers. |

Default mapped rooms (`data/rooms.json`):
* **Room 101 — Ground Floor:** `6×8` (`43` usable: `3` accessible, `3` broken, `2` pillars)
* **Room 102 — First Floor:** `6×8` (`44` usable: `1` accessible, `2` broken, `2` pillars)
* **Lab 201 — Block B:** `5×8` (`37` usable: `1` accessible, `2` broken, `1` pillar)
* **Total:** `124` usable seats (`5` accessible). Larger exams (e.g., `data/roster_300.csv`) trigger **Insufficient space** alerts and can be fitted by adding, resizing, or duplicating rooms in **Room Editor**.

---

## 3. Architecture & Key Engineering Highlights
* **Shared Engine (`shared/`):** `scorer.ts` (full `scorePlan` + `O(1)` `seatLocalPenalty` delta), `csv.ts` (BOM-safe, quote-aware, duplicate-checking, formula-injection-safe `csvCell`), and `types.ts` shared across frontend and backend with zero duplication.
* **Optimizer (`backend/src/engine/optimizer.ts`):**
  1. *Greedy Pass:* Seats `needsAccessible` students into `[A]` seats first, then interleaves remaining students by subject.
  2. *Swap-and-Improve Loop:* Uses `O(1)` local delta scoring (skips zero-conflict pairs and allows occasional equal-score sideways swaps to escape `50 pt` local minima).
  3. *Late-Change Fix (`fixAffectedSeats`):* Re-seats only unseated/displaced students while prioritizing open `[A]` seats for accessible students.
* **Frontend (`frontend/`):** React 19 + TypeScript + Vite with hover-to-expand sidebar (auto-collapses on click), Dark/Light themes, radial Penalty & liquid Occupancy gauges, live hover swap preview, Undo/Redo (`Ctrl+Z`/`Ctrl+Y`), Alerts & Logs, Compare, Settings, and single/all-room `@media print`.

---

## 4. Measured Performance & Benchmarks
| Metric | Before (`scorePlan` per swap) | After (`O(1)` delta scoring) |
| :--- | :---: | :---: |
| **Optimizer runtime (115 students)** | `428.1 ms` | **`4.7–16.6 ms`** |
| **Unit tests (`npm test`)** | `4` passed (`85–163 ms`) | **`11` passed (`10–48 ms`)** |
| **Sequential Baseline vs. SeatCraft** | `570 pts` (`5` front/back, `4` access) | **`0 pts` (`100%` reduction)** |
| **Late student fix (`CS199`)** | Manual rework | **`0 pts` in `4.6 ms`** |
| **300-student CSV stress test** | — | **`300` unique students, 5 subjects, Set A–D** |

---

## 5. Quality Audit Fixes Completed (via `ponytail-audit`)
* Stripped UTF-8 BOM (`\uFEFF`) so Excel UTF-8 CSV exports never import a fake header student.
* Fixed exported plan CSV round-tripping in **Compare** (`6-, 7-, and 8-column` support + unknown `roomId` validation).
* Enforced formula-injection escaping (`csvCell`) on all CSV exports.
* Persisted uploaded rosters in `localStorage` with guarded `safeSetStorage` helpers.
* Prioritized open `[A]` seats in `fixAffectedSeats` and normal seats in `Break Bench`.
* Added `unseated` `"Insufficient space"` entries directly to `conflicts[]` so the floating card, bell badge, and **Alerts & Logs** stay 100% in sync.

---

## 6. Submission Checklist
- [ ] Replace placeholder GitHub, Vercel, Render, and Demo Video URLs above.
- [ ] Add your campus interview summary / real measured rooms (if applicable) in Section 2.
- [ ] Add anonymized past hand-made plan comparison score in Section 4.
- [ ] Record 3+ minute demo video.
