"use client";

import { useCallback } from "react";

import { useDelight } from "@/context/DelightContext";
import { fetchBookingsForCustomer } from "@/lib/bookings";
import { isFirstBooking } from "@/lib/delight";

/**
 * The moment shown when a customer's booking is confirmed: the big
 * "first booking" celebration once ever, and the small pill every time after.
 *
 * "First" is decided from the SERVER's list of her bookings (so it is the same
 * on every device), and remembered locally the moment it has been celebrated
 * (so it cannot repeat). If the list cannot be loaded she gets the small pill:
 * telling a regular it is her first booking would be worse than under-playing
 * a real first.
 *
 * Call it only after the server has confirmed the booking.
 */
export function useBookingDelight(): (customerId: string | null | undefined, bookingId?: string | null) => Promise<void> {
  const { celebrate, hasCelebratedOnce, markCelebratedOnce } = useDelight();

  return useCallback(
    async (customerId, bookingId) => {
      if (!customerId) {
        celebrate("booking_confirmed");
        return;
      }
      const onceId = `first_booking:${customerId}`;
      if (hasCelebratedOnce(onceId)) {
        celebrate("booking_confirmed");
        return;
      }
      let total: number | null = null;
      let includesNew = false;
      try {
        const list = await fetchBookingsForCustomer(customerId);
        total = list.length;
        includesNew = !bookingId || list.some((booking) => booking.id === bookingId);
      } catch {
        total = null;
      }
      if (isFirstBooking(total, false, includesNew)) {
        celebrate("first_booking", { once: onceId });
        return;
      }
      // Not her first (or unknown). When we KNOW she has booked before, record
      // it so the next booking skips the lookup.
      if (total !== null && total > 1) markCelebratedOnce(onceId);
      celebrate("booking_confirmed");
    },
    [celebrate, hasCelebratedOnce, markCelebratedOnce]
  );
}
