import { AsyncLocalStorage } from "node:async_hooks"
import { Resend } from "resend"
import { escapeHtml } from "@/lib/sanitize"

// ─── Preview capture (story 48) ───────────────────────────────────────
// The admin email preview renders each template by calling the real send
// function inside captureEmails(). While a capture is running, nothing goes
// to Resend and nothing is written to email_logs: the message is handed back
// instead. So the preview always shows exactly what the app sends.
// Keep every send going through getResendClient().emails.send and logEmail().

export interface CapturedEmail {
  to: unknown
  subject: string
  html: string
  text?: string
}

const captureSink = new AsyncLocalStorage<CapturedEmail[]>()

export async function captureEmails(run: () => Promise<unknown>): Promise<CapturedEmail[]> {
  const sink: CapturedEmail[] = []
  await captureSink.run(sink, run)
  return sink
}

const capturingClient = {
  emails: {
    send: async (msg: { to: unknown; subject: string; html?: string; text?: string }) => {
      captureSink.getStore()?.push({ to: msg.to, subject: msg.subject, html: msg.html ?? "", text: msg.text })
      return { data: { id: "preview" }, error: null }
    },
  },
} as unknown as Resend

// Lazy-load Resend client to avoid build-time API key requirement
let resendClient: Resend | null = null

function getResendClient(): Resend {
  if (captureSink.getStore()) return capturingClient
  if (!resendClient) {
    if (!process.env.RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY is not set")
    }
    const client = new Resend(process.env.RESEND_API_KEY)

    // The SDK resolves with { data: null, error } instead of throwing when the
    // API rejects a send (e.g. an unverified from-domain). Throw so each
    // sender's catch block logs the email as failed rather than sent.
    const send = client.emails.send.bind(client.emails)
    client.emails.send = (async (...args: Parameters<typeof send>) => {
      const result = await send(...args)
      if (result.error) {
        throw new Error(result.error.message)
      }
      return result
    }) as typeof send

    resendClient = client
  }
  return resendClient
}

// The from-domain must be verified in Resend, or every send is rejected.
const FROM_EMAIL = "Tinerary <noreply@tinerary.com>"
// www is the canonical host; the bare domain redirects to it.
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://www.tinerary.com"

// ─── Shared email shell ───────────────────────────────────────────────
// Clean modern layout with Nohemi headings and warm cream + orange + black brand palette.
// ─── Email logging ─────────────────────────────────────────────────
// Logs every outbound email to the email_logs table for the admin
// communications dashboard. Uses dynamic import to avoid circular deps.

async function logEmail(params: {
  recipientEmail: string
  emailType: string
  subject: string
  status: "sent" | "failed"
  resendId?: string
  errorMessage?: string
  userId?: string
  metadata?: Record<string, unknown>
}) {
  if (captureSink.getStore()) return
  try {
    const { createClient } = await import("@supabase/supabase-js")
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serviceKey) return

    const admin = createClient(supabaseUrl, serviceKey)
    await admin.from("email_logs").insert({
      recipient_email: params.recipientEmail,
      email_type: params.emailType,
      subject: params.subject,
      status: params.status,
      resend_id: params.resendId || null,
      error_message: params.errorMessage || null,
      user_id: params.userId || null,
      metadata: params.metadata || {},
    })
  } catch (err) {
    // Never let logging failures break email delivery
    console.error("Failed to log email:", err)
  }
}

// ─── Shared postcard-style email shell ────────────────────────────────
// Warm cream + orange + black palette matching the Tinerary brand logo.
// Uses Google Fonts @import for the editorial serif "Playfair Display".
// Every email wraps its unique body content with postcardEmail().

