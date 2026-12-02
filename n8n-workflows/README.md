# n8n Workflows — KHEM AI Smart Restaurant OS

This folder contains sanitized, import-ready JSON exports of all **7 active production workflows** running on n8n Cloud. All API keys, personal Telegram chat IDs, email addresses, Supabase project URLs, and instance domains have been replaced with safe placeholders.

## Included Workflows (`109` Configured Nodes Total)

| File | Workflow Name | Nodes | Triggers | Role |
| :--- | :--- | :---: | :--- | :--- |
| `01-customer-ordering-bot.json` | Handle Telegram Restaurant Orders (KHEM AI) | 32 | Telegram Trigger + Hand-Back Webhook | 24/7 bilingual (EN/AR/Franco-AR) text & `.ogg` voice ordering bot + 6 Supabase tools + RAG |
| `02-ai-order-verification-judge.json` | Verify Telegram Orders With AI Judge (KHEM AI) | 13 | `POST /webhook/khem-verify-order` | Independent LLM-as-a-Judge comparing raw chat vs. `order_items` (`>95%` Auto-Confirm) |
| `03-owner-executive-ai-stock-guardian.json` | KHEM Owner Executive AI & Stock Guardian | 36 | 3× Daily Cairo Schedule + 3 Webhooks + Owner Telegram | `09:00 / 14:00 / 23:00` stock briefs, silent Auto-86, Brave Search market prices, Admin Bridge |
| `04-order-dispatch-notifier.json` | Notify Customer on Telegram Order Dispatch (KHEM AI) | 10 | `POST /webhook/khem-order-dispatch` | Bilingual EN/AR rider dispatch Telegram card with duplicate suppression |
| `05-admin-to-customer-reply-bridge.json` | Deliver Admin Reply to Customer Telegram (KHEM AI) | 6 | `POST /webhook/khem-customer-admin-reply` | Relays live Dashboard human-takeover messages & wakes WF1 on hand-back |
| `06-global-error-incident-monitor.json` | KHEM AI — Global Workflow Error & Incident Monitor | 5 | `On Workflow Error` (`errorTrigger`) | Central error monitor with `10-min` cooldown deduplication in Supabase + Telegram/Gmail alerts |
| `07-rag-knowledge-ingestion.json` | RAG base | 7 | Google Drive `fileCreated` | Splits (`400/50`) and embeds uploaded policy/SOP files into Supabase `pgvector` (`documents`) |

## How to Import Into Your Own n8n Instance

1. **Replace Placeholders** across all `.json` files before or after importing:
   - `https://YOUR_SUPABASE_PROJECT.supabase.co` → Your operational Supabase project URL
   - `https://YOUR_N8N_INSTANCE.app.n8n.cloud` → Your n8n instance base URL
   - `YOUR_OWNER_TELEGRAM_CHAT_ID` → Your Owner Telegram numeric chat ID
   - `YOUR_GOOGLE_DRIVE_FOLDER_ID` → Your Google Drive knowledge folder ID (WF7)
   - `YOUR_ADMIN_EMAIL@example.com` → Your incident alert email address (WF6)
2. **Create & Bind Credentials in n8n:**
   - `KHEM-AI Supabase` (`supabaseApi` — Service Role / RPC access to your operational DB)
   - `Telegram account 2` (`telegramApi` — Customer-facing bot token)
   - `Telegram account` (`telegramApi` — Private Owner & Alert bot token)
   - `Google Gemini(PaLM) Api account 2` (`googlePalmApi` — Gemini 2.5 Flash chat, audio & judge)
   - `RAG` (`supabaseApi`) & `RAG embedding` (`googlePalmApi`) — Vector store (`documents` / `match_documents`)
   - `file drive` (`googleDriveOAuth2Api`) & `Gmail account` (`gmailOAuth2`)
   - OpenAI (`gpt-5-mini`) & Brave Search credentials (for fallback LLMs and live market pricing)
3. **Link Error Handling & Activate:**
   - Import `06-global-error-incident-monitor.json` first, activate it, and set it as the **Error Workflow** in Settings for Workflows `01`–`05`.
   - Activate all 7 workflows in order (`06`, `07`, `02`, `04`, `05`, `01`, `03`).
