"use client";

import { useState } from "react";
import { allowedCountryCodes } from "@/lib/constants";

/**
 * Shared phone-number field state: country-code selection and E.164
 * formatting. Phone numbers are plain OPTIONAL contact info (for booking
 * confirmations and reminders) - they are never verified and play no part in
 * authentication, which is email-code only.
 */
export function usePhoneVerification() {
  const [countryCode, setCountryCode] = useState(allowedCountryCodes[0].code);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [error, setError] = useState<string | null>("");

  const formattedPhone = () => `${countryCode}${phoneNumber.replace(/^0/, "").replace(/\s/g, "")}`;

  const reset = () => {
    setError("");
  };

  return {
    countryCode,
    setCountryCode,
    phoneNumber,
    setPhoneNumber,
    error,
    setError,
    formattedPhone,
    reset,
  };
}
