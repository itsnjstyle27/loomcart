import { formatMoney } from "@/shared/money";

export function FreeShippingMeter({ remainingMinor, thresholdMinor }: { remainingMinor: number | null; thresholdMinor: number | null }) {
  if (remainingMinor === null || thresholdMinor === null) return null;
  const progress = Math.min(100, Math.round(((thresholdMinor - remainingMinor) / thresholdMinor) * 100));
  return (
    <div>
      <p className="text-xs">
        {remainingMinor > 0 ? (
          <>
            You are <span className="font-medium">{formatMoney(remainingMinor)}</span> away from complimentary delivery
          </>
        ) : (
          <span className="font-medium">Your order ships free</span>
        )}
      </p>
      <div className="mt-2 h-0.5 w-full bg-line" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-label="Progress to free delivery">
        <div className="h-full bg-ink transition-[width] duration-700 ease-out" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}
