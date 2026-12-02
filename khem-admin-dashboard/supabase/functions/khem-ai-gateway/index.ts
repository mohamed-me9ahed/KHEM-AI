// KHEM AI — Unified Gemini AI Gateway (Supabase Edge Function)
// Uses Google's Interactions API with gemini-4-hydrogen (configurable via GEMINI_MODEL secret).
// Security: Verifies Supabase Auth JWT + active admin membership in public.admin_users.
// Secret required in Supabase Dashboard -> Edge Functions -> Secrets:
//   GEMINI_API_KEY = <your Google AI Studio API key>

import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const GEMINI_INTERACTIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/interactions";
const GEMINI_GENERATE_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const API_REVISION = "2026-05-20";
const DEFAULT_MODEL = Deno.env.get("GEMINI_MODEL") || "gemini-2.5-flash";

const ALLOWED_MODELS = new Set([
  "gemini-2.5-flash",
  "gemini-2.5-pro",
  "gemini-2.5-flash-lite",
  "gemini-4-hydrogen",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-4-argon",
  "gemini-4-carbon",
]);

function resolveModel(requested?: unknown): string {
  if (typeof requested === "string" && ALLOWED_MODELS.has(requested.trim())) {
    return requested.trim();
  }
  return DEFAULT_MODEL;
}

function pickFallbackModel(primary: string): string {
  if (primary === "gemini-2.5-flash") return "gemini-2.5-flash-lite";
  if (primary === "gemini-2.5-pro") return "gemini-2.5-flash";
  if (primary === "gemini-2.5-flash-lite") return "gemini-2.5-flash";
  return primary === "gemini-3.5-flash-lite" ? "gemini-2.5-flash" : "gemini-2.5-flash";
}

function usesClassicGenerateContent(model: string): boolean {
  return model.startsWith("gemini-2.5-");
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

interface InteractionContentBlock {
  type: string;
  text?: string;
  data?: string;
  mime_type?: string;
}

interface InteractionStep {
  type?: string;
  content?: InteractionContentBlock[];
}

interface InteractionResponse {
  id?: string;
  status?: string;
  output_text?: string | null;
  steps?: InteractionStep[];
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  };
  error?: {
    code?: string | number;
    message?: string;
  };
}

function extractOutputText(data: InteractionResponse): string {
  if (typeof data.output_text === "string" && data.output_text.length > 0) {
    return data.output_text;
  }
  if (!Array.isArray(data.steps)) return "";
  const chunks: string[] = [];
  for (const step of data.steps) {
    if (step.type === "model_output" && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block.type === "text" && typeof block.text === "string") {
          chunks.push(block.text);
        }
      }
    }
  }
  return chunks.join("").trim();
}

