import { formatMoney } from "@/shared/money";
import { siteConfig } from "@/shared/site";

const messages = [
  `Complimentary delivery on orders over ${formatMoney(siteConfig.freeShippingThreshold)}`,
  `${siteConfig.returnsDays}-day returns, no questions asked`,
  "New here? WELCOME10 takes 10% off your first order",
];

/** Static marquee-free announcement strip: messages cross-fade with CSS only (no JS). */
export function AnnouncementBar() {
  return (
    <div className="relative h-9 overflow-hidden bg-ink text-paper" role="region" aria-label="Store announcements">
      <ul className="container-page relative h-full">
        {messages.map((message, index) => (
          <li
            key={message}
            className="absolute inset-0 flex items-center justify-center text-[0.6875rem] tracking-[0.14em] uppercase opacity-0 motion-safe:animate-[announce_12s_linear_infinite] motion-reduce:first:opacity-100"
            style={{ animationDelay: `${index * 4}s` }}
          >
            {message}
          </li>
        ))}
      </ul>
      <style>{`@keyframes announce { 0% { opacity: 0; transform: translateY(6px) } 4% { opacity: 1; transform: none } 30% { opacity: 1; transform: none } 34% { opacity: 0; transform: translateY(-6px) } 100% { opacity: 0 } }`}</style>
    </div>
  );
}
