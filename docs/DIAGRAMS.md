# SeatCraft — System & User Flow Diagrams (Stage 1)

*(These Mermaid diagrams render automatically on GitHub, or can be pasted into [mermaid.live](https://mermaid.live) to export as PNG/SVG/PDF.)*

---

## 1. System Architecture Diagram

```mermaid
flowchart LR
    User["Exam Cell / Invigilator<br/>(Browser)"]

    subgraph Frontend["Frontend — React + Vite (Vercel)"]
        Grid["Bench Grid & Room Editor<br/>(CSS Grid)"]
        Roster["Preset / CSV Import & Export"]
        Swap["Live Seat-Swap & Lookup"]
        Print["Printable Chart (@media print)"]
    end

    subgraph Backend["Backend — Node.js + Express (Render)"]
        API["REST API<br/>/score · /optimize · /fix-affected"]
        Scorer["Penalty Scorer<br/>(scorer.ts)"]
        Opt["Auto-Assigner<br/>(optimizer.ts)"]
    end

    Data["Plain Data Files<br/>room.json · roster.csv · rules.json"]

    User <--> Frontend
    Frontend <-->|"HTTPS JSON"| API
    API --> Scorer
    API --> Opt
    Opt -->|"Evaluates candidates"| Scorer
    Data --> API
```

---

## 2. User Flow Diagram (Exam Cell & Exam-Morning Workflow)

```mermaid
flowchart TD
    Start(["Open SeatCraft"]) --> LoadRoom["Select or Edit Room Layout<br/>(Broken, Pillar, Accessible)"]
    LoadRoom --> LoadRoster["Load 115-Student Preset<br/>or Upload roster.csv"]
    LoadRoster --> AutoAssign["Click 'Auto-Assign'<br/>(Greedy + Swap-and-Improve)"]
    AutoAssign --> ViewScore["Check Penalty Score &<br/>Red Conflict Highlights"]

    ViewScore --> Check{"Tweaks or<br/>Late Changes?"}
    Check -->|"Manual Swap"| LiveSwap["Click Seat A & Seat B<br/>Preview +/- Score Delta"]
    LiveSwap --> ViewScore

    Check -->|"Exam Morning Emergency"| Emergency["Mark Bench Broken or<br/>Add Late Student"]
    Emergency --> FixAffected["Click 'Fix Affected'<br/>(Re-seats only impacted students)"]
    FixAffected --> ViewScore

    Check -->|"Ready"| Finish["Roll Lookup · Export CSV · Print Chart"]
```

---

## 3. Auto-Assigner Loop (`optimizer.ts`)

```mermaid
flowchart LR
    A["Input: Rooms + Students + Rules"] --> B["Pass 1: Greedy Placement<br/>1. Accessible students -> Accessible seats<br/>2. Interleave subjects"]
    B --> C["Score Plan via scorer.ts"]
    C --> D{"Penalty == 0 or<br/>Max Iterations?"}
    D -->|"No"| E["Try Pair Swap (Seat A <-> Seat B)"]
    E --> F{"New Penalty < Old?"}
    F -->|"Yes"| G["Accept Swap"]
    F -->|"No"| H["Reject Swap"]
    G --> D
    H --> D
    D -->|"Yes"| I["Return Best Plan + Breakdown"]
```
