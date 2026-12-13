"use client";

import { formatServicePrice } from "@/lib/i18n/format";
import { useEffect, useState } from "react";
import { Plus, X, Check, Users } from "lucide-react";
import { downscaleImage } from "@/lib/imageResize";
import { motion, AnimatePresence } from "framer-motion";
import { useBusinessContext, Staff } from "@/context/BusinessContext";
import StaffProfileEditor from "./StaffProfileEditor";
import { hoursProblems } from "@/lib/hoursValidation";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import { getFriendlyErrorMessage } from "@/lib/errors";
import { getAppCheckHeader } from "@/lib/appCheck";
import { getSupabaseAccessToken } from "@/lib/supabaseAuth";
import { syncStaffServicesToCatalogue } from "@/lib/staffCatalogueSync";
import { useLocale, useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { formatShortDate } from "@/lib/i18n/format";
import { commonMessages } from "@/lib/i18n/messages/common";
import { peopleMessages } from "@/lib/i18n/messages/people";
// The weekday.long.* labels are owned by the booking namespace - the diary, the
// public profile and this invite form all render the same seven words.
import { bookingMessages } from "@/lib/i18n/messages/booking";

const messages = mergeMessages(mergeMessages(commonMessages, peopleMessages), bookingMessages);

/**
 * The invitation exists but its email did not go (email is mostly off on the
 * test site): say so, say what to do - copy the link and send it yourself -
 * and put the link with its Copy button right there (r27: after "Resend" the
 * link was only a long red sentence with nothing to copy it with).
 */
function InviteLinkFallback({ email, link, t }: { email: string; link: string; t: ReturnType<typeof useT<typeof messages.en>> }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(link).then(() => setCopied(true)).catch(() => undefined);
  };
  return (
    <div role="status" data-invite-fallback className="space-y-3 rounded-xl border border-amber-100 bg-amber-50 p-4 text-sm text-amber-900">
      <p>
        <span className="block font-bold">{t("staff.invite.emailFailedTitle")}</span>
        {t("staff.invite.emailFailedBody", { email })}
      </p>
      <div>
        <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-amber-900/80">{t("staff.invite.linkLabel")}</label>
        <div className="flex gap-2">
          <input readOnly value={link} onFocus={(e) => e.target.select()} aria-label={t("staff.invite.linkLabel")} className="min-w-0 flex-1 rounded-xl border border-gray-200 bg-white px-3 py-2.5 font-mono text-xs text-gray-900" />
          <button type="button" onClick={copy} className="min-h-[44px] shrink-0 rounded-xl border border-gray-300 bg-white px-4 text-xs font-semibold text-gray-900 btn-hover">
            {copied ? t("action.copied") : t("action.copy")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The invite hours are sent to /api/invite-staff and stored as availability, and
 * availability is keyed on the ENGLISH weekday name. The `day` values below are
 * data; only WEEKDAY_LABEL_KEYS decides what the button reads.
 */
const DEFAULT_INVITE_HOURS = [
  { day: "Monday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Tuesday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Wednesday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Thursday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Friday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Saturday", open: "10:00", close: "16:00", isWorking: false },
  { day: "Sunday", open: "10:00", close: "16:00", isWorking: false },
];

type WeekdayLabelKey =
  | "weekday.long.monday"
  | "weekday.long.tuesday"
  | "weekday.long.wednesday"
  | "weekday.long.thursday"
  | "weekday.long.friday"
  | "weekday.long.saturday"
  | "weekday.long.sunday";

const WEEKDAY_LABEL_KEYS: Record<string, WeekdayLabelKey> = {
  Monday: "weekday.long.monday",
  Tuesday: "weekday.long.tuesday",
  Wednesday: "weekday.long.wednesday",
  Thursday: "weekday.long.thursday",
  Friday: "weekday.long.friday",
  Saturday: "weekday.long.saturday",
  Sunday: "weekday.long.sunday",
};

/**
 * The seat status is STORED and COMPARED as "Active" / "Pending Invite" - the
 * whole staff list branches on those exact bytes, and the removal call sends a
 * different id depending on which one it is. Translating the value would break
 * the list silently, so only this label map changes language.
 */
type StaffStatusLabelKey = "staff.status.active" | "staff.status.pendingInvite";

const STAFF_STATUS_LABEL_KEYS: Record<string, StaffStatusLabelKey> = {
  Active: "staff.status.active",
  "Pending Invite": "staff.status.pendingInvite",
};

export default function StaffManager() {
  const { staff, setStaff, services: catalogueServices, publicProfile, ownerTakesAppointments, setOwnerTakesAppointments, setSoloOperator } = useBusinessContext();
  // A new team member starts on the salon's own opening hours (not a fixed
  // Mon-Fri 9-5), falling back to that only when no hours are saved yet.
  const businessDefaultHours = () => {
    const saved = Array.isArray(publicProfile?.hours) ? publicProfile.hours : [];
    if (!saved.some((h) => h && !h.isClosed)) return DEFAULT_INVITE_HOURS;
    return DEFAULT_INVITE_HOURS.map((fallback) => {
      const day = saved.find((h) => h?.day === fallback.day);
      return day ? { day: fallback.day, open: day.open || fallback.open, close: day.close || fallback.close, isWorking: !day.isClosed } : fallback;
    });
  };
  const t = useT(messages);
  const { locale } = useLocale();
  const [isAddStaffOpen, setIsAddStaffOpen] = useState(false);
  const [inviteStep, setInviteStep] = useState<1 | 2>(1);
  const [inviteSending, setInviteSending] = useState(false);
  const [inviteEmailFailed, setInviteEmailFailed] = useState(false);
  const [invitePhoto, setInvitePhoto] = useState("");
  const [inviteBio, setInviteBio] = useState("");
  const [inviteServiceIds, setInviteServiceIds] = useState<string[]>([]);
  const [inviteHours, setInviteHours] = useState(DEFAULT_INVITE_HOURS);
  // New staff follow the business's opening hours by default (QA H1).
  const [inviteFollowsBusiness, setInviteFollowsBusiness] = useState(true);
  const inviteHoursInvalid = !inviteFollowsBusiness && hoursProblems(inviteHours, "isWorking").length > 0;
  const [ownerSettingSaving, setOwnerSettingSaving] = useState(false);
  const saveOwnerTakesAppointments = async (value: boolean) => {
    setOwnerSettingSaving(true);
    setBanner(null);
    const previous = ownerTakesAppointments;
    setOwnerTakesAppointments(value);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("auth.signInAgain"));
      const response = await fetch("/api/account/business-settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        body: JSON.stringify({ ownerTakesAppointments: value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || t("staff.ownerBookable.failed"));
      // The server clears "Just me" (soloOperator) when the owner stops taking
      // appointments; mirror that so the rest of the dashboard agrees.
      if (!value) setSoloOperator(false);
    } catch (err) {
      setOwnerTakesAppointments(previous);
      setBanner({ tone: "error", text: err instanceof Error ? err.message : t("staff.ownerBookable.failed") });
    } finally {
      setOwnerSettingSaving(false);
    }
  };
  // Replaces the five native alert() calls: a blocking OS dialog is suppressed
  // outright in some in-app browsers, so the failure looked like nothing at all.
  const [banner, setBanner] = useState<{ tone: "error" | "success"; text: string } | null>(null);
  // A resent invitation whose email failed: the link to copy (r27).
  const [resendFallback, setResendFallback] = useState<{ email: string; link: string } | null>(null);
  // How many people the PLAN allows, not what a seat costs - nothing is charged
  // per head. null means unlimited (Big); undefined means "not loaded yet", in
  // which case the allowance sentence is left off rather than guessed at.
  const [staffAllowance, setStaffAllowance] = useState<number | null | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const token = await getSupabaseAccessToken();
        if (!token) return;
        const response = await fetch("/api/account/plan", {
          headers: { Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        });
        if (!response.ok) return;
        const result = await response.json();
        if (!cancelled) {
          setStaffAllowance((result?.limits?.staff ?? null) as number | null);
        }
      } catch {
        // The allowance is a caption; the server still enforces the real cap.
      }
    })();
    return () => { cancelled = true; };
  }, []);

  const showDate = (value: string) => formatShortDate(locale, new Date(value));

  const openInviteForm = () => {
    resetInviteForm();
    setBanner(null);
    setIsAddStaffOpen(true);
  };

  const resetInviteForm = () => {
    setNewStaff({ name: "", email: "", role: "" });
    setGeneratedInvite(null);
    setInviteStep(1);
    setInviteEmailFailed(false);
    setInvitePhoto("");
    setInviteBio("");
    setInviteServiceIds([]);
    setInviteHours(businessDefaultHours());
    setInviteFollowsBusiness(true);
  };

  const handleInvitePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setBanner({ tone: "error", text: t("staff.photo.tooLarge") });
      return;
    }
    // r39: resized in the browser (512px JPEG) like every profile photo.
    void downscaleImage(file, 512)
      .then(setInvitePhoto)
      .catch(() => setBanner({ tone: "error", text: t("staff.photo.tooLarge") }));
  };

  const sendInvite = async (includeDetails: boolean) => {
    setInviteSending(true);
    setBanner(null);
    try {
      // Supabase token, not a Firebase one: /api/invite-staff verifies a Supabase
      // access token, so the old auth.currentUser.getIdToken() was rejected -
      // which made adding a team member (and therefore seat billing) impossible.
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("auth.signInAgain"));
      const activeServices = catalogueServices.filter((s) => s.active && inviteServiceIds.includes(s.id));
      const prefill = includeDetails
        ? {
            ...(invitePhoto ? { avatar: invitePhoto } : {}),
            ...(inviteBio.trim() ? { bio: inviteBio.trim() } : {}),
            ...(activeServices.length > 0
              ? { services: activeServices.map((s) => ({ id: s.id, name: s.name, price: s.priceMinor / 100, duration: s.durationMinutes })) }
              : {}),
            hours: inviteHours,
            hoursMode: inviteFollowsBusiness ? "business" : "custom",
          }
        : {};
      const response = await fetch("/api/invite-staff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        body: JSON.stringify({ email: newStaff.email, name: newStaff.name, roleTitle: newStaff.role, prefill }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("staff.error.createInvite"));
      setInviteEmailFailed(result.emailFailed === true);
      setStaff([...staff, {
        id: result.inviteId, name: newStaff.name, email: newStaff.email, role: newStaff.role, status: "Pending Invite", avatar: invitePhoto || undefined, services: [], hours: [],
        invitedAt: new Date().toISOString(),
        inviteEmailStatus: result.emailFailed === true ? "failed" : result.emailSuppressed ? null : "sent",
      }]);
      setGeneratedInvite({ name: newStaff.name, link: result.inviteLink as string });
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        text: err instanceof Error ? err.message : getFriendlyErrorMessage(err, t("staff.error.createInvite"), locale),
      });
    } finally {
      setInviteSending(false);
    }
  };
  const [newStaff, setNewStaff] = useState({ name: "", email: "", role: "" });
  const [generatedInvite, setGeneratedInvite] = useState<{ name: string; link: string } | null>(null);

  const [selectedStaff, setSelectedStaff] = useState<Staff | null>(null);

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [staffToDelete, setStaffToDelete] = useState<Staff | null>(null);
  const [resendingId, setResendingId] = useState("");

  const resendInvite = async (inviteId: string) => {
    setResendingId(inviteId);
    setBanner(null);
    setResendFallback(null);
    try {
      const token = await getSupabaseAccessToken();
      if (!token) throw new Error(t("auth.signInAgain"));
      const response = await fetch("/api/invite-staff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) },
        body: JSON.stringify({ resendInviteId: inviteId }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || t("staff.error.resendInvite"));
      if (result.emailFailed && typeof result.inviteLink === "string") {
        const member = staff.find((entry) => String(entry.id) === inviteId);
        setResendFallback({ email: String(member?.email || ""), link: result.inviteLink });
      } else {
        setBanner(
          result.emailFailed
            ? { tone: "error", text: t("staff.notice.shareLinkInstead", { link: result.inviteLink }) }
            : { tone: "success", text: t("staff.notice.inviteResent") }
        );
      }
      // Keep the list honest about whether the email actually went out.
      setStaff((current) => current.map((member) => (String(member.id) === inviteId
        ? { ...member, inviteEmailStatus: result.emailFailed ? "failed" : result.emailSuppressed ? member.inviteEmailStatus : "sent" }
        : member)));
    } catch (err) {
      setBanner({ tone: "error", text: err instanceof Error ? err.message : t("staff.error.resendInvite") });
    } finally {
      setResendingId("");
    }
  };

  const handleSaveProfile = async (updatedData: Staff) => {
    setBanner(null);
    try {
      if (updatedData.id.toString().startsWith("st") || updatedData.id.toString().length < 10) {
        // Just mock staff, update locally
        setStaff(staff.map(s => s.id === updatedData.id ? updatedData : s));
      } else {
        // Server-side: staff profiles live in Supabase `profiles`. This used to
        // be a client-side updateDoc on Firestore `users/{id}`, a collection
        // nothing reads any more - so every edit was silently thrown away.
        const token = await getSupabaseAccessToken();
        if (!token) throw new Error(t("auth.signInAgain"));
        const headers = { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader().catch(() => ({}))) };
        // Catalogue FIRST: it returns the list with real catalogue ids, and
        // the profile must store THOSE or the next save duplicates every row
        // whose id is still a temporary "new-" placeholder.
        const reconciled = await syncStaffServicesToCatalogue(updatedData.id.toString(), updatedData.services, headers);

        const response = await fetch("/api/staff", {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            staffId: updatedData.id.toString(),
            name: updatedData.name,
            role: updatedData.role,
            avatar: updatedData.avatar || "",
            bio: updatedData.bio || "",
            services: reconciled,
            hours: updatedData.hours,
            hoursMode: updatedData.hoursMode === "custom" ? "custom" : "business",
            hideFromProfile: updatedData.hideFromProfile === true,
          }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || t("staff.error.saveProfile"));
        setStaff(staff.map(s => s.id === updatedData.id ? { ...updatedData, services: reconciled } : s));
      }
      setSelectedStaff(null);
    } catch (err) {
      console.error("Error saving staff profile", err);
      setBanner({ tone: "error", text: err instanceof Error ? err.message : t("staff.error.saveProfile") });
    }
  };

  const inviteFirstName = newStaff.name.split(" ")[0];

  return (
    <div>
      <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
        <div className="min-w-0 flex-1 basis-60">
          <h2 className="text-2xl font-bold font-playfair">{t("staff.title")}</h2>
          <p className="text-sm text-gray-500">{t("staff.subtitle")}</p>
          {/* The owner stays bookable alongside their team unless they say
              otherwise (QA H1). Only shown once there is a team. */}
          {staff.length > 0 && (
            <label className="mt-3 flex min-h-11 max-w-md items-start gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
              <input
                type="checkbox"
                checked={ownerTakesAppointments}
                disabled={ownerSettingSaving}
                onChange={(e) => void saveOwnerTakesAppointments(e.target.checked)}
                className="mt-0.5 h-5 w-5 rounded text-accent-ink focus:ring-accent"
              />
              <span>
                <span className="block font-semibold text-gray-800">{t("staff.ownerBookable.label")}</span>
                <span className="block text-xs text-gray-500">{ownerTakesAppointments ? t("staff.ownerBookable.on") : t("staff.ownerBookable.off")}</span>
              </span>
            </label>
          )}
          <p className="text-xs text-gray-500 mt-1">
            {/* One way of counting everywhere: the owner holds a place too, so a
                solo owner reads "1 of 5 places used, including you" - not
                "0 team members" next to "1 of 5" on the overview. */}
            {typeof staffAllowance === "number"
              ? t("staff.placesUsed", { used: staff.length + 1, limit: staffAllowance })
              : <>
                  {t("staff.countLine", { count: staff.length })}
                  {staffAllowance === null ? ` · ${t("staff.allowanceUnlimited")}` : ""}
                </>}
          </p>
        </div>
        <button
          type="button"
          onClick={openInviteForm}
          className="min-h-11 shrink-0 bg-rose text-white px-4 py-2 rounded-xl flex items-center gap-2 text-sm font-medium transition shadow-sm btn-hover"
        >
          <Plus size={16} /> {t("staff.add")}
        </button>
      </div>

      {banner && !(isAddStaffOpen && banner.tone === "error") && (
        <div
          role={banner.tone === "error" ? "alert" : "status"}
          className={`mb-4 rounded-xl border px-4 py-3 text-sm ${
            banner.tone === "error"
              ? "bg-red-50 border-red-100 text-red-600"
              : "bg-green-50 border-green-100 text-green-700"
          }`}
        >
          {banner.text}
        </div>
      )}
      {resendFallback && (
        <div className="mb-4">
          <InviteLinkFallback email={resendFallback.email} link={resendFallback.link} t={t} />
        </div>
      )}

      {/* Staff list table */}
      {/* An empty <tbody> under four column headers reads as a broken page, and
          this is now the first screen a business sees after onboarding. */}
      {staff.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-10 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white shadow-sm">
            <Users size={22} className="text-accent-ink" />
          </span>
          <h3 className="mt-4 font-playfair text-lg font-bold">{t("staff.empty.title")}</h3>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-gray-500">{t("staff.empty.body")}</p>
          <button
            type="button"
            onClick={openInviteForm}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-black px-5 py-3 text-sm font-bold text-white transition btn-hover"
          >
            <Plus size={16} /> {t("staff.empty.cta")}
          </button>
        </div>
      ) : (
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
        <table className="table-stack w-full text-left border-collapse">
          <thead>
            <tr className="bg-gray-50 text-gray-500 text-sm border-b border-gray-100">
              <th className="p-4 font-medium">{t("staff.col.name")}</th>
              <th className="p-4 font-medium">{t("staff.col.email")}</th>
              <th className="p-4 font-medium">{t("staff.col.role")}</th>
              <th className="p-4 font-medium">{t("staff.col.status")}</th>
              <th className="p-4 font-medium text-right">{t("staff.col.actions")}</th>
            </tr>
          </thead>
          <tbody>
            {staff.map(s => (
              <tr
                key={s.id}
                // A pending invite has no profile yet - its id is the invite
                // id, so saving the editor could only fail.
                onClick={() => { if (s.status !== "Pending Invite") setSelectedStaff(s); }}
                className="border-b border-gray-50 hover:bg-gray-50/50 transition cursor-pointer"
              >
                <td className="p-4 font-semibold text-gray-800">{s.name}</td>
                <td data-label={t("staff.col.email")} className="p-4 text-gray-500"><span className="min-w-0 break-all">{s.email}</span></td>
                <td data-label={t("staff.col.role")} className="p-4 font-medium text-gray-700">{s.role}</td>
                <td data-label={t("staff.col.status")} className="p-4">
                  {s.status === 'Active' ? (
                    <div>
                      <span className="inline-block rounded-xl px-2.5 py-1 text-xs font-bold leading-snug bg-green-50 text-green-700">
                        {t(STAFF_STATUS_LABEL_KEYS.Active)}
                      </span>
                      <p className="mt-1 text-xs text-gray-500">
                        {s.joinedAt ? t("staff.joinedOn", { date: showDate(s.joinedAt) }) : t("staff.accountActivated")}
                        {s.lastSignInAt ? ` · ${t("staff.lastLogin", { date: showDate(s.lastSignInAt) })}` : ""}
                      </p>
                    </div>
                  ) : (
                    <div>
                      <span className="inline-block rounded-xl px-2.5 py-1 text-xs font-bold leading-snug bg-amber-50 text-amber-700">
                        {t(STAFF_STATUS_LABEL_KEYS["Pending Invite"])}
                      </span>
                      <p className={`mt-1 text-xs ${s.inviteEmailStatus === "failed" ? "text-red-600" : "text-gray-500"}`}>
                        {!s.invitedAt
                          ? t("staff.waitingToAccept")
                          : s.inviteEmailStatus === "failed"
                          ? t("staff.inviteEmailFailedOn", { date: showDate(s.invitedAt) })
                          : s.inviteEmailStatus === "sent"
                          ? t("staff.inviteSentOn", { date: showDate(s.invitedAt) })
                          : t("staff.invitedOn", { date: showDate(s.invitedAt) })}
                      </p>
                    </div>
                  )}
                </td>
                <td className="p-4 text-right flex justify-end gap-3 items-center">
                  {s.status === 'Pending Invite' ? (
                    <button
                      type="button"
                      className="min-h-11 px-1 text-accent-ink text-sm font-bold hover:underline transition disabled:opacity-50"
                      disabled={resendingId === s.id.toString()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void resendInvite(s.id.toString());
                      }}
                    >
                      {resendingId === s.id.toString() ? t("staff.sending") : t("staff.resendInvite")}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="min-h-11 px-1 text-accent-ink text-sm font-bold hover:underline transition"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedStaff(s);
                      }}
                    >
                      {t("staff.editProfile")}
                    </button>
                  )}
                  <button
                    type="button"
                    className="min-h-11 px-1 text-red-600 text-sm font-bold hover:underline transition"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStaffToDelete(s);
                      setDeleteModalOpen(true);
                    }}
                  >
                    {s.status === 'Pending Invite' ? t("staff.cancelInvite") : t("action.delete")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {/* Slide-over Profile Editor */}
      <AnimatePresence>
        {selectedStaff && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedStaff(null)}
              className="fixed inset-0 bg-black/20 z-40"
            />
            <motion.div
              initial={{ x: "100%", opacity: 0.5 }}
              animate={{ x: 0, opacity: 1 }}
              exit={{ x: "100%", opacity: 0.5 }}
              transition={{ type: "spring", damping: 25, stiffness: 200 }}
              className="fixed top-0 right-0 h-full w-full max-w-[600px] bg-white shadow-2xl border-l border-gray-200 z-50 flex flex-col overflow-hidden"
            >
              <StaffProfileEditor
                staffData={selectedStaff}
                onSave={handleSaveProfile}
                onCancel={() => setSelectedStaff(null)}
                isBusinessView={true}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Add Staff Modal */}
      {isAddStaffOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl p-6 w-full max-w-lg shadow-xl animate-in zoom-in-95 duration-150 max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-center mb-2">
              <h3 className="text-xl font-bold font-playfair">{t("staff.modal.title")}</h3>
              <button onClick={() => setIsAddStaffOpen(false)} aria-label={t("action.close")} className="inline-flex min-h-11 min-w-11 items-center justify-center -m-2 rounded text-gray-500 btn-hover">
                <X size={20} />
              </button>
            </div>

            {/* The page banner sits UNDER this overlay, so a refused invite
                (e.g. the plan's team limit) looked like a dead button. */}
            {banner?.tone === "error" && (
              <div role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-600">
                {banner.text}
              </div>
            )}

            {!generatedInvite && (
              <div className="flex items-center gap-2 mb-6 text-xs font-semibold text-gray-500">
                <span className={inviteStep === 1 ? "text-accent-ink" : ""}>{t("staff.step1")}</span>
                <span>›</span>
                <span className={inviteStep === 2 ? "text-accent-ink" : ""}>{t("staff.step2")}</span>
              </div>
            )}

            {generatedInvite ? (
              <div className="space-y-5">
                {inviteEmailFailed ? (
                  <InviteLinkFallback email={String(newStaff.email || "")} link={generatedInvite.link} t={t} />
                ) : (
                  <div className="bg-green-50 text-green-800 p-4 rounded-xl text-sm border border-green-100 flex items-start gap-3">
                    <Check size={20} className="text-green-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold block">{t("staff.invite.sentTitle")}</span>
                      {t("staff.invite.sentBody", { email: newStaff.email })}
                    </div>
                  </div>
                )}
                {/* Sent: the link is still offered, below the confirmation. */}
                {!inviteEmailFailed && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("staff.invite.linkLabel")}</label>
                    <div className="flex gap-2">
                      <input readOnly value={generatedInvite.link} onFocus={(e) => e.target.select()} className="flex-1 min-w-0 px-3 py-2.5 rounded-xl border border-gray-200 text-xs font-mono bg-gray-50" />
                      <button onClick={() => navigator.clipboard.writeText(generatedInvite.link).catch(() => undefined)} className="min-h-11 px-4 rounded-xl border border-gray-200 transition text-xs font-semibold btn-hover">{t("action.copy")}</button>
                    </div>
                  </div>
                )}
                <button onClick={() => setIsAddStaffOpen(false)} className="w-full bg-rose text-white py-3 rounded-xl font-bold transition text-sm btn-hover">
                  {t("staff.invite.done")}
                </button>
              </div>
            ) : inviteStep === 1 ? (
              <form onSubmit={(e) => { e.preventDefault(); setInviteStep(2); }} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("staff.field.fullName")}</label>
                  <input
                    type="text"
                    required
                    placeholder={t("staff.field.fullNamePlaceholder")}
                    value={newStaff.name || ''}
                    onChange={e => setNewStaff({ ...newStaff, name: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("staff.field.email")}</label>
                  <input
                    type="email"
                    required
                    placeholder={t("staff.field.emailPlaceholder")}
                    value={newStaff.email || ''}
                    onChange={e => setNewStaff({ ...newStaff, email: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("staff.field.role")}</label>
                  <input
                    type="text"
                    required
                    placeholder={t("staff.field.rolePlaceholder")}
                    value={newStaff.role || ''}
                    onChange={e => setNewStaff({ ...newStaff, role: e.target.value })}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <button type="submit" className="w-full bg-rose text-white py-3 rounded-xl font-bold transition text-sm mt-4 btn-hover">
                  {t("staff.nextProfileDetails")}
                </button>
              </form>
            ) : (
              <div className="space-y-5">
                <p className="text-xs text-gray-500 -mt-2">
                  {t("staff.optionalIntro", { name: inviteFirstName || t("staff.optionalIntroFallback") })}
                </p>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t("staff.photo.label")}</label>
                  <div className="flex items-center gap-4">
                    {invitePhoto ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={invitePhoto} alt={t("staff.photo.previewAlt")} className="w-16 h-16 rounded-full object-cover border border-gray-200" />
                    ) : (
                      <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 font-bold text-xl">
                        {(newStaff.name || "?").charAt(0)}
                      </div>
                    )}
                    <label className="cursor-pointer px-4 py-2 rounded-xl border border-gray-200 text-xs font-semibold transition btn-hover">
                      {invitePhoto ? t("staff.photo.change") : t("staff.photo.upload")}
                      <input type="file" accept="image/*" className="hidden" onChange={handleInvitePhotoUpload} />
                    </label>
                    {invitePhoto && (
                      <button onClick={() => setInvitePhoto("")} className="inline-flex min-h-11 items-center px-2 text-xs text-gray-500 hover:text-red-500">{t("action.remove")}</button>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">
                    {t("staff.about", { name: inviteFirstName || t("staff.aboutFallback") })}
                  </label>
                  <textarea
                    rows={3}
                    placeholder={t("staff.bioPlaceholder")}
                    value={inviteBio}
                    onChange={(e) => setInviteBio(e.target.value)}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm resize-y"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t("staff.servicesLabel")}</label>
                  {catalogueServices.filter((s) => s.active).length === 0 ? (
                    <p className="text-xs text-gray-500">{t("staff.noServices")}</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {catalogueServices.filter((s) => s.active).map((service) => {
                        const selected = inviteServiceIds.includes(service.id);
                        return (
                          <button
                            key={service.id}
                            type="button"
                            onClick={() => setInviteServiceIds(selected ? inviteServiceIds.filter((id) => id !== service.id) : [...inviteServiceIds, service.id])}
                            className={`min-h-11 px-3 py-1.5 rounded border text-xs font-semibold transition ${selected ? "border-accent bg-rose text-white" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}
                          >
                            {service.name} · {formatServicePrice(service.priceMinor, service.currency, t("price.free"))}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-2">{t("staff.hoursLabel")}</label>
                  <label className="mb-2 flex min-h-11 items-start gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
                    <input type="checkbox" checked={inviteFollowsBusiness} onChange={(e) => setInviteFollowsBusiness(e.target.checked)} className="mt-0.5 h-5 w-5 rounded text-accent-ink focus:ring-accent" />
                    <span>
                      <span className="block font-semibold text-gray-800">{t("staff.sameAsBusiness")}</span>
                      <span className="block text-xs text-gray-500">{t("staff.sameAsBusinessHint")}</span>
                    </span>
                  </label>
                  {!inviteFollowsBusiness && (
                  <div className="space-y-1.5">
                    {inviteHours.map((day, index) => (
                      <div key={day.day} className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2 text-sm">
                        <button
                          type="button"
                          onClick={() => setInviteHours(inviteHours.map((d, i) => i === index ? { ...d, isWorking: !d.isWorking } : d))}
                          aria-pressed={day.isWorking}
                          className={`min-h-11 w-24 text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold transition ${day.isWorking ? "bg-accent/10 text-accent-ink" : "bg-gray-100 text-gray-500 line-through"}`}
                        >
                          {WEEKDAY_LABEL_KEYS[day.day] ? t(WEEKDAY_LABEL_KEYS[day.day]) : day.day}
                        </button>
                        {day.isWorking ? (
                          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-1.5">
                            <input type="time" aria-label={t("staff.hoursLabel")} value={day.open} onChange={(e) => setInviteHours(inviteHours.map((d, i) => i === index ? { ...d, open: e.target.value } : d))} className="min-h-11 w-full min-w-0 px-1.5 py-1 rounded-lg border border-gray-200 text-xs" />
                            <span className="text-gray-500 text-xs">{t("staff.hoursTo")}</span>
                            <input type="time" aria-label={t("staff.hoursLabel")} value={day.close} onChange={(e) => setInviteHours(inviteHours.map((d, i) => i === index ? { ...d, close: e.target.value } : d))} className="min-h-11 w-full min-w-0 px-1.5 py-1 rounded-lg border border-gray-200 text-xs" />
                          </div>
                        ) : (
                          <span className="text-xs text-gray-500">{t("staff.dayOff")}</span>
                        )}
                      </div>
                    ))}
                  </div>
                  )}
                  {inviteHoursInvalid && <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{t("staff.hoursInvalid")}</p>}
                </div>

                <div className="flex flex-col sm:flex-row gap-3 pt-2">
                  <button
                    onClick={() => sendInvite(true)}
                    disabled={inviteSending || inviteHoursInvalid}
                    className="flex-1 bg-rose text-white py-3 rounded-xl font-bold transition text-sm disabled:opacity-50 btn-hover"
                  >
                    {inviteSending ? t("staff.sending") : t("staff.sendInvitation")}
                  </button>
                  <button
                    onClick={() => sendInvite(false)}
                    disabled={inviteSending}
                    className="flex-1 bg-white border border-gray-200 text-gray-700 py-3 rounded-xl font-bold transition text-sm disabled:opacity-50 btn-hover"
                  >
                    {t("staff.skipAndSend")}
                  </button>
                </div>
                <button onClick={() => setInviteStep(1)} disabled={inviteSending} className="min-h-11 w-full text-xs text-gray-500 hover:text-gray-600">
                  {t("staff.backToBasics")}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        itemName={staffToDelete?.name || ""}
        onConfirm={async () => {
          if (staffToDelete) {
            setBanner(null);
            try {
              if (staffToDelete.id.toString().startsWith("st") || staffToDelete.id.toString().length < 10) {
                // Mock staff
                setStaff(staff.filter(s => s.id !== staffToDelete.id));
              } else {
                // Server-side: releases the billable seat and lowers the Stripe
                // quantity (prorated credit). It unlinks the person from this
                // business rather than deleting their account, which is what the
                // old client-side deleteDoc(users/{id}) used to do.
                const token = await getSupabaseAccessToken();
                if (!token) throw new Error(t("auth.signInAgain"));
                // A pending row's id is the INVITE id, not a profile id.
                // Sending it as staffId used to match nothing server-side: the
                // invite stayed redeemable, the seat kept billing, and the row
                // reappeared on the next reload.
                const isPendingInvite = staffToDelete.status === "Pending Invite";
                const response = await fetch("/api/staff/remove", {
                  method: "POST",
                  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(await getAppCheckHeader()) },
                  body: JSON.stringify(
                    isPendingInvite
                      ? { inviteId: staffToDelete.id.toString() }
                      : { staffId: staffToDelete.id.toString() }
                  ),
                });
                const result = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(result.error || t("staff.error.removeMember"));
                setStaff(staff.filter(s => s.id !== staffToDelete.id));
              }
            } catch (err) {
              console.error("Error removing staff:", err);
              setBanner({ tone: "error", text: err instanceof Error ? err.message : t("staff.error.removeMember") });
            }
            setDeleteModalOpen(false);
            setStaffToDelete(null);
          }
        }}
        onCancel={() => {
          setDeleteModalOpen(false);
          setStaffToDelete(null);
        }}
      />
    </div>
  );
}