async function callGeminiClassic(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  input: string | InteractionContentBlock[];
  schema?: Record<string, unknown>;
  history?: Array<{ role: "user" | "model"; text: string }>;
}) {
  const parts =
    typeof params.input === "string"
      ? [{ text: params.input }]
      : params.input.map((block) =>
          block.type === "image"
            ? {
                inline_data: {
                  mime_type: block.mime_type || "image/jpeg",
                  data: block.data || "",
                },
              }
            : { text: block.text || "" },
        );

  const contents: Array<{ role: "user" | "model"; parts: Array<Record<string, unknown>> }> = [];
  if (Array.isArray(params.history)) {
    for (const turn of params.history.slice(-8)) {
      if (turn.text) {
        contents.push({
          role: turn.role === "model" ? "model" : "user",
          parts: [{ text: turn.text }],
        });
      }
    }
  }
  contents.push({ role: "user", parts });

  const generationConfig: Record<string, unknown> = {};
  if (params.schema) {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseSchema = params.schema;
  }

  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: params.systemInstruction }] },
    contents,
    generationConfig,
  };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(`${GEMINI_GENERATE_BASE}/${encodeURIComponent(params.model)}:generateContent`, {
      method: "POST",
      headers: {
        "x-goog-api-key": params.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Gemini API 504: ${params.model} timed out after 30s (high demand).`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
  const latencyMs = Date.now() - started;

  const rawText = await res.text();
  let parsed: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
    error?: { message?: string };
  };
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`Gemini returned non-JSON (${res.status}): ${rawText.slice(0, 200)}`);
  }

  if (!res.ok) {
    const errMsg = parsed?.error?.message || rawText.slice(0, 280);
    throw new Error(`Gemini API ${res.status}: ${errMsg}`);
  }

  const text = (parsed.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();

  return {
    id: null,
    model: params.model,
    latencyMs,
    text,
    usage: parsed.usageMetadata
      ? {
          total_input_tokens: parsed.usageMetadata.promptTokenCount,
          total_output_tokens: parsed.usageMetadata.candidatesTokenCount,
          total_tokens: parsed.usageMetadata.totalTokenCount,
        }
      : null,
    fallbackUsed: false,
  };
}

async function callGeminiOnce(params: {
  apiKey: string;
  model: string;
  systemInstruction: string;
  input: string | InteractionContentBlock[];
  schema?: Record<string, unknown>;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  previousInteractionId?: string;
  history?: Array<{ role: "user" | "model"; text: string }>;
  store?: boolean;
}) {
  if (usesClassicGenerateContent(params.model)) {
    return callGeminiClassic(params);
  }

  const isFlashLite = params.model.includes("flash-lite");
  const effectiveThinking =
    params.thinkingLevel === "minimal" && !isFlashLite ? "low" : (params.thinkingLevel ?? "low");

  const body: Record<string, unknown> = {
    model: params.model,
    system_instruction: params.systemInstruction,
    input: params.input,
    generation_config: {
      thinking_level: effectiveThinking,
    },
  };

  if (params.previousInteractionId) {
    body.previous_interaction_id = params.previousInteractionId;
  }
  if (params.store !== undefined) {
    body.store = params.store;
  }
  if (params.schema) {
    body.response_format = {
      type: "text",
      mime_type: "application/json",
      schema: params.schema,
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  const started = Date.now();
  let res: Response;
  try {
    res = await fetch(GEMINI_INTERACTIONS_ENDPOINT, {
      method: "POST",
      headers: {
        "x-goog-api-key": params.apiKey,
        "Content-Type": "application/json",
        "Api-Revision": API_REVISION,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Gemini API 504: ${params.model} timed out after 25s (high demand).`);
    }
    throw err;
  } finally {
    clearTimeout(timeout);
  }
  const latencyMs = Date.now() - started;

  const rawText = await res.text();
  let parsed: InteractionResponse;
  try {
    parsed = JSON.parse(rawText) as InteractionResponse;
  } catch {
    throw new Error(`Gemini returned non-JSON (${res.status}): ${rawText.slice(0, 200)}`);
  }

  if (!res.ok) {
    const errMsg = parsed?.error?.message || rawText.slice(0, 280);
    throw new Error(`Gemini API ${res.status}: ${errMsg}`);
  }

  const text = extractOutputText(parsed);
  return {
    id: parsed.id ?? null,
    model: params.model,
    latencyMs,
    text,
    usage: parsed.usage ?? null,
    fallbackUsed: false,
  };
}

async function callGemini(params: {
  apiKey: string;
  model?: string;
  autoFallback?: boolean;
  systemInstruction: string;
  input: string | InteractionContentBlock[];
  schema?: Record<string, unknown>;
  thinkingLevel?: "minimal" | "low" | "medium" | "high";
  previousInteractionId?: string;
  history?: Array<{ role: "user" | "model"; text: string }>;
  store?: boolean;
}) {
  const primaryModel = resolveModel(params.model);
  try {
    return await callGeminiOnce({ ...params, model: primaryModel });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isTransient = /\b(404|429|500|502|503|504)\b|high demand|overloaded|unavailable|timed out|not found/i.test(msg);
    if (params.autoFallback !== false && isTransient) {
      const backupModel = pickFallbackModel(primaryModel);
      const res = await callGeminiOnce({
        ...params,
        model: backupModel,
        previousInteractionId: undefined,
      });
      return { ...res, fallbackUsed: true };
    }
    throw err;
  }
}

function safeJsonParse<T>(text: string): T {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  return JSON.parse(cleaned) as T;
}

/* ================================================================== */
/* JSON Schemas for Structured Outputs                                 */
/* ================================================================== */

const VERIFY_ORDER_SCHEMA = {
  type: "object",
  properties: {
    confidence_score: { type: "integer", description: "0 to 100 confidence that parsed order matches raw message." },
    verdict: { type: "string", enum: ["match", "warning", "mismatch"] },
    summary: { type: "string", description: "Concise 1-sentence verification verdict for the admin." },
    notes: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: ["info", "warning", "error"] },
          field: { type: "string", description: "e.g. quantity, missing_item, notes, delivery_address, price" },
          message: { type: "string" },
        },
        required: ["severity", "field", "message"],
      },
    },
    suggested_fixes: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["confidence_score", "verdict", "summary", "notes", "suggested_fixes"],
};

