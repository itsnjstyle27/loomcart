import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openRazorpayCheckout } from "@/lib/razorpay-checkout";
import { RazorpayGateway } from "@/server/payments/razorpay.gateway";

const payments = vi.hoisted(() => ({ capture: vi.fn(), fetch: vi.fn(), refund: vi.fn(), fetchMultipleRefund: vi.fn() }));
vi.mock("razorpay", () => ({
  default: class {
    payments = payments;
  },
}));

describe("RazorpayGateway", () => {
  const gateway = new RazorpayGateway("rzp_test_key", "secret", "webhook-secret");
  const entity = { id: "pay_1", order_id: "order_1", amount: 1_000, currency: "INR", method: "upi" };

  beforeEach(() => Object.values(payments).forEach((mock) => mock.mockReset()));

  it("accepts a payment that another request captured first", async () => {
    payments.capture.mockRejectedValue({ statusCode: 400, error: { description: "This payment has already been captured" } });
    payments.fetch.mockResolvedValue({ ...entity, status: "captured" });
    await expect(gateway.capturePayment("pay_1", 1_000, "INR")).resolves.toMatchObject({ id: "pay_1", status: "captured" });
  });

  it("still fails when the payment is not captured", async () => {
    payments.capture.mockRejectedValue({ statusCode: 400, error: { description: "Capture amount mismatch" } });
    payments.fetch.mockResolvedValue({ ...entity, status: "authorized" });
    await expect(gateway.capturePayment("pay_1", 1_000, "INR")).rejects.toThrow();
  });

  it("reuses a refund that an earlier, interrupted call already created", async () => {
    payments.fetchMultipleRefund.mockResolvedValue({ items: [{ id: "rfnd_other", status: "processed", notes: [] }, { id: "rfnd_ours", status: "pending", notes: { refundId: "r1" } }] });
    await expect(gateway.refund("pay_1", 1_000, { orderId: "o1", refundId: "r1" })).resolves.toEqual({ providerRefundId: "rfnd_ours", status: "pending" });
    expect(payments.refund).not.toHaveBeenCalled();
  });

  it("creates the refund when there is none for this id", async () => {
    payments.fetchMultipleRefund.mockResolvedValue({ items: [{ id: "rfnd_other", status: "processed", notes: { refundId: "r0" } }] });
    payments.refund.mockResolvedValue({ id: "rfnd_new", status: "processed" });
    await expect(gateway.refund("pay_1", 1_000, { orderId: "o1", refundId: "r1" })).resolves.toEqual({ providerRefundId: "rfnd_new", status: "processed" });
  });
});

describe("openRazorpayCheckout", () => {
  type Options = { handler: (response: unknown) => void; modal: { ondismiss: () => void } };
  let options: Options;
  let decline: (response: { error: { description: string } }) => void;

  beforeEach(() => {
    vi.stubGlobal("window", {
      Razorpay: class {
        constructor(given: Options) {
          options = given;
        }
        on(_event: string, handler: typeof decline) {
          decline = handler;
        }
        open() {}
      },
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  const open = async () => {
    const result = openRazorpayCheckout({ keyId: "k", providerOrderId: "order_1", amountMinor: 100, currency: "INR", orderNumber: "LC-1", customer: { name: "A", email: "a@example.com" } });
    await Promise.resolve(); // the script promise settles before the window opens
    await Promise.resolve();
    return { result };
  };

  it("reports a success that follows a decline in the same window", async () => {
    const { result } = await open();
    decline({ error: { description: "Card declined" } });
    options.handler({ razorpay_payment_id: "pay_2" });
    await expect(result).resolves.toEqual({ status: "success", response: { razorpay_payment_id: "pay_2" } });
  });

  it("reports the decline when the shopper closes the window", async () => {
    const { result } = await open();
    decline({ error: { description: "Card declined" } });
    options.modal.ondismiss();
    await expect(result).resolves.toEqual({ status: "failed", message: "Card declined" });
  });

  it("reports a plain close as dismissed", async () => {
    const { result } = await open();
    options.modal.ondismiss();
    await expect(result).resolves.toEqual({ status: "dismissed" });
  });
});
