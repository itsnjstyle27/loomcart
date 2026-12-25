"use client";

/**
 * Razorpay Standard Checkout loader. The script is fetched only when the shopper actually
 * pays (no third-party JS on every page). The publishable key arrives from our API; the
 * secret never leaves the server.
 */
type RazorpaySuccess = { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string };
type RazorpayFailure = { error: { code: string; description: string; reason?: string } };
type RazorpayInstance = { open: () => void; on: (event: "payment.failed", handler: (response: RazorpayFailure) => void) => void };
type RazorpayConstructor = new (options: Record<string, unknown>) => RazorpayInstance;

declare global {
  interface Window {
    Razorpay?: RazorpayConstructor;
  }
}

let loading: Promise<RazorpayConstructor> | undefined;

function loadScript(): Promise<RazorpayConstructor> {
  if (window.Razorpay) return Promise.resolve(window.Razorpay);
  loading ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => (window.Razorpay ? resolve(window.Razorpay) : reject(new Error("Razorpay failed to load")));
    script.onerror = () => reject(new Error("Could not reach the payment provider."));
    document.body.appendChild(script);
  }).catch((error: unknown) => {
    loading = undefined; // the next attempt loads the script again
    throw error;
  }) as Promise<RazorpayConstructor>;
  return loading;
}

export async function openRazorpayCheckout(session: {
  keyId: string;
  providerOrderId: string;
  amountMinor: number;
  currency: string;
  orderNumber: string;
  customer: { name: string; email: string };
}): Promise<{ status: "success"; response: RazorpaySuccess } | { status: "failed"; message: string } | { status: "dismissed" }> {
  const Razorpay = await loadScript();
  return new Promise((resolve) => {
    // After a decline the shopper can try again in the same window, so only closing it ends the attempt.
    let declined: string | null = null;
    const instance = new Razorpay({
      key: session.keyId,
      amount: session.amountMinor,
      currency: session.currency,
      order_id: session.providerOrderId,
      name: "LoomCart",
      description: `Order ${session.orderNumber}`,
      prefill: { name: session.customer.name, email: session.customer.email },
      theme: { color: "#151413" },
      handler: (response: RazorpaySuccess) => resolve({ status: "success", response }),
      modal: { ondismiss: () => resolve(declined === null ? { status: "dismissed" } : { status: "failed", message: declined }), confirm_close: true },
    });
    instance.on("payment.failed", (response) => {
      declined = response.error.description;
    });
    instance.open();
  });
}
