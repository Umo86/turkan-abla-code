"use client";

import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { useEmailCodeLogin } from "@/hooks/useEmailCodeLogin";
import { createClient } from "@/utils/supabase/client";
import { signOutWithSupabase } from "@/lib/supabaseAuth";
import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { businessAuthMessages } from "@/lib/i18n/messages/businessAuth";

const messages = mergeMessages(commonMessages, businessAuthMessages);

export default function StaffLogin() {
  const router = useRouter();
  const t = useT(messages);

  const login = useEmailCodeLogin(async (user) => {
    // Verify user role before letting them through.
    const supabase = createClient();
    const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (!profile || profile.role !== "staff") {
      await signOutWithSupabase();
      throw new Error("access_denied");
    }
    router.push("/staff/dashboard");
  });

  const errorText = !login.error
    ? ""
    : login.error === "login_failed" || login.error === "no_session" ? t("state.error")
    : login.error === "no_account" || login.error === "access_denied"
      ? t("staff.error.accessDenied")
      : login.error === "invalid_code"
        ? t("login.code.wrongOrExpired")
        : t("login.code.sendFailed");

  return (
    <div className="min-h-screen bg-[#0a0a0a] text-white flex">
      {/* Left side - Login Form */}
      <div className="w-full lg:w-1/2 flex flex-col justify-center px-8 sm:px-16 lg:px-24 xl:px-32 relative z-10">
        <div className="absolute top-8 left-8 sm:left-16 lg:left-24 xl:left-32">
          <Link href="/" className="inline-flex min-h-[44px] items-center gap-2.5 text-2xl font-bold font-playfair tracking-wider">
            <BrandMark />
            Turkan Abla <span className="text-accent text-sm ml-2 tracking-normal uppercase font-sans">{t("staff.portal")}</span>
          </Link>
        </div>

        <div className="max-w-md w-full mx-auto mt-20">
          <h1 className="text-4xl font-playfair mb-4">{t("staff.login.title")}</h1>
          <p className="text-gray-500 mb-10">
            {login.step === "email" ? t("staff.login.text") : t("login.code.sentTo", { email: login.email })}
          </p>

          {errorText && (
            <div role="alert" className="bg-red-950/40 border border-red-900/50 text-red-400 p-4 rounded-xl mb-6">
              {errorText}
            </div>
          )}

          {login.step === "email" ? (
            <form
              onSubmit={(e) => { e.preventDefault(); void login.sendCode(); }}
              className="space-y-6"
            >
              <div>
                <label htmlFor="staff-login-email" className="block text-sm font-semibold mb-2 text-gray-300">{t("field.email")}</label>
                <input
                  id="staff-login-email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={login.email}
                  onChange={(e) => login.setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-5 py-4 rounded-xl bg-white/5 border border-white/10 focus:outline-none focus:border-accent text-white transition placeholder:text-gray-600"
                  required
                />
              </div>

              <button
                type="submit"
                disabled={login.loading}
                className="w-full bg-accent text-black py-4 rounded-xl font-bold transition flex items-center justify-center gap-2 mt-4 group btn-hover-gold"
              >
                {login.loading ? t("action.sending") : t("login.code.sendButton")}
                <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
              </button>
            </form>
          ) : (
            <form
              onSubmit={(e) => { e.preventDefault(); void login.submitCode(); }}
              className="space-y-6"
            >
              <div>
                <label htmlFor="staff-login-code" className="block text-sm font-semibold mb-2 text-gray-300">{t("login.code.label")}</label>
                <input
                  id="staff-login-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={login.code}
                  onChange={(e) => login.setCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="123456"
                  className="w-full px-5 py-4 rounded-xl bg-white/5 border border-white/10 focus:outline-none focus:border-accent text-white transition placeholder:text-gray-600 tracking-[0.4em] text-center text-xl font-mono"
                  required
                />
                <p className="text-xs text-gray-500 mt-2">{t("login.code.help")}</p>
              </div>

              <button
                type="submit"
                disabled={login.loading}
                className="w-full bg-accent text-black py-4 rounded-xl font-bold transition flex items-center justify-center gap-2 mt-4 group btn-hover-gold"
              >
                {login.loading ? t("action.signingIn") : t("login.code.submit")}
                <ArrowRight size={18} className="group-hover:translate-x-1 transition-transform" />
              </button>

              <div className="flex flex-wrap items-center justify-between gap-x-4 text-sm mt-4">
                <button
                  type="button"
                  disabled={login.resendWait > 0 || login.loading}
                  onClick={() => void login.sendCode()}
                  className="min-h-[44px] text-accent hover:text-accent-light transition disabled:opacity-50"
                >
                  {login.resendWait > 0
                    ? t("login.code.resendWait", { seconds: login.resendWait })
                    : t("login.code.resend")}
                </button>
                <button
                  type="button"
                  onClick={login.backToEmail}
                  className="min-h-[44px] text-gray-400 hover:text-white transition"
                >
                  {t("login.code.changeEmail")}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Right side - Image */}
      <div className="hidden lg:block w-1/2 relative bg-black">
        <div className="absolute inset-0 bg-black/30 z-10" />
        <img
          src="/login_image.jpg"
          alt={t("staff.imageAlt")}
          className="w-full h-full object-cover opacity-80 object-[center_top]"
          onError={(e) => {
            (e.target as HTMLElement).style.display = 'none';
          }}
        />
        <div className="absolute inset-0 z-20 flex flex-col justify-end p-20">
          <blockquote className="text-3xl font-playfair text-white leading-tight mb-6 max-w-lg">
            {t("staff.quote")}
          </blockquote>
          <p className="text-gray-300 font-medium">{t("staff.quoteAttrib")}</p>
        </div>
      </div>
    </div>
  );
}
