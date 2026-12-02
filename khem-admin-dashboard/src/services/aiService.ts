/**
 * KHEM AI — Frontend Gateway Client
 *
 * Calls the `khem-ai-gateway` Supabase Edge Function securely using the logged-in
 * admin's Supabase Auth JWT. No Gemini API keys ever touch the browser bundle.
 */
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { AiVerificationNote, Ingredient } from '../types/database';
import { ApiError } from './khemApi';

export type AiGatewayAction =
  | 'status'
  | 'ping'
  | 'verify_order'
  | 'copilot'
  | 'scan_invoice'
  | 'forecast_inventory'
  | 'churn_winback'
  | 'menu_recommendations';

export type AiModelId =
  | 'gemini-2.5-flash'
  | 'gemini-2.5-pro'
  | 'gemini-2.5-flash-lite'
  | 'gemini-4-hydrogen'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-flash-lite'
  | 'gemini-4-argon'
  | 'gemini-4-carbon';

export interface AiModelOption {
  id: AiModelId;
  label: string;
  badge: string;
  description: string;
}

export const AI_MODEL_OPTIONS: AiModelOption[] = [
  {
    id: 'gemini-2.5-flash',
    label: 'Gemini 2.5 Flash',
    badge: 'Recommended',
    description: 'Fast, multimodal, structured JSON & generous Google AI Studio quota.',
  },
  {
    id: 'gemini-2.5-pro',
    label: 'Gemini 2.5 Pro',
    badge: 'Deep Reasoning',
    description: 'High-precision financial analysis, menu engineering & forecasting.',
  },
  {
    id: 'gemini-2.5-flash-lite',
    label: 'Gemini 2.5 Flash-Lite',
    badge: 'Ultra-Fast',
    description: 'Lowest-latency 2.5 backup for quick pings & order checks.',
  },
  {
    id: 'gemini-3.5-flash-lite',
    label: 'Gemini 3.5 Flash-Lite',
    badge: '3.5 Lite',
    description: 'High-throughput 3.5 series via Interactions API.',
  },
  {
    id: 'gemini-4-hydrogen',
    label: 'Gemini 4 Hydrogen',
    badge: '4.0 Balanced',
    description: 'Balanced multimodal & agentic model (1M context).',
  },
  {
    id: 'gemini-3.1-flash-lite',
    label: 'Gemini 3.1 Flash-Lite',
    badge: '3.1 Lite',
    description: 'Lightweight Interactions API backup.',
  },
  {
    id: 'gemini-4-argon',
    label: 'Gemini 4 Argon',
    badge: '4.0 Reasoning',
    description: 'Stronger reasoning via Interactions API.',
  },
  {
    id: 'gemini-4-carbon',
    label: 'Gemini 4 Carbon',
    badge: '4.0 Frontier',
    description: 'Maximum reasoning depth via Interactions API.',
  },
];

const MODEL_STORAGE_KEY = 'khem.aiModel';
const AUTO_FALLBACK_KEY = 'khem.aiAutoFallback';

export const aiModelPrefs = {
  getModel(): AiModelId {
    if (typeof localStorage === 'undefined') return 'gemini-2.5-flash';
    const raw = localStorage.getItem(MODEL_STORAGE_KEY) as AiModelId | null;
    if (raw && AI_MODEL_OPTIONS.some((m) => m.id === raw)) return raw;
    return 'gemini-2.5-flash';
  },
  setModel(model: AiModelId) {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MODEL_STORAGE_KEY, model);
  },
  getAutoFallback(): boolean {
    if (typeof localStorage === 'undefined') return true;
    const raw = localStorage.getItem(AUTO_FALLBACK_KEY);
    return raw === null ? true : raw === '1';
  },
  setAutoFallback(enabled: boolean) {
    if (typeof localStorage !== 'undefined') localStorage.setItem(AUTO_FALLBACK_KEY, enabled ? '1' : '0');
  },
};

export interface AiGatewayBaseResponse {
  ok: boolean;
  code?: string;
  message?: string;
  model?: string;
  fallbackUsed?: boolean;
  latencyMs?: number;
  usage?: {
    total_input_tokens?: number;
    total_output_tokens?: number;
    total_tokens?: number;
  } | null;
}

export interface AiStatusResult extends AiGatewayBaseResponse {
  configured?: boolean;
  hasLiveSession: boolean;
  admin?: { name: string; role: string };
}

export interface AiPingResult extends AiGatewayBaseResponse {
  reply?: string;
  admin?: { name: string; role: string };
}

export interface OrderVerificationResult {
  confidence_score: number;
  verdict: 'match' | 'warning' | 'mismatch';
  summary: string;
  notes: AiVerificationNote[];
  suggested_fixes: string[];
}

export interface CopilotHighlight {
  label: string;
  value: string;
  tone: 'positive' | 'warning' | 'danger' | 'neutral';
}