export function postcardEmail(body: string, footerNote?: string): string {
  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="utf-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">
      <style>
        @import url('https://db.onlinewebfonts.com/c/29ddb4605533a38e086b48fa105e0d12?family=Nohemi');
        @import url('https://fonts.googleapis.com/css2?family=Nunito+Sans:wght@400;600;700&display=swap');

        body {
          margin: 0;
          padding: 0;
          background-color: #F8F3EF;
          font-family: 'Nunito Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
          color: #2B2B2B;
          -webkit-font-smoothing: antialiased;
        }
        .outer-wrap {
          max-width: 600px;
          margin: 0 auto;
          padding: 0;
        }
        .email-body {
          background: #FCFAF8;
          overflow: hidden;
        }
        /* ── masthead ── */
        .masthead {
          background: #D4792C;
          padding: 32px 36px 28px;
          text-align: center;
        }
        .masthead h1 {
          margin: 0;
          font-family: 'Nohemi', 'Nunito Sans', 'Trebuchet MS', sans-serif;
          font-weight: 700;
          font-size: 30px;
          color: #FCFAF8;
          letter-spacing: 0.5px;
        }
        .masthead .subtitle {
          margin: 8px 0 0;
          font-size: 15px;
          color: rgba(252,250,248,0.85);
          letter-spacing: 0.5px;
        }
        /* ── tag pill (replaces old stamp) ── */
        .stamp {
          display: inline-block;
          background: rgba(252,250,248,0.2);
          border-radius: 20px;
          padding: 5px 16px;
          margin-bottom: 12px;
          font-family: 'Nohemi', 'Nunito Sans', sans-serif;
          font-size: 11px;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 2px;
          color: rgba(252,250,248,0.9);
        }
        /* ── body content ── */
        .body-content {
          padding: 32px 36px;
          font-size: 15px;
          line-height: 1.7;
          color: #2B2B2B;
        }
        .body-content h2 {
          font-family: 'Nohemi', 'Nunito Sans', 'Trebuchet MS', sans-serif;
          font-weight: 700;
          font-size: 22px;
          color: #D4792C;
          margin: 0 0 12px;
        }
        .body-content h3 {
          font-family: 'Nohemi', 'Nunito Sans', 'Trebuchet MS', sans-serif;
          font-weight: 700;
          font-size: 18px;
          color: #D4792C;
          margin: 0 0 6px;
        }
        .body-content p {
          margin: 0 0 14px;
        }
        .body-content a {
          color: #D4792C;
        }
        /* ── divider ── */
        .divider {
          border: none;
          border-top: 1px solid #E8DDD4;
          margin: 28px 0;
        }
        /* ── CTA button ── */
        .cta-btn {
          display: inline-block;
          background: #D4792C;
          color: #FCFAF8 !important;
          padding: 14px 36px;
          text-decoration: none;
          border-radius: 28px;
          font-family: 'Nohemi', 'Nunito Sans', sans-serif;
          font-weight: 600;
          font-size: 15px;
          letter-spacing: 0.3px;
        }
        .cta-btn-warm {
          background: #D4792C;
        }
        .cta-btn-dark {
          background: #1A1A1A;
        }
        /* ── info card ── */
        .info-card {
          background: #F8F3EF;
          border-left: 4px solid #D4792C;
          padding: 16px 20px;
          border-radius: 0 8px 8px 0;
          margin: 18px 0;
        }
        .info-card-warm {
          border-left-color: #D4792C;
        }
        .info-card-alert {
          background: #FEF0EC;
          border-left-color: #D4792C;
        }
        /* ── detail row ── */
        .detail-row {
          margin: 8px 0;
          font-size: 15px;
        }
        .detail-label {
          font-weight: 600;
          color: #D4792C;
        }
        /* ── footer ── */
        .email-footer {
          border-top: 1px solid #E8DDD4;
          padding: 24px 36px;
          text-align: center;
          font-size: 13px;
          color: #9B8E7E;
        }
        .email-footer .brand {
          font-family: 'Nohemi', 'Nunito Sans', sans-serif;
          font-weight: 700;
          font-size: 20px;
          color: #D4792C;
          margin-bottom: 4px;
          letter-spacing: 2px;
          text-transform: uppercase;
        }
      </style>
    </head>
    <body>
      <div class="outer-wrap">
        <div class="email-body">
          ${body}
          <div class="email-footer">
            <div class="brand">Tinerary</div>
            <p style="margin: 4px 0 0;">The world is waiting for you.</p>
            ${footerNote ? `<p style="margin: 10px 0 0; font-size: 12px; color: #B8A99A;">${footerNote}</p>` : ''}
          </div>
        </div>
      </div>
    </body>
    </html>
  `
}

/**
 * Send welcome email to new users
 */
export async function sendWelcomeEmail(email: string, name?: string | null) {
  try {
    const safeName = escapeHtml(name || "there")
    const resend = getResendClient()
    const subject = "Welcome aboard, traveler!"
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <!-- Logo header -->
        <div style="background:#F8F3EF;padding:36px 36px 20px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:220px;height:auto;" width="220">
        </div>

        <!-- Welcome heading -->
        <div style="padding:40px 36px 0;text-align:center;">
          <h1 style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#D4792C;margin:0 0 10px;line-height:1.2;">Welcome to Tinerary</h1>
          <p style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;color:#D4792C;letter-spacing:3px;text-transform:uppercase;margin:0 0 28px;font-weight:600;">The world is waiting for you</p>
        </div>

        <!-- Hero travel image -->
        <div style="padding:0;">
          <img src="${APP_URL}/email/welcome-hero.jpg" alt="Your next adventure awaits" style="display:block;width:100%;height:auto;" width="600">
        </div>

        <!-- Body -->
        <div class="body-content" style="padding-top:0;">
          <p style="font-size:16px;line-height:1.7;text-align:center;">Hi ${safeName}, we're so glad you're here. Tinerary is your home for planning trips, sharing adventures, and making every journey unforgettable.</p>

          <hr class="divider">

          <!-- Feature highlights -->
          <table width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 28px;">
            <tr>
              <td style="padding:12px 0;vertical-align:top;">
                <h3 style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#D4792C;margin:0 0 4px;">Plan &amp; Share</h3>
                <p style="margin:0;font-size:14px;line-height:1.6;color:#2B2B2B;">Create stunning trips with maps, photos, and schedules &mdash; then share with a single link.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 0;border-top:1px solid #E8DDD4;vertical-align:top;">
                <h3 style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#D4792C;margin:0 0 4px;">Travel Together</h3>
                <p style="margin:0;font-size:14px;line-height:1.6;color:#2B2B2B;">Follow friends, collaborate on trips in real time, and keep everyone on the same page.</p>
              </td>
            </tr>
            <tr>
              <td style="padding:12px 0;border-top:1px solid #E8DDD4;vertical-align:top;">
                <h3 style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#D4792C;margin:0 0 4px;">Stay On Track</h3>
                <p style="margin:0;font-size:14px;line-height:1.6;color:#2B2B2B;">Smart countdown reminders, calendar exports, and expense splitting keep everything on course.</p>
              </td>
            </tr>
          </table>

          <div style="text-align:center;padding:8px 0 12px;">
            <a href="${APP_URL}/" class="cta-btn" style="display:inline-block;background:#D4792C;color:#FCFAF8;padding:14px 44px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:600;font-size:16px;">Start Exploring</a>
          </div>
        </div>
      `, 'Happy travels from the Tinerary crew.'),
    })
    await logEmail({ recipientEmail: email, emailType: "welcome", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending welcome email:", error)
    await logEmail({ recipientEmail: email, emailType: "welcome", subject: "Welcome aboard, traveler!", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send event invitation email
 */
export async function sendEventInviteEmail(
  recipientEmail: string,
  recipientName: string,
  eventTitle: string,
  eventDate: string,
  eventLocation: string,
  inviterName: string,
  eventId: string
) {
  try {
    const eventUrl = `${APP_URL}/event/${eventId}`
    const safeEventTitle = escapeHtml(eventTitle)
    const safeEventDate = escapeHtml(eventDate)
    const safeEventLocation = escapeHtml(eventLocation)
    const safeInviterName = escapeHtml(inviterName)

    const subject = `You're invited to ${eventTitle}`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#D4792C;padding:48px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:rgba(252,250,248,0.7);margin-bottom:16px;">Guess What</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:40px;color:#FCFAF8;line-height:1.1;">You're Invited!</h1>
        </div>

        <!-- Event details block -->
        <div style="background:#2c2420;padding:36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:3px;color:#D4792C;margin-bottom:16px;">The Event</div>
          <h2 style="margin:0 0 20px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:28px;color:#FCFAF8;line-height:1.2;">${safeEventTitle}</h2>
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              <td style="width:50%;padding:12px 8px;text-align:center;border:2px solid rgba(252,250,248,0.15);border-radius:12px 0 0 12px;">
                <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:2px;color:#D4792C;margin-bottom:6px;">When</div>
                <div style="font-family:'Nunito Sans',sans-serif;font-size:14px;font-weight:600;color:#FCFAF8;">${safeEventDate}</div>
              </td>
              <td style="width:50%;padding:12px 8px;text-align:center;border:2px solid rgba(252,250,248,0.15);border-left:none;border-radius:0 12px 12px 0;">
                <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:2px;color:#D4792C;margin-bottom:6px;">Where</div>
                <div style="font-family:'Nunito Sans',sans-serif;font-size:14px;font-weight:600;color:#FCFAF8;">${safeEventLocation}</div>
              </td>
            </tr>
          </table>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Invited by block -->
        <div style="background:#F8F3EF;padding:32px 36px;text-align:center;">
          <div style="font-family:'Nunito Sans',sans-serif;font-size:15px;color:#5C4F42;margin-bottom:4px;">Invited by</div>
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:22px;color:#2c2420;">${safeInviterName}</div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- RSVP block -->
        <div style="background:#F8F3EF;padding:36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:3px;color:#D4792C;margin-bottom:16px;">Are You Going?</div>
          <table width="100%" cellpadding="0" cellspacing="0"><tr>
            <td style="width:33%;padding:4px;text-align:center;">
              <a href="${eventUrl}?rsvp=accept" style="display:inline-block;background:#16a34a;color:#FCFAF8;padding:14px 0;width:100%;max-width:140px;text-decoration:none;border-radius:24px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:14px;">Going</a>
            </td>
            <td style="width:33%;padding:4px;text-align:center;">
              <a href="${eventUrl}?rsvp=tentative" style="display:inline-block;background:#d97706;color:#FCFAF8;padding:14px 0;width:100%;max-width:140px;text-decoration:none;border-radius:24px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:14px;">Maybe</a>
            </td>
            <td style="width:33%;padding:4px;text-align:center;">
              <a href="${eventUrl}?rsvp=decline" style="display:inline-block;background:#dc2626;color:#FCFAF8;padding:14px 0;width:100%;max-width:140px;text-decoration:none;border-radius:24px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:14px;">Can't Go</a>
            </td>
          </tr></table>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#D4792C;padding:32px 36px;text-align:center;">
          <p style="margin:0 0 20px;font-family:'Nunito Sans',sans-serif;font-size:15px;font-weight:600;color:#FCFAF8;line-height:1.5;">View the full trip and details</p>
          <a href="${eventUrl}" style="display:inline-block;background:#FCFAF8;color:#D4792C;padding:14px 40px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:15px;letter-spacing:0.5px;">View Event</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `, 'See you there!'),
    })
    await logEmail({ recipientEmail, emailType: "event_invite", subject, status: "sent", resendId: resendData?.id, metadata: { eventId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending event invite email:", error)
    await logEmail({ recipientEmail, emailType: "event_invite", subject: `You're invited to ${eventTitle}`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send event reminder email
 */
export async function sendEventReminderEmail(
  recipientEmail: string,
  recipientName: string,
  eventTitle: string,
  eventDate: string,
  eventLocation: string,
  eventId: string,
  hoursUntil: number
) {
  try {
    const eventUrl = `${APP_URL}/event/${eventId}`
    const timeText = hoursUntil < 24 ? `in ${hoursUntil} hours` : `tomorrow`
    const safeEventTitle = escapeHtml(eventTitle)
    const safeRecipientName = escapeHtml(recipientName)
    const safeEventDate = escapeHtml(eventDate)
    const safeEventLocation = escapeHtml(eventLocation)

    const subject = `Reminder: ${eventTitle} is ${timeText}`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <div class="masthead">
          <div class="stamp">Heads Up</div>
          <h1>${safeEventTitle}</h1>
          <p class="subtitle">is coming up ${timeText} &mdash; get excited!</p>
        </div>
        <div class="body-content">
          <p>Hi ${safeRecipientName},</p>
          <p>Friendly nudge &mdash; the fun is almost here!</p>

          <div style="text-align:center;margin:22px 0;">
            <div style="display:inline-block;background:#F8F3EF;border:2px solid #D4792C;border-radius:8px;padding:16px 32px;">
              <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:28px;font-weight:700;color:#D4792C;line-height:1;">${timeText}</div>
              <div style="font-size:12px;color:#9B8E7E;margin-top:4px;text-transform:uppercase;letter-spacing:1px;">and counting</div>
            </div>
          </div>

          <div class="info-card info-card-warm">
            <div class="detail-row">
              <span class="detail-label">When:</span> ${safeEventDate}
            </div>
            <div class="detail-row">
              <span class="detail-label">Where:</span> ${safeEventLocation}
            </div>
          </div>

          <p>Make sure everything's packed, planned, and ready to go!</p>

          <hr class="divider">
          <p style="text-align:center;">
            <a href="${eventUrl}" class="cta-btn cta-btn-warm">View Event Details</a>
          </p>
        </div>
      `),
    })
    await logEmail({ recipientEmail, emailType: "event_reminder", subject, status: "sent", resendId: resendData?.id, metadata: { eventId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending reminder email:", error)
    await logEmail({ recipientEmail, emailType: "event_reminder", subject: `Reminder: ${eventTitle}`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send new follower notification email
 */
export async function sendNewFollowerEmail(
  recipientEmail: string,
  recipientName: string,
  followerName: string,
  followerUsername: string,
  followerAvatarUrl: string | null
) {
  try {
    const profileUrl = `${APP_URL}/user/${encodeURIComponent(followerUsername)}`
    const safeFollowerName = escapeHtml(followerName)
    const safeFollowerUsername = escapeHtml(followerUsername)

    const avatarHtml = followerAvatarUrl
      ? `<img src="${escapeHtml(followerAvatarUrl)}" alt="${safeFollowerName}" style="width:80px;height:80px;border-radius:50%;border:3px solid #D4792C;margin:0 auto 16px;display:block;">`
      : `<div style="width:80px;height:80px;border-radius:50%;background:#F8F3EF;border:3px solid #D4792C;margin:0 auto 16px;line-height:80px;font-family:'Nohemi','Nunito Sans',sans-serif;font-size:32px;color:#D4792C;font-weight:700;text-align:center;">${escapeHtml((followerName || '?')[0].toUpperCase())}</div>`

    const subject = `${followerName} is now following your travels`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#D4792C;padding:48px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:rgba(252,250,248,0.7);margin-bottom:16px;">New Travel Buddy</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:40px;color:#FCFAF8;line-height:1.1;">You've Got a New Follower!</h1>
        </div>

        <!-- Profile block -->
        <div style="background:#2c2420;padding:40px 36px;text-align:center;">
          ${avatarHtml}
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:26px;color:#FCFAF8;margin-bottom:4px;">${safeFollowerName}</div>
          <div style="font-family:'Nunito Sans',sans-serif;font-size:15px;color:#D4792C;">@${safeFollowerUsername}</div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Message block -->
        <div style="background:#F8F3EF;padding:32px 36px;text-align:center;">
          <div style="display:inline-block;background:#D4792C;border-radius:20px;padding:8px 28px;">
            <span style="font-family:'Nunito Sans',sans-serif;color:#FCFAF8;font-weight:600;font-size:14px;">is now following your adventures</span>
          </div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#D4792C;padding:40px 36px;text-align:center;">
          <p style="margin:0 0 24px;font-family:'Nunito Sans',sans-serif;font-size:17px;font-weight:600;color:#FCFAF8;line-height:1.5;">Check out their profile and say hello</p>
          <a href="${profileUrl}" style="display:inline-block;background:#FCFAF8;color:#D4792C;padding:16px 48px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;letter-spacing:0.5px;">Say Hello</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `),
    })
    await logEmail({ recipientEmail, emailType: "new_follower", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending new follower email:", error)
    await logEmail({ recipientEmail, emailType: "new_follower", subject: `${followerName} is now following your travels`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send new like notification email
 */
export async function sendNewLikeEmail(
  recipientEmail: string,
  recipientName: string,
  likerName: string,
  eventTitle: string,
  eventId: string
) {
  try {
    const eventUrl = `${APP_URL}/event/${eventId}`
    const safeLikerName = escapeHtml(likerName)
    const safeEventTitle = escapeHtml(eventTitle)

    const subject = `${likerName} liked "${eventTitle}"`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#D4792C;padding:48px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:rgba(252,250,248,0.7);margin-bottom:16px;">Someone Loves It</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#FCFAF8;line-height:1.1;">${safeEventTitle}</h1>
        </div>

        <!-- Like block -->
        <div style="background:#2c2420;padding:40px 36px;text-align:center;">
          <div style="font-size:48px;line-height:1;margin-bottom:16px;">&#10084;</div>
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:22px;color:#FCFAF8;margin-bottom:8px;">${safeLikerName}</div>
          <div style="display:inline-block;background:#D4792C;border-radius:20px;padding:8px 28px;">
            <span style="font-family:'Nunito Sans',sans-serif;color:#FCFAF8;font-weight:600;font-size:14px;">liked this</span>
          </div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#D4792C;padding:40px 36px;text-align:center;">
          <p style="margin:0 0 24px;font-family:'Nunito Sans',sans-serif;font-size:17px;font-weight:600;color:#FCFAF8;line-height:1.5;">Your travels are inspiring others</p>
          <a href="${eventUrl}" style="display:inline-block;background:#FCFAF8;color:#D4792C;padding:16px 48px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;letter-spacing:0.5px;">View Trip</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `),
    })
    await logEmail({ recipientEmail, emailType: "new_like", subject, status: "sent", resendId: resendData?.id, metadata: { eventId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending like notification email:", error)
    await logEmail({ recipientEmail, emailType: "new_like", subject: `${likerName} liked "${eventTitle}"`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send new comment notification email
 */
export async function sendNewCommentEmail(
  recipientEmail: string,
  recipientName: string,
  commenterName: string,
  commentText: string,
  eventTitle: string,
  eventId: string
) {
  try {
    const eventUrl = `${APP_URL}/event/${eventId}`
    const safeCommenterName = escapeHtml(commenterName)
    const safeCommentText = escapeHtml(commentText)
    const safeEventTitle = escapeHtml(eventTitle)

    const subject = `${commenterName} left a note on ${eventTitle}`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#D4792C;padding:48px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:rgba(252,250,248,0.7);margin-bottom:16px;">New Comment</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#FCFAF8;line-height:1.1;">${safeEventTitle}</h1>
        </div>

        <!-- Comment block -->
        <div style="background:#2c2420;padding:40px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:3px;color:#D4792C;margin-bottom:20px;"><span style="text-transform:none;letter-spacing:0;">${safeCommenterName}</span> says</div>
          <div style="background:rgba(252,250,248,0.08);border-radius:12px;padding:28px 24px;margin:0 auto;max-width:460px;">
            <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:36px;color:#D4792C;line-height:1;margin-bottom:8px;">&ldquo;</div>
            <div style="font-family:'Nunito Sans',sans-serif;font-style:italic;font-size:17px;color:#FCFAF8;line-height:1.7;padding:0 8px;">${safeCommentText}</div>
            <div style="text-align:right;font-family:'Nunito Sans',sans-serif;font-size:14px;color:rgba(252,250,248,0.5);margin-top:12px;">&mdash; ${safeCommenterName}</div>
          </div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Event context block -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <div style="font-family:'Nunito Sans',sans-serif;font-size:14px;color:#5C4F42;margin-bottom:4px;">On your event</div>
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:20px;color:#2c2420;">${safeEventTitle}</div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#D4792C;padding:40px 36px;text-align:center;">
          <p style="margin:0 0 24px;font-family:'Nunito Sans',sans-serif;font-size:17px;font-weight:600;color:#FCFAF8;line-height:1.5;">Don't leave them hanging</p>
          <a href="${eventUrl}" style="display:inline-block;background:#FCFAF8;color:#D4792C;padding:16px 48px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;letter-spacing:0.5px;">Join the Conversation</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `),
    })
    await logEmail({ recipientEmail, emailType: "new_comment", subject, status: "sent", resendId: resendData?.id, metadata: { eventId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending comment notification email:", error)
    await logEmail({ recipientEmail, emailType: "new_comment", subject: `${commenterName} left a note on ${eventTitle}`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send password reset email
 */
export async function sendPasswordResetEmail(email: string, resetToken: string) {
  try {
    const resetUrl = `${APP_URL}/auth/reset-password?token=${resetToken}`

    const subject = "Reset your Tinerary password"
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background:#1A1A1A;">
          <div class="stamp">Password Reset</div>
          <h1>No worries, let's fix this</h1>
        </div>
        <div class="body-content">
          <p>We got your request to reset your password. It happens to the best of us! Click below to pick a new one:</p>

          <p style="text-align:center;margin:28px 0;">
            <a href="${resetUrl}" class="cta-btn" style="background:#1A1A1A;border-radius:28px;">Reset Password</a>
          </p>

          <div class="info-card info-card-alert" style="border-radius:0 8px 8px 0;">
            <strong>This link expires in 1 hour.</strong><br>
            If you didn't request this, you can safely ignore this email &mdash; your password won't change.
          </div>
        </div>
      `),
    })
    await logEmail({ recipientEmail: email, emailType: "password_reset", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending password reset email:", error)
    await logEmail({ recipientEmail: email, emailType: "password_reset", subject: "Reset your Tinerary password", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * The link that signs someone in without a password. Sent from "send the
 * link": to a new account as its way back in, and to an address that already
 * has an account as the way to finish sending the plan it just made.
 * Copy is lowercase, like the rest of the interface.
 */
export async function sendSignInLinkEmail(params: { email: string; tokenHash: string; next: string; reason: "first-plan" | "finish-plan" | "sign-in" }) {
  const copy = {
    "first-plan": {
      subject: "your tinerary sign-in link",
      heading: "your plan is saved",
      body: "your link is ready to share. this button signs you back in to tinerary, on this device or any other. no password needed.",
      button: "sign in to tinerary",
    },
    "finish-plan": {
      subject: "finish sending your plan",
      heading: "your plan is waiting",
      body: "open this on any device to sign in. the plan you just made will be there, ready to send.",
      button: "sign in and send my plan",
    },
    "sign-in": {
      subject: "your tinerary sign-in link",
      heading: "sign in to tinerary",
      body: "this button signs you in, on this device or any other. no password needed.",
      button: "sign in to tinerary",
    },
  }[params.reason]
  const subject = copy.subject
  try {
    const url = `${APP_URL}/auth/confirm?token_hash=${encodeURIComponent(params.tokenHash)}&next=${encodeURIComponent(params.next)}`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: params.email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background:#1A1A1A;">
          <h1 style="text-transform:lowercase;">${copy.heading}</h1>
        </div>
        <div class="body-content" style="text-transform:lowercase;">
          <p>${copy.body}</p>

          <p style="text-align:center;margin:28px 0;">
            <a href="${url}" class="cta-btn" style="background:#1A1A1A;border-radius:28px;text-transform:lowercase;">${copy.button}</a>
          </p>

          <div class="info-card info-card-alert" style="border-radius:0 8px 8px 0;">
            <strong>this link works once and expires in 1 hour.</strong><br>
            if you didn&rsquo;t ask for it, ignore this email. nothing changes.
          </div>
        </div>
      `),
    })
    await logEmail({ recipientEmail: params.email, emailType: "sign_in_link", subject, status: "sent", resendId: resendData?.id })
    return { success: true as const }
  } catch (error: any) {
    console.error("Error sending sign-in link email:", error)
    await logEmail({ recipientEmail: params.email, emailType: "sign_in_link", subject, status: "failed", errorMessage: error.message })
    return { success: false as const, error: error.message as string }
  }
}

/**
 * Send countdown reminder email
 */
export async function sendCountdownReminderEmail(params: {
  email: string
  name?: string
  itineraryTitle: string
  itineraryId: string
  timeRemaining: string
  eventDate: string
  /** IANA timezone the event date is shown in; the server's zone when omitted. */
  timeZone?: string
  location?: string
  eventType?: "event" | "trip"
}) {
  const { email, name, itineraryTitle, itineraryId, timeRemaining, eventDate, timeZone, location, eventType = "event" } = params
  try {
    const eventUrl = `${APP_URL}/event/${itineraryId}`
    const typeLabel = eventType === "trip" ? "trip" : "event"
    const safeTitle = escapeHtml(itineraryTitle)
    const safeName = escapeHtml(name || "there")
    const safeLocation = location ? escapeHtml(location) : null

    const subject = `${timeRemaining} until ${itineraryTitle}!`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background: linear-gradient(135deg, #D4792C 0%, #E09A5C 100%);">
          <div class="stamp">Countdown</div>
          <h1>${safeTitle}</h1>
          <p class="subtitle">The countdown is on!</p>
        </div>
        <div class="body-content">
          <p>Hi ${safeName},</p>

          <div style="text-align:center;margin:28px 0;">
            <div style="display:inline-block;background:#F8F3EF;border:3px solid #D4792C;border-radius:12px;padding:24px 40px;">
              <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:48px;font-weight:700;color:#D4792C;line-height:1;">${escapeHtml(timeRemaining)}</div>
              <div style="font-size:12px;color:#9B8E7E;margin-top:8px;text-transform:uppercase;letter-spacing:2px;">until your ${typeLabel}</div>
            </div>
          </div>

          <div class="info-card" style="border-radius:8px;border-left:4px solid #D4792C;">
            <div class="detail-row">
              <span class="detail-label">When:</span> ${new Date(eventDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', timeZone })}
            </div>
            ${safeLocation ? `<div class="detail-row"><span class="detail-label">Where:</span> ${safeLocation}</div>` : ''}
          </div>

          <p style="text-align:center;font-family:'Nohemi','Nunito Sans',sans-serif;font-style:italic;color:#D4792C;">The adventure is almost here &mdash; make sure you're ready!</p>

          <hr class="divider">
          <p style="text-align:center;">
            <a href="${eventUrl}" class="cta-btn cta-btn-warm">View ${eventType === "trip" ? "Trip" : "Event"} Details</a>
          </p>
        </div>
      `),
    })
    await logEmail({ recipientEmail: email, emailType: "countdown_reminder", subject, status: "sent", resendId: resendData?.id, metadata: { itineraryId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending countdown reminder email:", error)
    await logEmail({ recipientEmail: email, emailType: "countdown_reminder", subject: `${timeRemaining} until ${itineraryTitle}!`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send event started notification email
 */
export async function sendEventStartedEmail(params: {
  email: string
  name?: string
  itineraryTitle: string
  itineraryId: string
  location?: string
  eventType?: "event" | "trip"
}) {
  const { email, name, itineraryTitle, itineraryId, location, eventType = "event" } = params
  try {
    const eventUrl = `${APP_URL}/event/${itineraryId}`
    const safeTitle = escapeHtml(itineraryTitle)
    const safeName = escapeHtml(name || "there")
    const safeLocation = location ? escapeHtml(location) : null

    const subject = `${itineraryTitle} is happening now!`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background: linear-gradient(135deg, #D4792C 0%, #E09A5C 100%);">
          <div class="stamp">It's Go Time</div>
          <h1>${safeTitle}</h1>
          <p class="subtitle">is officially underway!</p>
        </div>
        <div class="body-content" style="text-align:center;">
          <p style="text-align:left;">Hi ${safeName},</p>

          <div style="margin:20px 0;">
            <div style="display:inline-block;background:#FEF0E6;border:3px solid #D4792C;border-radius:12px;padding:16px 32px;">
              <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:24px;color:#D4792C;letter-spacing:1px;text-transform:uppercase;">Happening Now</div>
            </div>
          </div>

          <h2 style="color:#D4792C;font-size:24px;">${safeTitle}</h2>
          ${safeLocation ? `<p style="color:#9B8E7E;font-style:italic;">at ${safeLocation}</p>` : ''}

          <p style="font-size:16px;">Your ${eventType} has begun &mdash; soak it all in!</p>

          <hr class="divider">
          <a href="${eventUrl}" class="cta-btn">View ${eventType === "trip" ? "Trip" : "Event"}</a>
        </div>
      `),
    })
    await logEmail({ recipientEmail: email, emailType: "event_started", subject, status: "sent", resendId: resendData?.id, metadata: { itineraryId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending event started email:", error)
    await logEmail({ recipientEmail: email, emailType: "event_started", subject: `${itineraryTitle} is happening now!`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Build the subject and HTML for WhatsNew. The send function and the
 * admin preview both use this, so the preview is exactly what recipients get.
 */
export function renderWhatsNewEmail(name?: string): { subject: string; html: string } {
  const safeName = escapeHtml(name || "there")

  const subject = "Postcards from the team: what's new on Tinerary"
  return {
    subject,
    html: postcardEmail(`
        <div class="masthead" style="background:#1A1A1A;">
          <h1 style="font-size:36px;line-height:1.1;">Your Tinerary<br><span style="font-style:italic;font-weight:400;">in Motion</span></h1>
          <p class="subtitle">What's new &amp; what's next for your travels</p>
        </div>
        <div class="body-content">
          <p>Hi ${safeName},</p>
          <p>Here's your latest dispatch from Tinerary HQ &mdash; new features, improvements, and a few things we think you'll love.</p>

          <!-- Stat-style highlight cards -->
          <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
            <tr>
              <td style="width:50%;padding-right:8px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:24px;text-align:center;">
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:32px;font-weight:700;color:#D4792C;line-height:1;">4</div>
                  <div style="font-size:15px;font-weight:700;color:#1A1A1A;margin:12px 0 8px;">New features this month</div>
                  <div style="display:inline-block;background:#1A1A1A;border-radius:8px;padding:4px 10px;">
                    <span style="color:#FCFAF8;font-size:12px;font-weight:700;">Just shipped</span>
                  </div>
                </div>
              </td>
              <td style="width:50%;padding-left:8px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:24px;text-align:center;">
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:32px;font-weight:700;color:#D4792C;line-height:1;">3x</div>
                  <div style="font-size:15px;font-weight:700;color:#1A1A1A;margin:12px 0 8px;">Faster trip planning</div>
                  <div style="display:inline-block;background:#1A1A1A;border-radius:8px;padding:4px 10px;">
                    <span style="color:#FCFAF8;font-size:12px;font-weight:700;">&#8593; Improved</span>
                  </div>
                </div>
              </td>
            </tr>
          </table>

          <!-- Feature cards with dark header bar -->
          <div style="margin:28px 0;">
            <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:16px;">
              <div style="background:#D4792C;padding:12px 20px;">
                <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Enhanced Event Planning</span>
              </div>
              <div style="padding:16px 20px;">
                <p style="margin:0;color:#1A1A1A;font-size:15px;line-height:1.6;">Create beautiful trips with interactive maps, photo galleries, and detailed day-by-day schedules.</p>
              </div>
            </div>

            <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:16px;">
              <div style="background:#D4792C;padding:12px 20px;">
                <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Smart Reminders</span>
              </div>
              <div style="padding:16px 20px;">
                <p style="margin:0;color:#1A1A1A;font-size:15px;line-height:1.6;">Countdown reminders at 5 days, 2 days, 1 day, and 2 hours before departure so you're never caught off guard.</p>
              </div>
            </div>

            <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:16px;">
              <div style="background:#D4792C;padding:12px 20px;">
                <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Travel Together</span>
              </div>
              <div style="padding:16px 20px;">
                <p style="margin:0;color:#1A1A1A;font-size:15px;line-height:1.6;">Follow friends, share events, and collaborate on trip planning in real time.</p>
              </div>
            </div>

            <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;">
              <div style="background:#D4792C;padding:12px 20px;">
                <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Expense Tracking</span>
              </div>
              <div style="padding:16px 20px;">
                <p style="margin:0;color:#1A1A1A;font-size:15px;line-height:1.6;">Log costs on the go and split expenses with your travel companions &mdash; no awkward math required.</p>
              </div>
            </div>
          </div>

          <!-- Travel tip card -->
          <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin:28px 0;">
            <div style="padding:16px 20px 0 20px;">
              <div style="display:inline-block;background:#1A1A1A;border-radius:8px;padding:5px 12px;">
                <span style="color:#FCFAF8;font-size:14px;font-weight:700;">&#10003; Travel tip</span>
              </div>
            </div>
            <div style="padding:12px 20px 20px;">
              <p style="margin:0;font-size:15px;line-height:1.6;">Share your trip link with friends before a trip &mdash; they can RSVP, add suggestions, and follow along without needing an account.</p>
            </div>
          </div>

          <!-- Referral-style CTA card -->
          <div style="background:#F8F3EF;border:2px solid #1A1A1A;border-radius:16px;padding:24px;text-align:center;margin:28px 0;">
            <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:20px;font-weight:700;color:#1A1A1A;margin-bottom:8px;">Spread the wanderlust</div>
            <p style="margin:0 0 16px;font-size:15px;color:#5C4F42;">Know someone planning a trip? Share Tinerary and plan together.</p>
            <a href="${APP_URL}/" class="cta-btn">Explore Tinerary</a>
          </div>
        </div>
      `, 'You received this because you signed up for Tinerary.'),
  }
}

/**
 * Send "What's New" marketing email to users
 */
export async function sendWhatsNewEmail(params: {
  email: string
  name?: string
}) {
  const { email, name } = params
  try {
    const { subject, html } = renderWhatsNewEmail(name)
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html,
    })
    await logEmail({ recipientEmail: email, emailType: "whats_new", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending what's new email:", error)
    await logEmail({ recipientEmail: email, emailType: "whats_new", subject: "Postcards from the team: what's new on Tinerary", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send invitation email to a non-user (someone not yet on Tinerary)
 */
export async function sendInvitationEmail(params: {
  recipientEmail: string
  inviterName: string
  itineraryTitle: string
  itineraryId: string
  eventDate?: string
  eventLocation?: string
}) {
  const { recipientEmail, inviterName, itineraryTitle, itineraryId, eventDate, eventLocation } = params
  try {
    const inviteUrl = `${APP_URL}/auth?invite=${encodeURIComponent(itineraryId)}&email=${encodeURIComponent(recipientEmail)}`
    const safeTitle = escapeHtml(itineraryTitle)
    const safeInviterName = escapeHtml(inviterName)
    const safeEventDate = eventDate ? escapeHtml(eventDate) : null
    const safeEventLocation = eventLocation ? escapeHtml(eventLocation) : null

    const subject = `${inviterName} invited you to join "${itineraryTitle}" on Tinerary`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: recipientEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#D4792C;padding:48px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:rgba(252,250,248,0.7);margin-bottom:16px;">You're Invited</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#FCFAF8;line-height:1.1;">${safeTitle}</h1>
        </div>

        <!-- Event details block -->
        <div style="background:#2c2420;padding:36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;text-transform:uppercase;letter-spacing:3px;color:#D4792C;margin-bottom:16px;">Invited By</div>
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:24px;color:#FCFAF8;margin-bottom:20px;">${safeInviterName}</div>
          ${safeEventDate || safeEventLocation ? `
          <table width="100%" cellpadding="0" cellspacing="0">
            <tr>
              ${safeEventDate ? `
              <td style="${safeEventLocation ? 'width:50%;' : 'width:100%;'}padding:12px 8px;text-align:center;border:2px solid rgba(252,250,248,0.15);border-radius:${safeEventLocation ? '12px 0 0 12px' : '12px'};">
                <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:2px;color:#D4792C;margin-bottom:6px;">When</div>
                <div style="font-family:'Nunito Sans',sans-serif;font-size:14px;font-weight:600;color:#FCFAF8;">${safeEventDate}</div>
              </td>
              ` : ''}
              ${safeEventLocation ? `
              <td style="${safeEventDate ? 'width:50%;' : 'width:100%;'}padding:12px 8px;text-align:center;border:2px solid rgba(252,250,248,0.15);${safeEventDate ? 'border-left:none;' : ''}border-radius:${safeEventDate ? '0 12px 12px 0' : '12px'};">
                <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:10px;text-transform:uppercase;letter-spacing:2px;color:#D4792C;margin-bottom:6px;">Where</div>
                <div style="font-family:'Nunito Sans',sans-serif;font-size:14px;font-weight:600;color:#FCFAF8;">${safeEventLocation}</div>
              </td>
              ` : ''}
            </tr>
          </table>
          ` : ''}
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#D4792C;padding:40px 36px;text-align:center;">
          <p style="margin:0 0 24px;font-family:'Nunito Sans',sans-serif;font-size:17px;font-weight:600;color:#FCFAF8;line-height:1.5;">Sign up for Tinerary to view the full trip and RSVP</p>
          <a href="${inviteUrl}" style="display:inline-block;background:#FCFAF8;color:#D4792C;padding:16px 48px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;letter-spacing:0.5px;">Join &amp; RSVP</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `, 'See you there!'),
    })
    await logEmail({ recipientEmail, emailType: "invitation", subject, status: "sent", resendId: resendData?.id, metadata: { itineraryId } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending invitation email:", error)
    await logEmail({ recipientEmail, emailType: "invitation", subject: `You're invited to ${itineraryTitle}`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send sign-in alert email with "That wasn't me" revoke link
 */
export async function sendSignInAlertEmail(params: {
  email: string
  name?: string
  ipAddress?: string
  userAgent?: string
  deviceInfo?: string
  revokeToken: string
  signInTime: string
}) {
  const { email, name, ipAddress, userAgent, deviceInfo, revokeToken, signInTime } = params
  try {
    const revokeUrl = `${APP_URL}/api/auth/revoke-sessions?token=${encodeURIComponent(revokeToken)}`
    const formattedTime = new Date(signInTime).toLocaleString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short",
    })

    // Parse a friendly device name from the user agent
    let deviceDisplay = deviceInfo || "Unknown device"
    if (!deviceInfo && userAgent) {
      if (userAgent.includes("iPhone")) deviceDisplay = "iPhone"
      else if (userAgent.includes("iPad")) deviceDisplay = "iPad"
      else if (userAgent.includes("Android")) deviceDisplay = "Android device"
      else if (userAgent.includes("Mac")) deviceDisplay = "Mac"
      else if (userAgent.includes("Windows")) deviceDisplay = "Windows PC"
      else if (userAgent.includes("Linux")) deviceDisplay = "Linux computer"
      else deviceDisplay = "Web browser"
    }

    const subject = "New sign-in to your Tinerary account"
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background:#3D3229;">
          <div class="stamp">Security Alert</div>
          <h1>New Sign-In Detected</h1>
          <p class="subtitle">Your account was just accessed</p>
        </div>
        <div class="body-content">
          <p>Hi ${escapeHtml(name || "there")},</p>
          <p>We noticed a new sign-in to your Tinerary account. Here are the details:</p>

          <div class="info-card" style="background:#FFFDF9; border: 1px solid #D6C9B6; border-left: 3px solid #1A7B7E;">
            <div class="detail-row">
              <span class="detail-label">When:</span> ${escapeHtml(formattedTime)}
            </div>
            <div class="detail-row">
              <span class="detail-label">Device:</span> ${escapeHtml(deviceDisplay)}
            </div>
            ${ipAddress ? `<div class="detail-row"><span class="detail-label">IP Address:</span> ${escapeHtml(ipAddress)}</div>` : ""}
          </div>

          <p>If this was you, no action is needed.</p>

          <div class="info-card info-card-alert">
            <strong>Wasn't you?</strong><br>
            If you didn't sign in, someone else may have access to your account. Click below to immediately sign out all devices and secure your account.
          </div>

          <p style="text-align:center;margin:28px 0;">
            <a href="${revokeUrl}" class="cta-btn" style="background:#C75B3A;">That Wasn't Me &mdash; Sign Out All Devices</a>
          </p>

          <p style="color:#9B8E7E;font-size:13px;">After signing out all devices, we recommend changing your password right away.</p>
        </div>
      `),
    })
    await logEmail({ recipientEmail: email, emailType: "signin_alert", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending sign-in alert email:", error)
    await logEmail({ recipientEmail: email, emailType: "signin_alert", subject: "New sign-in to your Tinerary account", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send account deletion warning email
 */
export async function sendAccountDeletionWarningEmail(params: {
  email: string
  name?: string
  username?: string
  deletionDate: string
  daysRemaining: number
}) {
  const { email, name, username, deletionDate, daysRemaining } = params
  try {
    const reactivateUrl = `${APP_URL}/settings?section=account`

    const subject = `Your Tinerary account will be deleted in ${daysRemaining} days`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead" style="background:#1A1A1A;">
          <div class="stamp">Important Notice</div>
          <h1>We'd hate to see you go</h1>
        </div>
        <div class="body-content">
          <p>Hi ${escapeHtml(name || username || "there")},</p>

          <div style="text-align:center;margin:24px 0;">
            <div style="display:inline-block;background:#FEF0EC;border:2px solid #D4792C;border-radius:8px;padding:20px 36px;">
              <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:42px;font-weight:700;color:#D4792C;line-height:1;">${daysRemaining} days</div>
              <div style="font-size:13px;color:#9B8E7E;margin-top:6px;">until permanent deletion</div>
            </div>
          </div>

          <p>Your account is scheduled for deletion on <strong>${new Date(deletionDate).toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</strong>.</p>

          <div class="info-card info-card-alert" style="border-radius:0 8px 8px 0;">
            <p style="margin:0 0 10px;"><strong>What will be removed:</strong></p>
            <ul style="margin:0;padding-left:20px;line-height:1.8;">
              <li>All trips and events</li>
              <li>Photos and media uploads</li>
              <li>Comments and interactions</li>
              <li>Follower connections</li>
              <li>All account data</li>
            </ul>
          </div>

          <p><strong>Changed your mind?</strong> Sign in and press "keep my account". Signing in alone won't stop it.</p>

          <hr class="divider">
          <p style="text-align:center;">
            <a href="${reactivateUrl}" class="cta-btn" style="background:#D4792C;">Keep My Account</a>
          </p>

          <p style="color:#9B8E7E;font-size:13px;margin-top:24px;">If you intended to delete your account, no action is needed. Your data will be permanently removed on the date above.</p>
        </div>
      `),
    })
    await logEmail({ recipientEmail: email, emailType: "account_deletion_warning", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending account deletion warning email:", error)
    await logEmail({ recipientEmail: email, emailType: "account_deletion_warning", subject: `Account deletion in ${daysRemaining} days`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Send plan change receipt email (upgrade or downgrade confirmation)
 */
export async function sendPlanChangeReceiptEmail(
  email: string,
  changeType: "upgrade" | "downgrade",
  fromTier: string,
  toTier: string,
  chargeAmount: number,
  periodEnd: string | null
) {
  const TIER_NAMES: Record<string, string> = { basic: "Basic", premium: "Premium", enterprise: "Enterprise" }
  const TIER_PRICES: Record<string, number> = { basic: 49, premium: 149, enterprise: 399 }

  const fromName = TIER_NAMES[fromTier] || fromTier
  const toName = TIER_NAMES[toTier] || toTier
  const newPrice = TIER_PRICES[toTier] || 0
  const isUpgrade = changeType === "upgrade"

  const subject = isUpgrade
    ? `Plan upgraded to ${toName} — receipt`
    : `Downgrade to ${toName} scheduled`

  const effectDate = periodEnd
    ? new Date(periodEnd).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
    : "the start of your next billing period"

  try {
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html: postcardEmail(`
        <div class="masthead">
          <div class="stamp">${isUpgrade ? "UPGRADE RECEIPT" : "PLAN CHANGE"}</div>
          <h1>${isUpgrade ? "You've been upgraded!" : "Downgrade scheduled"}</h1>
          <p class="subtitle">${isUpgrade ? `Welcome to the ${escapeHtml(toName)} plan` : `Switching from ${escapeHtml(fromName)} to ${escapeHtml(toName)}`}</p>
        </div>

        <div class="body-content">
          <h2>Plan Change Summary</h2>

          <div class="info-card">
            <div class="detail-row">
              <span class="detail-label">Previous plan:</span> ${escapeHtml(fromName)} ($${TIER_PRICES[fromTier] || 0}/mo)
            </div>
            <div class="detail-row">
              <span class="detail-label">New plan:</span> ${escapeHtml(toName)} ($${newPrice}/mo)
            </div>
            ${isUpgrade && chargeAmount > 0 ? `
              <hr class="divider" style="margin: 14px 0;">
              <div class="detail-row">
                <span class="detail-label">Prorated charge today:</span> $${chargeAmount.toFixed(2)}
              </div>
            ` : ""}
            <div class="detail-row">
              <span class="detail-label">${isUpgrade ? "Effective:" : "Takes effect:"}</span> ${isUpgrade ? "Immediately" : escapeHtml(effectDate)}
            </div>
            <div class="detail-row">
              <span class="detail-label">Next monthly bill:</span> $${newPrice.toFixed(2)}/mo
            </div>
          </div>

          ${!isUpgrade ? `
            <p style="font-size: 14px; color: #6B6B6B;">
              You'll continue to enjoy all ${escapeHtml(fromName)} features until <strong>${escapeHtml(effectDate)}</strong>.
              After that, your plan will switch to ${escapeHtml(toName)} and your next bill will be $${newPrice}/mo.
            </p>
            <p style="font-size: 14px; color: #6B6B6B;">
              Changed your mind? You can cancel the downgrade anytime from your
              <a href="${APP_URL}/settings?section=business">account settings</a>.
            </p>
          ` : `
            <p style="font-size: 14px; color: #6B6B6B;">
              Your ${escapeHtml(toName)} features are now active. Explore your new capabilities from your
              <a href="${APP_URL}/business-profile">business dashboard</a>.
            </p>
          `}
        </div>
      `, "This is a confirmation of your plan change. If you did not make this change, please contact support."),
    })

    await logEmail({
      recipientEmail: email,
      emailType: "plan_change_receipt",
      subject,
      status: "sent",
      resendId: resendData?.id,
      metadata: { changeType, fromTier, toTier, chargeAmount },
    })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending plan change receipt email:", error)
    await logEmail({
      recipientEmail: email,
      emailType: "plan_change_receipt",
      subject,
      status: "failed",
      errorMessage: error.message,
    })
    return { success: false, error: error.message }
  }
}

/**
 * Send RSVP notification email to the event host when an invitee responds
 */
export async function sendRsvpNotificationEmail(
  hostEmail: string,
  hostName: string,
  inviteeName: string,
  rsvpStatus: string,
  eventTitle: string,
  eventId: string,
) {
  try {
    const eventUrl = `${APP_URL}/event/${eventId}`
    const safeHostName = escapeHtml(hostName)
    const safeInviteeName = escapeHtml(inviteeName)
    const safeEventTitle = escapeHtml(eventTitle)

    const statusEmoji: Record<string, string> = {
      accepted: "🎉",
      declined: "😔",
      tentative: "🤔",
    }
    const statusLabel: Record<string, string> = {
      accepted: "is going",
      declined: "can't make it",
      tentative: "might be going",
    }
    const statusColor: Record<string, string> = {
      accepted: "#16a34a",
      declined: "#dc2626",
      tentative: "#d97706",
    }

    const emoji = statusEmoji[rsvpStatus] || ""
    const label = statusLabel[rsvpStatus] || rsvpStatus
    const color = statusColor[rsvpStatus] || "#D4792C"

    const subject = `${emoji} ${inviteeName} ${label} to "${eventTitle}"`
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: hostEmail,
      subject,
      html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Hero block -->
        <div style="background:#2c2420;padding:40px 36px;text-align:center;">
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;text-transform:uppercase;letter-spacing:3px;color:#D4792C;margin-bottom:16px;">RSVP Update</div>
          <h1 style="margin:0;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#FCFAF8;line-height:1.1;">${safeEventTitle}</h1>
        </div>

        <!-- Status block -->
        <div style="background:${color};padding:32px 36px;text-align:center;">
          <div style="font-size:48px;margin-bottom:12px;">${emoji}</div>
          <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:24px;color:#FCFAF8;margin-bottom:8px;">${safeInviteeName}</div>
          <div style="font-family:'Nunito Sans',sans-serif;font-size:16px;color:rgba(252,250,248,0.9);text-transform:uppercase;letter-spacing:2px;">${label}</div>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- CTA block -->
        <div style="background:#F8F3EF;padding:32px 36px;text-align:center;">
          <p style="margin:0 0 20px;font-family:'Nunito Sans',sans-serif;font-size:15px;color:#5C4F42;">View your event to see the full guest list.</p>
          <a href="${eventUrl}" style="display:inline-block;background:#D4792C;color:#FCFAF8;padding:14px 40px;text-decoration:none;border-radius:28px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:15px;letter-spacing:0.5px;">View Event</a>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>
      `),
    })
    await logEmail({ recipientEmail: hostEmail, emailType: "rsvp_notification", subject, status: "sent", resendId: resendData?.id, metadata: { eventId, rsvpStatus } })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending RSVP notification email:", error)
    await logEmail({ recipientEmail: hostEmail, emailType: "rsvp_notification", subject: `RSVP update for "${eventTitle}"`, status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Build the subject and HTML for SummerPlanning. The send function and the
 * admin preview both use this, so the preview is exactly what recipients get.
 */
export function renderSummerPlanningEmail(name?: string): { subject: string; html: string } {
  const safeName = escapeHtml(name || "traveler")

  const subject = "What will your summer 2026 look like?"
  return {
    subject,
    html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Hero image section -->
        <div style="position:relative;background:#2c2420;">
          <img src="${APP_URL}/email/summer-planning-hero.jpg" alt="Experience your best travel moments" style="width:100%;height:auto;display:block;" width="600">
          <div style="background:#2c2420;padding:0;">
            <div style="border-top:3px solid #D4792C;margin:0;"></div>
          </div>
        </div>

        <!-- Main heading block -->
        <div style="background:#1A1A1A;padding:40px 36px 32px;text-align:center;">
          <div style="display:inline-block;background:rgba(212,121,44,0.15);border-radius:20px;padding:5px 18px;margin-bottom:16px;">
            <span style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#D4792C;">Summer 2026</span>
          </div>
          <h1 style="margin:0 0 12px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:32px;color:#FCFAF8;line-height:1.15;">Planning your trips has<br>never been easier</h1>
          <p style="margin:0;font-size:16px;color:rgba(252,250,248,0.7);line-height:1.6;">What will your summer 2026 look like?</p>
        </div>

        <!-- Body content -->
        <div class="body-content">
          <p>Hi ${safeName},</p>
          <p>Summer is just around the corner, and the best trips start with a plan. Whether you're dreaming of sandy beaches, mountain getaways, or city adventures &mdash; Tinerary makes it effortless to bring your travel ideas to life.</p>

          <!-- Three feature cards -->
          <table width="100%" cellpadding="0" cellspacing="0" style="margin:28px 0;">
            <tr>
              <td style="padding-right:6px;vertical-align:top;width:33%;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;height:100%;">
                  <div style="font-size:28px;margin-bottom:8px;">&#9992;&#65039;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;margin-bottom:4px;">Plan</div>
                  <div style="font-size:13px;color:#5C4F42;line-height:1.4;">Plan trips day by day</div>
                </div>
              </td>
              <td style="padding:0 3px;vertical-align:top;width:33%;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;height:100%;">
                  <div style="font-size:28px;margin-bottom:8px;">&#128101;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;margin-bottom:4px;">Invite</div>
                  <div style="font-size:13px;color:#5C4F42;line-height:1.4;">Bring friends and family along for the ride</div>
                </div>
              </td>
              <td style="padding-left:6px;vertical-align:top;width:33%;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;height:100%;">
                  <div style="font-size:28px;margin-bottom:8px;">&#127758;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;margin-bottom:4px;">Experience</div>
                  <div style="font-size:13px;color:#5C4F42;line-height:1.4;">Your best travel moments, organised</div>
                </div>
              </td>
            </tr>
          </table>

          <hr class="divider">

          <!-- Inspiration prompts -->
          <h2 style="text-align:center;">Need some inspiration?</h2>

          <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:14px;">
            <div style="background:#D4792C;padding:12px 20px;">
              <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Beach Getaway</span>
            </div>
            <div style="padding:14px 20px;">
              <p style="margin:0;font-size:14px;color:#1A1A1A;line-height:1.6;">Sun, sand, and zero stress. Plan your coastal escape and invite your crew to join.</p>
            </div>
          </div>

          <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:14px;">
            <div style="background:#D4792C;padding:12px 20px;">
              <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Festival Season</span>
            </div>
            <div style="padding:14px 20px;">
              <p style="margin:0;font-size:14px;color:#1A1A1A;line-height:1.6;">Music, food, culture &mdash; create a shared trip so everyone knows where to be and when.</p>
            </div>
          </div>

          <div style="border:2px solid #1A1A1A;border-radius:16px;overflow:hidden;margin-bottom:14px;">
            <div style="background:#D4792C;padding:12px 20px;">
              <span style="color:#FCFAF8;font-weight:700;font-size:14px;letter-spacing:0.5px;">Road Trip</span>
            </div>
            <div style="padding:14px 20px;">
              <p style="margin:0;font-size:14px;color:#1A1A1A;line-height:1.6;">Map out your stops, share the route with friends, and keep everyone in the loop as you go.</p>
            </div>
          </div>

          <hr class="divider">

          <!-- CTA block -->
          <div style="background:#F8F3EF;border:2px solid #1A1A1A;border-radius:16px;padding:28px;text-align:center;margin:28px 0;">
            <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:22px;font-weight:700;color:#1A1A1A;margin-bottom:8px;">Start planning your summer</div>
            <p style="margin:0 0 20px;font-size:15px;color:#5C4F42;">Create your first summer trip in minutes. It's free.</p>
            <a href="${APP_URL}/create" class="cta-btn">Plan Your Trip</a>
          </div>
        </div>
      `, 'You received this because you signed up for Tinerary. Ready to see the world.'),
  }
}

/**
 * Send summer trip planning email encouraging users to plan their next adventures
 */
export async function sendSummerPlanningEmail(params: {
  email: string
  name?: string
}) {
  const { email, name } = params
  try {
    const { subject, html } = renderSummerPlanningEmail(name)
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html,
    })
    await logEmail({ recipientEmail: email, emailType: "summer_planning", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending summer planning email:", error)
    await logEmail({ recipientEmail: email, emailType: "summer_planning", subject: "What will your summer 2026 look like?", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}

/**
 * Build the subject and HTML for EventPlanning. The send function and the
 * admin preview both use this, so the preview is exactly what recipients get.
 */
export function renderEventPlanningEmail(name?: string): { subject: string; html: string } {
  const safeName = escapeHtml(name || "traveler")

  const subject = "Do you have a new event coming up?"
  return {
    subject,
    html: postcardEmail(`
        <!-- Logo banner -->
        <div style="background:#F8F3EF;padding:28px 36px;text-align:center;">
          <img src="${APP_URL}/email/tinerary-logo.png" alt="Tinerary" style="width:180px;height:auto;" width="180">
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #2c2420;margin:0;"></div>

        <!-- Santorini hero image -->
        <div style="background:#2c2420;position:relative;">
          <img src="${APP_URL}/email/welcome-hero.jpg" alt="Santorini, Greece" style="width:100%;height:auto;display:block;max-height:320px;object-fit:cover;" width="600">
        </div>

        <!-- Heading block with orange top accent -->
        <div style="background:#D4792C;height:4px;"></div>
        <div style="background:#2c2420;padding:40px 36px 36px;text-align:center;">
          <div style="display:inline-block;background:rgba(212,121,44,0.2);border-radius:20px;padding:5px 18px;margin-bottom:20px;">
            <span style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:2px;color:#D4792C;">Got Plans?</span>
          </div>
          <h1 style="margin:0 0 12px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:36px;color:#FCFAF8;line-height:1.15;">Do you have a new<br>event coming up?</h1>
          <p style="margin:0;font-size:16px;color:rgba(252,250,248,0.65);line-height:1.6;">Plan it in Tinerary and share with your friends</p>
        </div>

        <!-- Divider -->
        <div style="border-top:3px solid #D4792C;margin:0;"></div>

        <!-- Body content -->
        <div class="body-content">
          <p>Hi ${safeName},</p>
          <p>Whether it's a birthday party, a weekend getaway, a concert, or a group holiday &mdash; Tinerary is the easiest way to plan it, organise it, and share it with everyone who matters.</p>

          <!-- How it works steps -->
          <h2 style="text-align:center;margin-top:28px;">Here's how it works</h2>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin:24px 0;">
            <tr>
              <td style="padding:16px 0;vertical-align:top;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:48px;vertical-align:top;">
                      <div style="width:40px;height:40px;border-radius:50%;background:#D4792C;text-align:center;line-height:40px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:18px;color:#FCFAF8;">1</div>
                    </td>
                    <td style="vertical-align:top;padding-left:12px;">
                      <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#1A1A1A;margin-bottom:4px;">Create your event</div>
                      <div style="font-size:14px;color:#5C4F42;line-height:1.6;">Add a title, date, location, and all the details your guests need to know.</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 0;border-top:1px solid #E8DDD4;vertical-align:top;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:48px;vertical-align:top;">
                      <div style="width:40px;height:40px;border-radius:50%;background:#D4792C;text-align:center;line-height:40px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:18px;color:#FCFAF8;">2</div>
                    </td>
                    <td style="vertical-align:top;padding-left:12px;">
                      <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#1A1A1A;margin-bottom:4px;">Invite your crew</div>
                      <div style="font-size:14px;color:#5C4F42;line-height:1.6;">Share a link or send invites directly. Friends can RSVP with a single tap.</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 0;border-top:1px solid #E8DDD4;vertical-align:top;">
                <table width="100%" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="width:48px;vertical-align:top;">
                      <div style="width:40px;height:40px;border-radius:50%;background:#D4792C;text-align:center;line-height:40px;font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:18px;color:#FCFAF8;">3</div>
                    </td>
                    <td style="vertical-align:top;padding-left:12px;">
                      <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-weight:700;font-size:16px;color:#1A1A1A;margin-bottom:4px;">Everyone stays in the loop</div>
                      <div style="font-size:14px;color:#5C4F42;line-height:1.6;">Automatic reminders, real-time updates, and all the info in one place.</div>
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>

          <hr class="divider">

          <!-- Event ideas -->
          <h2 style="text-align:center;">What are you planning?</h2>

          <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;">
            <tr>
              <td style="width:50%;padding-right:6px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;margin-bottom:12px;">
                  <div style="font-size:32px;margin-bottom:8px;">&#127881;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;">Birthday Party</div>
                </div>
              </td>
              <td style="width:50%;padding-left:6px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;margin-bottom:12px;">
                  <div style="font-size:32px;margin-bottom:8px;">&#127926;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;">Concert / Festival</div>
                </div>
              </td>
            </tr>
            <tr>
              <td style="width:50%;padding-right:6px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;margin-bottom:12px;">
                  <div style="font-size:32px;margin-bottom:8px;">&#9992;&#65039;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;">Group Trip</div>
                </div>
              </td>
              <td style="width:50%;padding-left:6px;vertical-align:top;">
                <div style="border:2px solid #1A1A1A;border-radius:16px;padding:20px 16px;text-align:center;margin-bottom:12px;">
                  <div style="font-size:32px;margin-bottom:8px;">&#127860;</div>
                  <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:14px;font-weight:700;color:#1A1A1A;">Dinner / Brunch</div>
                </div>
              </td>
            </tr>
          </table>

          <hr class="divider">

          <!-- CTA block -->
          <div style="background:#F8F3EF;border:2px solid #1A1A1A;border-radius:16px;padding:28px;text-align:center;margin:28px 0;">
            <div style="font-family:'Nohemi','Nunito Sans',sans-serif;font-size:22px;font-weight:700;color:#1A1A1A;margin-bottom:8px;">Ready to get started?</div>
            <p style="margin:0 0 20px;font-size:15px;color:#5C4F42;">Create your event in under a minute. Your friends will thank you.</p>
            <a href="${APP_URL}/create" class="cta-btn">Create an Event</a>
          </div>
        </div>
      `, 'You received this because you signed up for Tinerary.'),
  }
}

/**
 * Send event planning email encouraging users to create and share events
 */
export async function sendEventPlanningEmail(params: {
  email: string
  name?: string
}) {
  const { email, name } = params
  try {
    const { subject, html } = renderEventPlanningEmail(name)
    const resend = getResendClient()
    const { data: resendData } = await resend.emails.send({
      from: FROM_EMAIL,
      to: email,
      subject,
      html,
    })
    await logEmail({ recipientEmail: email, emailType: "event_planning", subject, status: "sent", resendId: resendData?.id })
    return { success: true }
  } catch (error: any) {
    console.error("Error sending event planning email:", error)
    await logEmail({ recipientEmail: email, emailType: "event_planning", subject: "Do you have a new event coming up?", status: "failed", errorMessage: error.message })
    return { success: false, error: error.message }
  }
}
