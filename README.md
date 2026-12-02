# KHEM AI — Smart Restaurant OS

> **DEPI Graduation Project** (`AI Automation Workflow with N8N Professional`)  
> An autonomous, multi-agent restaurant operating system unifying **24/7 bilingual Telegram text & voice ordering**, **semantic LLM-as-a-Judge order verification**, **atomic Bill-of-Materials (BOM) inventory with `<2s` Auto-86**, **live SLA Kitchen Display System (KDS)**, and **9-stage True Profit financial analytics**.

---

## Architecture Overview

```mermaid
flowchart TB
    CUST["Customer Telegram (EN / AR / Franco-AR Text & .ogg Voice)"] <--> WF1["WF1: Customer Ordering Bot (32 nodes)"]
    WF1 -->|"Atomic Order & Context RPCs"| DB[("Supabase PostgreSQL\n17 Tables · 6 Triggers · 40 Functions")]
    WF1 -->|"POST /khem-verify-order"| WF2["WF2: Semantic AI Judge (13 nodes)"]
    WF2 -->|"0-100 Score & >95% Auto-Confirm"| DB

    OWNER["Owner Telegram (Pocket CFO)"] <--> WF3["WF3: Owner CFO & Stock Guardian (36 nodes)"]
    WF3 <-->|"Auto-86 / Snapshot / 1-Click Proposals"| DB

    GDRIVE["Google Drive SOPs & FAQs"] --> WF7["WF7: RAG Ingestion (7 nodes)"] --> VEC[("Supabase pgvector\ndocuments")]
    WF1 -.-> VEC
    WF3 -.-> VEC

    UI["React 19 + TS Admin Dashboard & KDS"] <-->|"Realtime WebSockets"| DB
    UI -->|"JWT Bearer"| EF["5 Deno Edge Gateways\n(khem-ai-gateway + 4 n8n proxies)"]
    EF --> WF4["WF4: Bilingual Rider Dispatch (10 nodes)"]
    EF --> WF5["WF5: Admin -> Customer Relay (6 nodes)"]
    EF --> WF3

    WF1 -.->|"Unhandled Error"| WF6["WF6: Global Incident Monitor (5 nodes)"]
    WF2 -.-> WF6
    WF3 -.-> WF6
    WF4 -.-> WF6
    WF5 -.-> WF6
```

---

## Repository Structure

```text
KHEM-AI/
├── khem-admin-dashboard/               # React 19 + Vite + TypeScript + Tailwind CSS v4 Web OS
│   ├── src/
│   │   ├── pages/                      # 12 operational & analytical screens (Overview, Orders, KDS, Bot Monitor, Owner Bridge, Earnings, Analytics, Menu, Inventory, Recipes, Customers, Login)
│   │   ├── components/                 # Drawers, modals, charts, 1-click action cards, UI primitives
│   │   ├── lib/                        # Deterministic P&L waterfall, Menu Engineering, Kitchen SLA, Offers & Web Audio engines
│   │   ├── services/                   # Supabase data abstraction, Edge Gateway client, stateful Offline Demo engine
│   │   └── types/                      # Strict TypeScript database & RPC contracts
│   └── supabase/functions/
│       └── khem-ai-gateway/            # Unified Gemini Edge Function (8 structured actions + model fallback)
├── n8n-workflows/                      # Sanitized, import-ready JSON exports of all 7 active n8n workflows
├── database/                           # Supabase schema reference & CSV documentation
├── Mohamed-Megahed/                    # RAG pipeline assets & documentation
└── KHEM_AI_documentation_revised.docx  # Complete formatted DEPI graduation project report
```

---

## Quick Start — Admin Dashboard & Kitchen OS

You can explore the entire dashboard immediately with **zero backend setup** using the built-in stateful **Offline Demo Mode**, or connect it to your live Supabase project.

```bash
cd khem-admin-dashboard
npm install
npm run dev
```

1. Open the local URL printed by Vite (default `http://localhost:5173`).
2. Switch the header/login toggle to **Demo** and click **Continue with demo account** to test live KDS SLA timers, order verification, human chat takeover, the 9-stage True Profit Waterfall, Menu Engineering Matrix, and Shift Z-Reports.
3. For **Live Mode**, copy `.env.example` to `.env`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (publishable anon key only — never a `service_role` key), and run `npm run build` / `npm run lint` to verify.

For n8n setup and credential binding, see [`n8n-workflows/README.md`](n8n-workflows/README.md).

---

## Key Features

- **24/7 Multimodal Telegram Ordering:** Transcribes Egyptian Arabic & English `.ogg` voice notes in `<3s` via Gemini 2.5 Flash, queries live stock & active promos on every turn, and matches returning customers by phone.
- **LLM-as-a-Judge Verification:** Compares verbatim customer messages against parsed `order_items`, assigns a `0–100` confidence score, generates executable `suggested_fixes[]`, and supports `>95%` Auto-Confirm or `1-Click Apply Fixes & Confirm`.
- **Atomic Recipe BOM & `<2s` Auto-86:** Preparing an order deducts ingredient grams atomically inside PostgreSQL (`prepare_order()`); hitting zero automatically disables dependent dishes across the web menu and customer bot.
- **Live Kitchen Display System (KDS):** Parallel-station SLA countdowns, Batch Cook Aggregator with bottleneck flame tags, and procedural Web Audio chimes (`src/lib/sound.ts`).
- **Human Takeover & Whisper Notes:** Collision-free 1-click takeover from `BotConversationsPage` with private staff notes and `EGP 0` complimentary apology gifts that still track real ingredient COGS.
- **Pocket CFO & True Profit Waterfall:** `3×` daily Cairo briefings, Brave Search live Egyptian wholesale pricing, Gemini Vision Supplier Invoice OCR, Kasavana & Smith Menu Engineering Matrix, 7×24 Cairo Peak-Hours Heatmap, and printable Shift Closing Z-Reports.

---

## Project Team (DEPI)

| Member | Role |
| :--- | :--- |
| **Mohamed Kohef (Mohamed Megahed)** | Team Leader, Supabase PostgreSQL & RAG Engineer |
| **Ahmed Hassan** | AI Customer Agent Engineer |
| **Ahmed Elmohamady** | Frontend & Admin Dashboard Engineer |
| **Eslam Shehata** | n8n Workflow Reliability & Monitoring Engineer |

---

## Documentation

- **Complete Graduation Project Report (Word):** [`KHEM_AI_documentation_revised.docx`](KHEM_AI_documentation_revised.docx)
- **n8n Import & Credential Setup Guide:** [`n8n-workflows/README.md`](n8n-workflows/README.md)
- **Frontend Dashboard Guide:** [`khem-admin-dashboard/README.md`](khem-admin-dashboard/README.md)
