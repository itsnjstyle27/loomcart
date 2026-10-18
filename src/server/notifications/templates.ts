import { formatMoney } from "@/shared/money";

/**
 * Transactional email templates. Every interpolated value passes through `escapeHtml`, so a
 * customer name like `<img onerror=…>` renders as text in the inbox.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

type Rendered = { subject: string; html: string; text: string };

function layout(title: string, body: string, cta?: { label: string; url: string }): string {
  return `<!doctype html><html><body style="margin:0;background:#f5f2ec;font-family:Helvetica,Arial,sans-serif;color:#161412">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff">
<tr><td style="padding:28px 36px;border-bottom:1px solid #e7e1d8;font-family:Georgia,serif;font-size:22px;letter-spacing:.02em">LoomCart</td></tr>
<tr><td style="padding:36px">
<h1 style="margin:0 0 16px;font-family:Georgia,serif;font-weight:400;font-size:26px">${escapeHtml(title)}</h1>
${body}
${cta ? `<p style="margin:28px 0 0"><a href="${escapeHtml(cta.url)}" style="display:inline-block;background:#161412;color:#ffffff;text-decoration:none;padding:14px 28px;font-size:13px;letter-spacing:.12em;text-transform:uppercase">${escapeHtml(cta.label)}</a></p>` : ""}
</td></tr>
<tr><td style="padding:24px 36px;border-top:1px solid #e7e1d8;font-size:12px;color:#8a847c">You are receiving this because of activity on your LoomCart account.</td></tr>
</table></td></tr></table></body></html>`;
}

const p = (text: string) => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6">${text}</p>`;

export type OrderEmailData = {
  customerName: string;
  orderNumber: string;
  totalMinor: number;
  items: { name: string; variant: string; quantity: number; lineTotalMinor: number }[];
  orderUrl: string;
};

export const templates = {
  "verify-email": (data: { name: string; url: string }): Rendered => ({
    subject: "Confirm your email address",
    html: layout("Confirm your email", p(`Hi ${escapeHtml(data.name)}, confirm this address to finish setting up your account. The link expires in 24 hours.`), {
      label: "Confirm email",
      url: data.url,
    }),
    text: `Hi ${data.name}, confirm your email: ${data.url} (expires in 24 hours)`,
  }),

  "password-reset": (data: { name: string; url: string }): Rendered => ({
    subject: "Reset your password",
    html: layout(
      "Reset your password",
      p(`Hi ${escapeHtml(data.name)}, use the button below to choose a new password. The link expires in 30 minutes and can be used once.`) +
        p("If you did not ask for this, you can ignore this email; your password is unchanged."),
      { label: "Choose a new password", url: data.url },
    ),
    text: `Reset your password: ${data.url} (expires in 30 minutes). If you did not request this, ignore this email.`,
  }),

  "order-confirmation": (data: OrderEmailData): Rendered => {
    const rows = data.items
      .map(
        (item) =>
          `<tr><td style="padding:8px 0;font-size:14px">${escapeHtml(item.name)}<br><span style="color:#8a847c">${escapeHtml(item.variant)} · Qty ${item.quantity}</span></td><td align="right" style="font-size:14px">${escapeHtml(formatMoney(item.lineTotalMinor))}</td></tr>`,
      )
      .join("");
    return {
      subject: `Order ${data.orderNumber} confirmed`,
      html: layout(
        "Thank you for your order",
        p(`Hi ${escapeHtml(data.customerName)}, your payment was received and order <strong>${escapeHtml(data.orderNumber)}</strong> is confirmed.`) +
          `<table width="100%" style="border-top:1px solid #e7e1d8;margin-top:12px">${rows}<tr><td style="padding-top:12px;border-top:1px solid #e7e1d8;font-size:14px"><strong>Total paid</strong></td><td align="right" style="padding-top:12px;border-top:1px solid #e7e1d8"><strong>${escapeHtml(formatMoney(data.totalMinor))}</strong></td></tr></table>`,
        { label: "View your order", url: data.orderUrl },
      ),
      text: `Order ${data.orderNumber} confirmed. Total paid ${formatMoney(data.totalMinor)}. ${data.orderUrl}`,
    };
  },

  "order-shipped": (data: { customerName: string; orderNumber: string; carrier: string; trackingNumber: string; orderUrl: string }): Rendered => ({
    subject: `Order ${data.orderNumber} has shipped`,
    html: layout(
      "Your order is on its way",
      p(`Hi ${escapeHtml(data.customerName)}, order <strong>${escapeHtml(data.orderNumber)}</strong> has shipped with ${escapeHtml(data.carrier)}.`) +
        p(`Tracking number: <strong>${escapeHtml(data.trackingNumber)}</strong>`),
      { label: "Track order", url: data.orderUrl },
    ),
    text: `Order ${data.orderNumber} shipped via ${data.carrier}, tracking ${data.trackingNumber}. ${data.orderUrl}`,
  }),

  "order-cancelled": (data: { customerName: string; orderNumber: string; refundMinor: number; orderUrl: string }): Rendered => ({
    subject: `Order ${data.orderNumber} cancelled`,
    html: layout(
      "Your order was cancelled",
      p(`Hi ${escapeHtml(data.customerName)}, order <strong>${escapeHtml(data.orderNumber)}</strong> has been cancelled.`) +
        (data.refundMinor > 0 ? p(`A refund of <strong>${escapeHtml(formatMoney(data.refundMinor))}</strong> has been initiated to your original payment method.`) : ""),
      { label: "View order", url: data.orderUrl },
    ),
    text: `Order ${data.orderNumber} cancelled.${data.refundMinor > 0 ? ` Refund of ${formatMoney(data.refundMinor)} initiated.` : ""} ${data.orderUrl}`,
  }),
} as const;

export type TemplateName = keyof typeof templates;
export type TemplateData<T extends TemplateName> = Parameters<(typeof templates)[T]>[0];
