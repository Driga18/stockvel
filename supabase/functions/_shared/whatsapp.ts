// Shared helpers for the WhatsApp Cloud API (Meta). Runs on Supabase Edge Functions (Deno).
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';

export const env = (k: string) => { const v = Deno.env.get(k); if (!v) throw new Error(`Missing secret ${k}`); return v; };
export const admin = () => createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const GRAPH = 'https://graph.facebook.com/v21.0';
const toWa = (e164: string) => e164.replace(/[^\d]/g, ''); // +27821234567 -> 27821234567

async function send(body: Record<string, unknown>) {
  const res = await fetch(`${GRAPH}/${env('WHATSAPP_PHONE_NUMBER_ID')}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env('WHATSAPP_TOKEN')}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  if (!res.ok) throw new Error(`WhatsApp API ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Business-initiated message: must use a template approved in Meta Business Manager. */
export const sendTemplate = (to: string, template: string, params: string[], lang = Deno.env.get('WHATSAPP_TEMPLATE_LANG') ?? 'en') =>
  send({ to: toWa(to), type: 'template', template: { name: template, language: { code: lang },
    components: params.length ? [{ type: 'body', parameters: params.map(text => ({ type: 'text', text })) }] : [] } });

/** Free-form reply: allowed within 24 hours after the member messaged the bot. */
export const sendText = (to: string, text: string) => send({ to: toWa(to), type: 'text', text: { body: text, preview_url: false } });

export function rands(cents: number) {
  const [w, d] = (Math.abs(cents) / 100).toFixed(2).split('.');
  return `${cents < 0 ? '-' : ''}R${w.replace(/\B(?=(\d{3})+(?!\d))/g, ' ')},${d}`;
}
