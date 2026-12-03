import { withTransaction } from "../db/index.server.ts";
import { sendAlertEmail } from "./resend.server.ts";

interface PendingEmail {
  notification_id: string;
  title: string;
  body: string;
  email: string | null;
  attempt_count: number;
  attempt_id: string;
}

// Shares the existing durable alert outbox. Email and push fail/retry independently.
export async function deliverPendingAlertEmails(limit = 25): Promise<number> {
  const claimed = await withTransaction(async tx => {
    const rows = await tx.query<PendingEmail>(
      `SELECT o.notification_id,o.attempt_count,n.title,n.body,u.email
       FROM price_shield_push_outbox o
       JOIN notifications n ON n.id=o.notification_id
       JOIN users u ON u.id=o.user_id
       WHERE o.channel='email' AND o.attempt_count<10
         AND o.created_at>NOW()-INTERVAL '23 hours'
         AND ((o.status IN ('pending','failed') AND o.next_attempt_at<=NOW())
           OR (o.status='sending' AND o.lease_until<NOW()))
       ORDER BY o.next_attempt_at,o.created_at LIMIT $1
       FOR UPDATE OF o SKIP LOCKED`,
      [Math.max(1, Math.min(25, Math.floor(limit)))],
    );
    const pending: PendingEmail[] = [];
    for (const row of rows) {
      const attemptNumber = Number(row.attempt_count) + 1;
      const attempt = await tx.queryOne<{ id: string }>(
        `INSERT INTO notification_delivery_attempts(notification_id,channel,attempt_number,status)
         VALUES($1,'email',$2,'sending') RETURNING id`,
        [row.notification_id, attemptNumber],
      );
      if (!attempt) continue;
      await tx.execute(
        `UPDATE price_shield_push_outbox SET status='sending',
           attempt_count=$2,last_attempt_at=NOW(),lease_until=NOW()+INTERVAL '10 minutes'
         WHERE notification_id=$1 AND channel='email'`,
        [row.notification_id, attemptNumber],
      );
      pending.push({ ...row, attempt_count: attemptNumber, attempt_id: attempt.id });
    }
    return pending;
  });
  for (const item of claimed) {
    let providerId: string | null = null;
    let failure: string | null = null;
    try {
      if (!item.email) throw new Error("No email address on account");
      providerId = await sendAlertEmail(item.email, item.title, item.body, item.notification_id);
    } catch (error) {
      // Do not persist raw provider errors, which may contain recipient details.
      failure = item.email ? "Email provider rejected or did not confirm delivery" : "No email address on account";
      console.warn("[alert-email]", failure);
    }
    await withTransaction(async tx => {
      await tx.execute(
        `UPDATE notification_delivery_attempts SET status=$2,provider_id=$3,error=$4,finished_at=NOW()
         WHERE id=$1`,
        [item.attempt_id, providerId ? "accepted" : "failed", providerId, failure],
      );
      await tx.execute(
        `UPDATE price_shield_push_outbox SET status=$2,lease_until=NULL,last_error=$3,
           accepted_at=CASE WHEN $2='accepted' THEN NOW() ELSE accepted_at END,
           next_attempt_at=NOW()+($4::double precision*INTERVAL '1 second')
         WHERE notification_id=$1 AND channel='email' AND status='sending' AND attempt_count=$5`,
        [item.notification_id, providerId ? "accepted" : "failed", failure,
          Math.min(3600, 30 * 2 ** Math.min(item.attempt_count - 1, 7)), item.attempt_count],
      );
    });
  }
  return claimed.length;
}