const COPILOT_SCHEMA = {
  type: "object",
  properties: {
    answer_markdown: {
      type: "string",
      description: "Clear, executive-ready answer in markdown (reply in Arabic if user writes Arabic, else English). Cite exact numbers, dates, and movement notes from the provided restaurant snapshot.",
    },
    highlights: {
      type: "array",
      description: "Up to 4 short KPI highlight chips.",
      items: {
        type: "object",
        properties: {
          label: { type: "string" },
          value: { type: "string" },
          tone: { type: "string", enum: ["positive", "warning", "danger", "neutral"] },
        },
        required: ["label", "value", "tone"],
      },
    },
    chart: {
      type: "object",
      description: "Optional visual bar chart summarizing numeric comparisons, projections, waste, or rankings. Set type to 'none' and points to [] if no chart fits.",
      properties: {
        type: { type: "string", enum: ["bar", "horizontal_bar", "none"] },
        title: { type: "string" },
        unit: { type: "string", description: "e.g. EGP, %, orders, units, pcs, kg" },
        points: {
          type: "array",
          items: {
            type: "object",
            properties: {
              label: { type: "string" },
              value: { type: "number" },
              tone: { type: "string", enum: ["positive", "warning", "danger", "neutral"] },
            },
            required: ["label", "value", "tone"],
          },
        },
      },
      required: ["type", "title", "unit", "points"],
    },
    recommended_actions: {
      type: "array",
      description: "1 to 3 concise text bullets summarizing next steps.",
      items: { type: "string" },
    },
    executable_actions: {
      type: "array",
      description: "Up to 3 concrete 1-click actions the admin can approve and execute directly against the database. ONLY use exact menu_item_id or ingredient_id UUIDs present in the snapshot! Return [] if no database mutation is appropriate.",
      items: {
        type: "object",
        properties: {
          id: { type: "string", description: "Short unique slug e.g. act_1" },
          action_type: {
            type: "string",
            enum: [
              "update_menu_price",
              "toggle_menu_availability",
              "restock_ingredient",
              "update_min_threshold",
              "update_bot_announcement",
              "save_ai_insight",
            ],
          },
          title: { type: "string", description: "Clear button/card title, e.g. 'Raise Classic Burger to EGP 170'" },
          description: { type: "string", description: "Brief explanation of what will change and why." },
          impact_badge: { type: "string", description: "Short impact tag e.g. '+EGP 1,800/mo' or 'Prevents stockout'" },
          target_id: { type: "string", description: "Exact menu_item_id or ingredient_id UUID from snapshot, or empty string for bot_announcement / save_ai_insight." },
          target_name: { type: "string", description: "Human-readable name of the dish or ingredient." },
          numeric_value: { type: "number", description: "new_price (for update_menu_price), restock quantity (for restock_ingredient), or minimum_stock (for update_min_threshold). Use 0 if unused." },
          boolean_value: { type: "boolean", description: "is_available for toggle_menu_availability. Use false if unused." },
          text_value: { type: "string", description: "Announcement text (for update_bot_announcement), movement note (for restock_ingredient), or insight summary (for save_ai_insight)." },
        },
        required: [
          "id",
          "action_type",
          "title",
          "description",
          "impact_badge",
          "target_id",
          "target_name",
          "numeric_value",
          "boolean_value",
          "text_value",
        ],
      },
    },
  },
  required: ["answer_markdown", "highlights", "chart", "recommended_actions", "executable_actions"],
};

const SCAN_INVOICE_SCHEMA = {
  type: "object",
  properties: {
    supplier_name: { type: "string" },
    invoice_date: { type: "string", description: "YYYY-MM-DD if visible, else empty string" },
    currency: { type: "string", description: "e.g. EGP" },
    invoice_total: { type: "number" },
    notes: { type: "string" },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          raw_name: { type: "string", description: "Exact item name written on receipt/invoice" },
          matched_ingredient_id: { type: "string", description: "Matching ingredient UUID from catalog, or empty string if no match" },
          matched_ingredient_name: { type: "string" },
          quantity: { type: "number" },
          unit: { type: "string", description: "kg, g, l, ml, or pcs" },
          unit_cost: { type: "number", description: "Cost per single unit in EGP" },
          line_total: { type: "number" },
          confidence: { type: "integer", description: "0 to 100" },
        },
        required: ["raw_name", "matched_ingredient_id", "matched_ingredient_name", "quantity", "unit", "unit_cost", "line_total", "confidence"],
      },
    },
  },
  required: ["supplier_name", "invoice_date", "currency", "invoice_total", "notes", "items"],
};

