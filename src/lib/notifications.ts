/**
 * Notification helpers for sharing claim links via email, Telegram, and Discord.
 *
 * For production email delivery, wire up a transactional email service:
 *
 *   SendGrid:
 *     import sgMail from "@sendgrid/mail"
 *     sgMail.setApiKey(process.env.SENDGRID_API_KEY!)
 *     await sgMail.send({ to, from, subject, text })
 *
 *   Resend:
 *     import { Resend } from "resend"
 *     const resend = new Resend(process.env.RESEND_API_KEY)
 *     await resend.emails.send({ to, from, subject, text })
 */

export async function sendEmailClaimLink(
  to: string,
  claimUrl: string,
  campaignName: string,
): Promise<{ ok: boolean; error?: string }> {
  // ── Mock implementation for hackathon ──
  // Replace the body below with a real SendGrid / Resend call in production.
  console.log(
    `[notifications] MOCK EMAIL to ${to} | campaign="${campaignName}" | url="${claimUrl}"`,
  )

  // Simulate an async delivery
  await new Promise((r) => setTimeout(r, 300))

  // In production, uncomment and use one of:
  //
  // --- SendGrid ---
  // const msg = {
  //   to,
  //   from: "noreply@drovis.io",
  //   subject: `Your claim link for ${campaignName}`,
  //   text: `Hello,\n\nYou have been allocated tokens in the "${campaignName}" campaign.\n\nClaim your tokens here:\n${claimUrl}\n\n-- Drovis`,
  // }
  // await sgMail.send(msg)
  //
  // --- Resend ---
  // const { error } = await resend.emails.send({
  //   from: "Drovis <noreply@drovis.io>",
  //   to,
  //   subject: `Your claim link for ${campaignName}`,
  //   text: `Hello,\n\nYou have been allocated tokens in the "${campaignName}" campaign.\n\nClaim your tokens here:\n${claimUrl}\n\n-- Drovis`,
  // })
  // if (error) return { ok: false, error: error.message }

  return { ok: true }
}

/**
 * Generate a Telegram deep link with a pre-filled message containing the claim URL.
 * Opens the Telegram app (or web) with a share intent.
 */
export function generateTelegramDeepLink(
  claimUrl: string,
  campaignName: string,
): string {
  const text = encodeURIComponent(
    `You've received tokens in the "${campaignName}" campaign!\n\nClaim here: ${claimUrl}`,
  )
  return `https://t.me/share/url?url=${encodeURIComponent(claimUrl)}&text=${text}`
}

/**
 * POST a claim link to a Discord webhook.
 * Set DISCORD_WEBHOOK_URL in your environment to use this in production.
 */
export async function sendDiscordWebhook(
  claimUrl: string,
  campaignName: string,
): Promise<{ ok: boolean; error?: string }> {
  const webhookUrl = process.env.NEXT_PUBLIC_DISCORD_WEBHOOK_URL
  if (!webhookUrl) {
    console.warn("[notifications] DISCORD_WEBHOOK_URL not set -- skipping")
    return { ok: false, error: "Webhook URL not configured" }
  }

  const body = JSON.stringify({
    content: `**${campaignName}** - New claim link ready:\n${claimUrl}`,
  })

  try {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    })
    if (!res.ok) {
      return { ok: false, error: `Discord webhook returned ${res.status}` }
    }
    return { ok: true }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unknown error" }
  }
}

/**
 * Copy all claim URLs to the clipboard, one per line.
 */
export async function copyAllClaimUrls(urls: string[]): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(urls.join("\n"))
    return true
  } catch {
    return false
  }
}