export interface CopilotChart {
  type: 'bar' | 'horizontal_bar' | 'none';
  title: string;
  unit: string;
  points: Array<{
    label: string;
    value: number;
    tone: 'positive' | 'warning' | 'danger' | 'neutral';
  }>;
}

export type CopilotExecutableActionType =
  | 'update_menu_price'
  | 'toggle_menu_availability'
  | 'restock_ingredient'
  | 'update_min_threshold'
  | 'update_bot_announcement'
  | 'save_ai_insight';

export interface CopilotExecutableAction {
  id: string;
  action_type: CopilotExecutableActionType;
  title: string;
  description: string;
  impact_badge: string;
  target_id: string;
  target_name: string;
  numeric_value: number;
  boolean_value: boolean;
  text_value: string;
}

export interface CopilotResult {
  answer_markdown: string;
  highlights: CopilotHighlight[];
  chart?: CopilotChart;
  recommended_actions: string[];
  executable_actions?: CopilotExecutableAction[];
}

export interface ScannedInvoiceItem {
  raw_name: string;
  matched_ingredient_id: string;
  matched_ingredient_name: string;
  quantity: number;
  unit: Ingredient['unit'] | string;
  unit_cost: number;
  line_total: number;
  confidence: number;
}

export interface ScannedInvoiceResult {
  supplier_name: string;
  invoice_date: string;
  currency: string;
  invoice_total: number;
  notes: string;
  items: ScannedInvoiceItem[];
}

export interface ForecastAlert {
  ingredient_id: string;
  ingredient_name: string;
  risk_level: 'critical' | 'high' | 'medium';
  estimated_runout_text: string;
  suggested_order_qty: number;
  unit: string;
  estimated_cost_egp: number;
  supplier_name: string;
  reason: string;
}

export interface InventoryForecastResult {
  headline: string;
  urgent_alerts: ForecastAlert[];
  supplier_whatsapp_drafts: Array<{ supplier_name: string; message: string }>;
}

export interface ChurnWinbackResult {
  offer_headline: string;
  recommended_perk: string;
  telegram_message_en: string;
  telegram_message_ar: string;
  why_it_works: string;
}

export interface MenuStrategyResult {
  executive_summary: string;
  pricing_actions: Array<{
    dish_name: string;
    quadrant: 'star' | 'plowhorse' | 'puzzle' | 'dog';
    recommendation: string;
    expected_impact: string;
  }>;
  telegram_upsell_rules: string[];
}

export interface AiEnvelope<T> {
  model: string;
  latencyMs: number;
  data: T;
  interactionId?: string | null;
  usage?: AiGatewayBaseResponse['usage'];
}

export const SUPABASE_SECRETS_URL =
  'https://supabase.com/dashboard/project/agxzxjvuvgbqbyufyrqm/functions/secrets';

async function invokeGateway<R extends AiGatewayBaseResponse>(
  action: AiGatewayAction,
  payload: Record<string, unknown> = {},
  modelOverride?: AiModelId,
): Promise<R> {
  if (!isSupabaseConfigured) {
    throw new ApiError('Supabase is not configured in .env.', { code: 'UNCONFIGURED' });
  }

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (!accessToken) {
    throw new ApiError(
      'Sign in once with your Live admin account to authenticate requests to the KHEM AI Edge Function (works in both Live & Demo modes!).',
      { code: 'NO_LIVE_SESSION' },
    );
  }

  const { data, error } = await supabase.functions.invoke<R>('khem-ai-gateway', {
    body: {
      action,
      model: modelOverride ?? aiModelPrefs.getModel(),
      autoFallback: aiModelPrefs.getAutoFallback(),
      payload,
    },
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (error) {
    let detail = error.message || 'Failed to reach KHEM AI Edge Function.';
    const ctx = (error as unknown as { context?: Response }).context;
    if (ctx && typeof ctx.text === 'function') {
      try {
        const raw = await ctx.text();
        const parsed = JSON.parse(raw) as { message?: string; error?: string };
        if (parsed.message) detail = parsed.message;
        else if (parsed.error) detail = parsed.error;
      } catch {
        // Keep original error message if body isn't JSON
      }
    }
    throw new ApiError(detail, { code: 'EDGE_FUNCTION_ERROR' });
  }

  if (!data) {
    throw new ApiError('Empty response from KHEM AI Edge Function.', { code: 'EMPTY_RESPONSE' });
  }

  if (!data.ok) {
    throw new ApiError(data.message || 'AI request failed.', { code: data.code ?? 'AI_ERROR' });
  }

  return data;
}

/** Convert an uploaded File (JPG/PNG/WebP) into raw base64 + mimeType for Gemini vision calls. */
export async function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
      resolve({ base64, mimeType: file.type || 'image/jpeg' });
    };
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.readAsDataURL(file);
  });
}

