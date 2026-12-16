// Sends queued rows from notification_outbox as WhatsApp template messages.
// Called every minute by pg_cron (see migrations/0002_whatsapp_cron.sql) or by a Database Webhook.
// Deploy:  supabase functions deploy whatsapp-notify --no-verify-jwt
import { admin, sendTemplate } from '../_shared/whatsapp.ts';

const MAX_ATTEMPTS = 3;

Deno.serve(async req => {
  // Only the scheduler may call this: it sends the shared CRON_SECRET.
  if (req.headers.get('x-cron-secret') !== Deno.env.get('CRON_SECRET')) return new Response('Forbidden', { status: 403 });

  const db = admin();
  const { data: queued, error } = await db.from('notification_outbox').select('*').eq('status', 'queued').order('id').limit(50);
  if (error) return new Response(error.message, { status: 500 });

  const results = { sent: 0, skipped: 0, failed: 0 };
  for (const msg of queued ?? []) {
    // Recipients: one member, or every opted-in active member of the society.
    let q = db.from('members').select('id, phone_e164, whatsapp_opt_in, status').eq('society_id', msg.society_id);
    q = msg.member_id ? q.eq('id', msg.member_id) : q.eq('status', 'active');
    const { data: people } = await q;
    const to = (people ?? []).filter(p => p.whatsapp_opt_in && p.phone_e164);

    if (!to.length) {
      await db.from('notification_outbox').update({ status: 'skipped', last_error: 'No opted-in recipient' }).eq('id', msg.id);
      results.skipped++; continue;
    }
    const errors: string[] = [];
    for (const p of to) {
      try { await sendTemplate(p.phone_e164!, msg.template, (msg.params ?? []) as string[]); }
      catch (e) { errors.push(`${p.id}: ${(e as Error).message}`); }
    }
    const attempts = msg.attempts + 1;
    const failedAll = errors.length === to.length;
    await db.from('notification_outbox').update({
      attempts,
      status: failedAll ? (attempts >= MAX_ATTEMPTS ? 'failed' : 'queued') : 'sent',
      sent_at: failedAll ? null : new Date().toISOString(),
      last_error: errors.length ? errors.join(' | ').slice(0, 1000) : null,
    }).eq('id', msg.id);
    failedAll ? results.failed++ : results.sent++;
  }
  return Response.json(results);
});
