// Server-only Stripe SDK singleton. Never import this from a client component.
import Stripe from "stripe";

let cachedStripe: Stripe | null = null;

export function getStripe(): Stripe {
  if (cachedStripe) return cachedStripe;

  const key = process.env.STRIPE_SECRET_KEY;
  if (!key || key.includes("REPLACE_WITH")) {
    throw new Error(
      "Stripe is not configured. Set STRIPE_SECRET_KEY in .env.local (see the placeholder left there)."
    );
  }

  cachedStripe = new Stripe(key);
  return cachedStripe;
}