const FORECAST_SCHEMA = {
  type: "object",
  properties: {
    headline: { type: "string" },
    urgent_alerts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ingredient_id: { type: "string" },
          ingredient_name: { type: "string" },
          risk_level: { type: "string", enum: ["critical", "high", "medium"] },
          estimated_runout_text: { type: "string", description: "e.g. Tonight ~8:30 PM or Within 18 hours" },
          suggested_order_qty: { type: "number" },
          unit: { type: "string" },
          estimated_cost_egp: { type: "number" },
          supplier_name: { type: "string" },
          reason: { type: "string" },
        },
        required: [
          "ingredient_id",
          "ingredient_name",
          "risk_level",
          "estimated_runout_text",
          "suggested_order_qty",
          "unit",
          "estimated_cost_egp",
          "supplier_name",
          "reason",
        ],
      },
    },
    supplier_whatsapp_drafts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          supplier_name: { type: "string" },
          message: { type: "string" },
        },
        required: ["supplier_name", "message"],
      },
    },
  },
  required: ["headline", "urgent_alerts", "supplier_whatsapp_drafts"],
};

const CHURN_WINBACK_SCHEMA = {
  type: "object",
  properties: {
    offer_headline: { type: "string" },
    recommended_perk: { type: "string" },
    telegram_message_en: { type: "string" },
    telegram_message_ar: { type: "string" },
    why_it_works: { type: "string" },
  },
  required: ["offer_headline", "recommended_perk", "telegram_message_en", "telegram_message_ar", "why_it_works"],
};

const MENU_STRATEGY_SCHEMA = {
  type: "object",
  properties: {
    executive_summary: { type: "string" },
    pricing_actions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          dish_name: { type: "string" },
          quadrant: { type: "string", enum: ["star", "plowhorse", "puzzle", "dog"] },
          recommendation: { type: "string" },
          expected_impact: { type: "string" },
        },
        required: ["dish_name", "quadrant", "recommendation", "expected_impact"],
      },
    },
    telegram_upsell_rules: {
      type: "array",
      items: { type: "string" },
    },
  },
  required: ["executive_summary", "pricing_actions", "telegram_upsell_rules"],
};