export const aiService = {
  /** Check whether the user has an active session and if GEMINI_API_KEY is set on the server. */
  async checkStatus(): Promise<AiStatusResult> {
    if (!isSupabaseConfigured) {
      return { ok: false, configured: false, hasLiveSession: false, code: 'UNCONFIGURED', message: 'Supabase not configured.' };
    }
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData.session?.access_token) {
      return {
        ok: false,
        configured: false,
        hasLiveSession: false,
        code: 'NO_LIVE_SESSION',
        message: 'Sign in once with your Live admin account to enable Gemini AI (also works while exploring 35-day Demo mode).',
      };
    }
    try {
      const res = await invokeGateway<AiStatusResult>('status');
      return { ...res, hasLiveSession: true };
    } catch (err) {
      const e = err as ApiError;
      return {
        ok: false,
        configured: false,
        hasLiveSession: true,
        code: e.code ?? 'ERROR',
        message: e.message,
      };
    }
  },

  /** Run a live 1-sentence round-trip test against Gemini via the Supabase Edge Function. */
  async ping(modelOverride?: AiModelId): Promise<AiPingResult> {
    return invokeGateway<AiPingResult>('ping', {}, modelOverride);
  },

  /** Compare raw Telegram message vs. parsed order items and return confidence score + discrepancy notes. */
  async verifyOrder(payload: {
    orderNumber: number;
    telegramRawMessage: string;
    deliveryAddress: string | null;
    customerNotes: string | null;
    items: Array<{ name: string; quantity: number; unit_price: number; notes: string | null }>;
    availableMenuNames?: string[];
  }): Promise<AiEnvelope<OrderVerificationResult>> {
    const res = await invokeGateway<AiGatewayBaseResponse & { data: OrderVerificationResult }>('verify_order', payload);
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      usage: res.usage,
    };
  },

  /** Ask KHEM — Bilingual English/Arabic business analyst copilot with multi-turn memory. */
  async askCopilot(payload: {
    question: string;
    context: Record<string, unknown>;
    previousInteractionId?: string | null;
    history?: Array<{ role: 'user' | 'model'; text: string }>;
  }): Promise<AiEnvelope<CopilotResult>> {
    const res = await invokeGateway<
      AiGatewayBaseResponse & { data: CopilotResult; interactionId?: string | null }
    >('copilot', payload);
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      interactionId: res.interactionId ?? null,
      usage: res.usage,
    };
  },

  /** Multimodal Vision OCR for supplier paper receipts/invoices -> structured restock batch. */
  async scanInvoice(payload: {
    imageBase64: string;
    mimeType: string;
    ingredients: Array<{ id: string; name: string; unit: string; cost_per_unit: number | null }>;
  }): Promise<AiEnvelope<ScannedInvoiceResult>> {
    const res = await invokeGateway<AiGatewayBaseResponse & { data: ScannedInvoiceResult }>('scan_invoice', payload);
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      usage: res.usage,
    };
  },

  /** Predictive stock-out timing + smart restock quantities + WhatsApp supplier drafts. */
  async forecastInventory(payload: {
    dayOfWeek: string;
    ingredients: Array<{
      id: string;
      name: string;
      unit: string;
      current_stock: number;
      minimum_stock: number;
      cost_per_unit: number | null;
      avg_daily_usage: number;
      supplier: string | null;
    }>;
  }): Promise<AiEnvelope<InventoryForecastResult>> {
    const res = await invokeGateway<AiGatewayBaseResponse & { data: InventoryForecastResult }>(
      'forecast_inventory',
      payload,
    );
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      usage: res.usage,
    };
  },

  /** Generate hyper-personalized English & Arabic win-back offers for At-Risk VIP customers. */
  async generateWinbackOffer(payload: {
    customerName: string;
    daysSinceLastOrder: number;
    totalOrders: number;
    totalSpentEgp: number;
    favoriteDishes: string[];
    highMarginPerks: string[];
  }): Promise<AiEnvelope<ChurnWinbackResult>> {
    const res = await invokeGateway<AiGatewayBaseResponse & { data: ChurnWinbackResult }>('churn_winback', payload);
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      usage: res.usage,
    };
  },

  /** Menu Engineering strategy & Telegram bot upsell directives. */
  async generateMenuStrategy(payload: {
    dishes: Array<{
      name: string;
      category: string;
      price: number;
      food_cost: number;
      margin_pct: number;
      units_sold: number;
      quadrant: string;
    }>;
    highStockIngredients: Array<{ name: string; current_stock: number; unit: string }>;
  }): Promise<AiEnvelope<MenuStrategyResult>> {
    const res = await invokeGateway<AiGatewayBaseResponse & { data: MenuStrategyResult }>(
      'menu_recommendations',
      payload,
    );
    return {
      model: res.model ?? 'gemini-4-hydrogen',
      latencyMs: res.latencyMs ?? 0,
      data: res.data,
      usage: res.usage,
    };
  },
};