/* ================================================================== */
/* Main Request Handler                                                */
/* ================================================================== */

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }
  if (req.method !== "POST") {
    return jsonResponse({ ok: false, code: "METHOD_NOT_ALLOWED", message: "Use POST." }, 405);
  }

  // 1. Authenticate caller via Supabase JWT + verify active admin in admin_users
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return jsonResponse({ ok: false, code: "UNAUTHORIZED", message: "Missing Authorization header." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey =
    Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
  const userClient = createClient(supabaseUrl, supabaseAnonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return jsonResponse(
      { ok: false, code: "UNAUTHORIZED", message: "Invalid or expired session. Sign in again." },
      401,
    );
  }

  const { data: adminRow, error: adminErr } = await userClient
    .from("admin_users")
    .select("user_id, is_active")
    .eq("user_id", userData.user.id)
    .eq("is_active", true)
    .maybeSingle();

  if (adminErr || !adminRow) {
    return jsonResponse(
      {
        ok: false,
        code: "FORBIDDEN",
        message: adminErr
          ? `Admin verification failed: ${adminErr.message}`
          : "Only active KHEM AI admins can access the AI gateway.",
      },
      403,
    );
  }

  const adminProfile = {
    name:
      (typeof userData.user.user_metadata?.full_name === "string" && userData.user.user_metadata.full_name) ||
      userData.user.email?.split("@")[0] ||
      "Admin",
    role:
      (typeof userData.user.user_metadata?.role === "string" && userData.user.user_metadata.role) ||
      "owner",
  };

  // 2. Parse request body
  let body: { action?: string; model?: string; autoFallback?: boolean; payload?: Record<string, unknown> };
  try {
    body = (await req.json()) as {
      action?: string;
      model?: string;
      autoFallback?: boolean;
      payload?: Record<string, unknown>;
    };
  } catch {
    return jsonResponse({ ok: false, code: "BAD_REQUEST", message: "Invalid JSON body." }, 400);
  }

  const action = body.action ?? "";
  const selectedModel = resolveModel(body.model);
  const autoFallback = body.autoFallback !== false;
  const payload = body.payload ?? {};
  const apiKey = (Deno.env.get("GEMINI_API_KEY") ?? "").trim();

  // Lightweight status check (no Gemini tokens consumed)
  if (action === "status") {
    return jsonResponse({
      ok: true,
      configured: apiKey.length > 0,
      model: selectedModel,
      availableModels: Array.from(ALLOWED_MODELS),
      admin: adminProfile,
    });
  }

  if (!apiKey) {
    return jsonResponse({
      ok: false,
      code: "MISSING_API_KEY",
      model: selectedModel,
      message:
        "GEMINI_API_KEY secret is not configured in Supabase Edge Functions yet. Add it in Supabase Dashboard -> Edge Functions -> Secrets.",
    });
  }

  try {
    switch (action) {
      /* ---------------- 1. Live Connectivity Ping ---------------- */
      case "ping": {
        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction: "You are KHEM AI, an intelligent restaurant operations assistant. Reply in one short friendly sentence confirming you are online.",
          input: `Confirm connection for admin ${adminProfile.name} (${adminProfile.role}).`,
          thinkingLevel: "minimal",
          store: false,
        });
        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          reply: result.text,
          usage: result.usage,
          admin: adminProfile,
        });
      }

      /* ---------------- 2. AI Order Discrepancy Verifier ---------------- */
      case "verify_order": {
        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are KHEM AI's Order Verification Auditor. Compare the customer's original Telegram message (English, Arabic, or Franco-Arabic) against the parsed order items, quantities, notes, and delivery address. Catch missing dishes, wrong quantities, dropped allergy/customization notes (e.g., 'no onions', 'extra spicy'), or address mismatches. Be strict and accurate. Return JSON only.",
          input: JSON.stringify(payload),
          schema: VERIFY_ORDER_SCHEMA,
          thinkingLevel: "low",
          store: false,
        });
        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      /* ---------------- 3. "Ask KHEM" Business Copilot ---------------- */
      case "copilot": {
        const question = String(payload.question ?? "").trim();
        if (!question) {
          return jsonResponse({ ok: false, code: "BAD_REQUEST", message: "Question is required." }, 400);
        }
        const context = payload.context ?? {};
        const previousInteractionId =
          typeof payload.previousInteractionId === "string" && payload.previousInteractionId
            ? payload.previousInteractionId
            : undefined;

        const prompt = previousInteractionId
          ? `Follow-up question from ${adminProfile.name} (${adminProfile.role}):\n${question}\n\nLatest context snapshot (use if metrics changed):\n${JSON.stringify(context)}`
          : `Restaurant Live Context Snapshot (Currency: EGP):\n${JSON.stringify(context)}\n\nQuestion from ${adminProfile.name} (${adminProfile.role}):\n${question}`;

        const history = Array.isArray(payload.history)
          ? (payload.history as Array<{ role: "user" | "model"; text: string }>)
          : undefined;

        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are 'Ask KHEM', an executive AI Restaurant Operations, Inventory & Finance Copilot for KHEM AI in Cairo (currency: EGP). You are given a real-time database snapshot containing: KPIs, every menu item with exact UUIDs/prices/COGS/margins/units sold/quadrants, every ingredient with exact UUIDs/stock/thresholds/costs/recent movements & waste notes, RFM customer cohorts, peak hours, suppliers, and Telegram bot settings. RULES: (1) Always ground every number in the snapshot—never hallucinate metrics; if live data is sparse, state what IS in the database honestly and still compute accurate recipe COGS/margin or what-if math. (2) Reply in natural Egyptian/Modern Arabic if the user asks in Arabic, otherwise sharp concise English. (3) Include a `chart` whenever comparing dishes, margins, waste, hours, or revenue simulations. (4) Whenever your advice involves a price change, 86/re-enabling a dish, restocking low inventory, adjusting a minimum threshold, pushing a Telegram bot promo/announcement, or logging an insight, include concrete `executable_actions` using the EXACT `target_id` UUIDs from the snapshot so the admin can execute them with 1 click upon approval! Return structured JSON only.",
          input: prompt,
          schema: COPILOT_SCHEMA,
          thinkingLevel: "medium",
          previousInteractionId,
          history,
          store: true,
        });

        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          interactionId: result.id,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      /* ---------------- 4. Multimodal Vision Invoice / Receipt OCR ---------------- */
      case "scan_invoice": {
        const imageBase64 = String(payload.imageBase64 ?? "").trim();
        const mimeType = String(payload.mimeType ?? "image/jpeg").trim();
        const ingredientsCatalog = Array.isArray(payload.ingredients) ? payload.ingredients : [];
        if (!imageBase64) {
          return jsonResponse({ ok: false, code: "BAD_REQUEST", message: "imageBase64 is required." }, 400);
        }

        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are KHEM AI's Computer Vision Invoice & Supplier Receipt Scanner for a restaurant in Egypt (currency EGP). Read every purchased ingredient line item from the image (supports Arabic & English receipts, printed or handwritten). Map each item to the closest matching ingredient UUID in the provided catalog when possible (leave matched_ingredient_id empty string if truly new). Normalize units to one of: kg, g, l, ml, pcs. Return valid JSON only.",
          input: [
            {
              type: "text",
              text: `Extract supplier details and all purchased items from this receipt/invoice image.\n\nExisting Restaurant Ingredients Catalog:\n${JSON.stringify(ingredientsCatalog)}`,
            },
            {
              type: "image",
              data: imageBase64,
              mime_type: mimeType,
            },
          ],
          schema: SCAN_INVOICE_SCHEMA,
          thinkingLevel: "medium",
          store: false,
        });

        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      /* ---------------- 5. Predictive Stock-Out & Restock Planner ---------------- */
      case "forecast_inventory": {
        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are KHEM AI's Predictive Inventory & Demand Forecaster for a Cairo restaurant (Thursday & Friday have +40-55% demand surge). Using the provided ingredient stocks, minimum thresholds, daily consumption rates, unit costs (EGP), and supplier contacts, identify ingredients at risk of running out soon, recommend exact order quantities to cover the next 4 days with minimal spoilage, and write ready-to-send polite WhatsApp restock messages grouped by supplier. Return JSON only.",
          input: JSON.stringify(payload),
          schema: FORECAST_SCHEMA,
          thinkingLevel: "medium",
          store: false,
        });

        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      /* ---------------- 6. Customer Churn Win-Back Offer Generator ---------------- */
      case "churn_winback": {
        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are KHEM AI's Customer Retention Strategist. Given an At-Risk VIP customer's order history, favorite dishes, days since last order, and high-margin 'Puzzle' dishes available to gift, craft a warm, non-spammy, hyper-personalized win-back offer in both natural English and warm Egyptian Arabic ready for Telegram/WhatsApp. Return JSON only.",
          input: JSON.stringify(payload),
          schema: CHURN_WINBACK_SCHEMA,
          thinkingLevel: "low",
          store: false,
        });

        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      /* ---------------- 7. Menu Engineering & Dynamic Upsell Strategy ---------------- */
      case "menu_recommendations": {
        const result = await callGemini({
          apiKey,
          model: selectedModel,
          autoFallback,
          systemInstruction:
            "You are KHEM AI's Menu Engineering Consultant. Analyze the provided menu items (price, COGS, profit margin, units sold, quadrant: star/plowhorse/puzzle/dog) and overstocked perishable ingredients. Give sharp, EGP-denominated pricing/portion/combo advice and concrete upsell rules the Telegram AI bot should use immediately. Return JSON only.",
          input: JSON.stringify(payload),
          schema: MENU_STRATEGY_SCHEMA,
          thinkingLevel: "medium",
          store: false,
        });

        return jsonResponse({
          ok: true,
          model: result.model,
          fallbackUsed: result.fallbackUsed,
          latencyMs: result.latencyMs,
          data: safeJsonParse(result.text),
          usage: result.usage,
        });
      }

      default:
        return jsonResponse(
          { ok: false, code: "UNKNOWN_ACTION", message: `Unsupported AI action: "${action}"` },
          400,
        );
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unexpected Gemini gateway error";
    return jsonResponse({
      ok: false,
      code: "GEMINI_ERROR",
      model: selectedModel,
      message,
    });
  }
});
