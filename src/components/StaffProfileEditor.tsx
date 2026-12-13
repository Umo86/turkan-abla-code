"use client";

import { isBlankRequiredText } from "@/lib/businessFields";
import { useState } from "react";
import { Clock, Plus, Save, X } from "lucide-react";
import AvatarPicker from "@/components/profile/AvatarPicker";
import { Staff, StaffService, StaffHours, useBusinessContext } from "@/context/BusinessContext";
import DeleteConfirmationModal from "./DeleteConfirmationModal";
import { useT } from "@/context/LocaleContext";
import { hoursProblems } from "@/lib/hoursValidation";
import { formatMoney } from "@/lib/i18n/format";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { categoryLabelKey, homeMessages } from "@/lib/i18n/messages/home";
import {
  businessAuthMessages,
  dayLabelKey,
  staffStatusLabelKey,
} from "@/lib/i18n/messages/businessAuth";

const messages = mergeMessages(mergeMessages(commonMessages, homeMessages), businessAuthMessages);

/**
 * Staff status values are compared and stored as data, so the option VALUE
 * stays English; only the label changes language.
 */
const STAFF_STATUSES = ["Active", "Inactive", "Pending Invite"];

interface StaffProfileEditorProps {
  staffData: Staff;
  onSave: (updatedData: Staff) => void;
  onCancel?: () => void;
  isBusinessView?: boolean;
}

const defaultHours = [
  { day: "Monday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Tuesday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Wednesday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Thursday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Friday", open: "09:00", close: "17:00", isWorking: true },
  { day: "Saturday", open: "10:00", close: "15:00", isWorking: false },
  { day: "Sunday", open: "00:00", close: "00:00", isWorking: false },
];

export default function StaffProfileEditor({ staffData, onSave, onCancel, isBusinessView = false }: StaffProfileEditorProps) {
  const t = useT(messages);
  const { globalCategories, services: catalogueServices, currency } = useBusinessContext();
  // The category VALUE stays the stored English string; only the label moves.
  const categoryLabel = (category: string) => {
    const key = categoryLabelKey(category);
    return key ? t(key) : category;
  };
  const [formData, setFormData] = useState<Staff>({
    ...staffData,
    hours: staffData.hours?.length ? staffData.hours : defaultHours,
    services: staffData.services || [],
  });
  
  const [activeTab, setActiveTab] = useState<"general" | "services" | "hours">("general");
  // Own hours must have closing after opening (QA H2); shown on the row.
  const [hoursError, setHoursError] = useState("");
  // Was a native alert(): suppressed in some in-app browsers and in English
  // browser chrome over a Turkish page. Inline, like the other field messages.
  const [photoError, setPhotoError] = useState("");
  const [serviceNameError, setServiceNameError] = useState("");
  const followsBusiness = formData.hoursMode !== "custom";
  const badHourDays = new Set(followsBusiness ? [] : hoursProblems(formData.hours, "isWorking").map((p) => p.day));
  // r28: the full name is required (it used to save empty with a 200).
  const [nameError, setNameError] = useState("");
  const save = () => {
    if (isBlankRequiredText(String(formData.name ?? ""), true)) {
      setActiveTab("general");
      setNameError(t("editor.error.fullName"));
      requestAnimationFrame(() => document.getElementById("staff-editor-full-name")?.focus());
      return;
    }
    setNameError("");
    // A service row in the list may not be left without a name either.
    if ((formData.services || []).some((service) => isBlankRequiredText(String(service.name ?? ""), true))) {
      setActiveTab("services");
      setHoursError("");
      setNameError("");
      setServiceNameError(t("editor.error.name"));
      return;
    }
    setServiceNameError("");
    if (badHourDays.size > 0) {
      setActiveTab("hours");
      setHoursError(t("editor.hoursInvalid"));
      return;
    }
    setHoursError("");
    onSave(formData);
  };

  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [serviceToDelete, setServiceToDelete] = useState<{ id: string; name: string } | null>(null);

  // A brand-new service gets a "new-" id so the catalogue sync can tell it
  // apart from a row that already exists (see syncStaffServicesToCatalogue).
  const newServiceId = () => `new-${Date.now()}-${Math.round(Math.random() * 1e6)}`;

  const [draft, setDraft] = useState({ name: "", price: "", duration: "60", category: "" });
  const [draftError, setDraftError] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  /**
   * Services the salon offers that this person has not taken on yet.
   *
   * Tapping one is the fast path: it copies the salon's name, price and
   * duration into their own list so they can adjust the price if they charge
   * differently, without retyping anything.
   */
  const menuSuggestions = catalogueServices
    .filter((service) => service.active !== false)
    .filter((service) => !formData.services.some(
      (mine) => mine.name.trim().toLowerCase() === service.name.trim().toLowerCase()
    ))
    .slice(0, 12);

  const addFromMenu = (service: { name: string; priceMinor: number; durationMinutes: number; category?: string }) => {
    setFormData((current) => ({
      ...current,
      services: [
        ...current.services,
        {
          id: newServiceId(),
          name: service.name,
          price: Math.round(service.priceMinor) / 100,
          duration: service.durationMinutes,
          category: service.category || undefined,
        },
      ],
    }));
  };

  const handleServiceAdd = () => {
    const name = draft.name.trim();
    const price = Number(draft.price);
    const duration = Number(draft.duration);
    if (!name) return setDraftError(t("editor.error.name"));
    if (!Number.isFinite(price) || price < 0) return setDraftError(t("editor.error.price"));
    if (!Number.isFinite(duration) || duration < 5) return setDraftError(t("editor.error.duration"));

    setDraftError("");
    setFormData((current) => ({
      ...current,
      services: [
        ...current.services,
        { id: newServiceId(), name, price, duration, category: draft.category || undefined },
      ],
    }));
    setDraft({ name: "", price: "", duration: "60", category: draft.category });
  };

  const handleServiceChange = (id: string, field: keyof StaffService, value: any) => {
    setFormData({
      ...formData,
      services: formData.services.map(s => s.id === id ? { ...s, [field]: value } : s)
    });
  };

  const handleServiceRemove = (id: string) => {
    setFormData({
      ...formData,
      services: formData.services.filter(s => s.id !== id)
    });
  };

  const handleHourChange = (day: string, field: keyof StaffHours, value: any) => {
    setFormData({
      ...formData,
      hours: formData.hours.map(h => h.day === day ? { ...h, [field]: value } : h)
    });
  };

  return (
    <div className="flex flex-col h-full bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
      {/* Header */}
      <div className="p-6 border-b border-gray-100 bg-gray-50 flex justify-between items-center">
        <div>
          <h2 className="text-xl font-bold font-playfair">{isBusinessView ? t("editor.editPerson", { name: formData.name }) : t("editor.myProfile")}</h2>
          <p className="text-sm text-gray-500">{isBusinessView ? t("editor.subtitleTheir") : t("editor.subtitleYour")}</p>
        </div>
        {onCancel && (
          <button onClick={onCancel} className="p-2 bg-white rounded text-gray-500 shadow-sm transition btn-hover">
            <X size={20} />
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-100 px-6 bg-white pt-2">
        {([
          { id: "general", labelKey: "editor.tab.general" },
          { id: "services", labelKey: "editor.tab.services" },
          { id: "hours", labelKey: "editor.tab.hours" },
        ] as const).map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`px-4 py-3 text-sm font-semibold border-b-2 transition capitalize ${activeTab === tab.id ? 'border-accent text-accent-ink' : 'border-transparent text-gray-500 hover:text-gray-800'}`}
          >
            {t(tab.labelKey)}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6 bg-white">
        {activeTab === "general" && (
          <div className="space-y-8">
            <div className="space-y-4">
              <h3 className="font-bold border-b border-gray-100 pb-2 mb-4">{t("editor.accountDetails")}</h3>
              <div>
                <label htmlFor="staff-editor-full-name" className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.fullName")}</label>
                <input 
                  id="staff-editor-full-name"
                  type="text" 
                  aria-required="true"
                  aria-invalid={nameError ? true : undefined}
                  aria-describedby={nameError ? "staff-editor-full-name-error" : undefined}
                  value={formData.name || ''}
                  onChange={e => { setFormData({...formData, name: e.target.value}); setNameError(""); }}
                  className={`w-full px-4 py-3 rounded-xl border focus:outline-none focus:border-accent text-sm ${nameError ? "border-red-500" : "border-gray-200"}`}
                />
                {nameError && <p id="staff-editor-full-name-error" role="alert" className="mt-1 text-xs font-semibold text-red-600">{nameError}</p>}
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.email")}</label>
                <input 
                  type="email" 
                  value={formData.email || ''}
                  onChange={e => setFormData({...formData, email: e.target.value})}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                />
              </div>
              {/* r39/r44: the same picker as customers - three presets or a photo
                  resized in the browser (src/components/profile/AvatarPicker). */}
              <AvatarPicker value={formData.avatar || ""} onChange={(avatar) => setFormData((current: typeof formData) => ({ ...current, avatar }))} onError={setPhotoError} personName={formData.name || "?"} />
              {photoError && <p role="alert" className="-mt-2 text-xs font-semibold text-red-600">{photoError}</p>}
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.about")}</label>
                <textarea
                  rows={3}
                  placeholder={t("editor.aboutPlaceholder")}
                  value={formData.bio || ''}
                  onChange={e => setFormData({...formData, bio: e.target.value})}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm resize-y"
                />
              </div>
              {isBusinessView && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.roleTitle")}</label>
                    <input 
                      type="text" 
                      value={formData.role || ''}
                      onChange={e => setFormData({...formData, role: e.target.value})}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.status")}</label>
                    <select
                      value={formData.status || ''}
                      onChange={e => setFormData({...formData, status: e.target.value})}
                      className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm bg-white"
                    >
                      {/* The VALUE is the stored enum and stays English. */}
                      {STAFF_STATUSES.map((status) => {
                        const labelKey = staffStatusLabelKey(status);
                        return <option key={status} value={status}>{labelKey ? t(labelKey) : status}</option>;
                      })}
                    </select>
                  </div>
                  <div className="flex items-center gap-2 mt-2">
                    <input 
                      type="checkbox" 
                      id="hideFromProfile"
                      checked={formData.hideFromProfile || false}
                      onChange={e => setFormData({...formData, hideFromProfile: e.target.checked})}
                      className="w-4 h-4 text-accent-ink rounded focus:ring-accent"
                    />
                    <label htmlFor="hideFromProfile" className="text-sm text-gray-700 cursor-pointer font-medium">{t("editor.hideFromProfile")}</label>
                  </div>
                </>
              )}
            </div>

            <div className="space-y-4">
              <h3 className="font-bold border-b border-gray-100 pb-2 mb-4">{t("editor.personalInfo")}</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.phone")}</label>
                  <input 
                    type="tel" 
                    value={formData.phone || ''}
                    placeholder="+44"
                    onChange={e => setFormData({...formData, phone: e.target.value})}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.dob")}</label>
                  <input 
                    type="date" 
                    value={formData.dob || ''}
                    onChange={e => setFormData({...formData, dob: e.target.value})}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.homeAddress")}</label>
                <textarea
                  rows={2}
                  value={formData.address || ''}
                  placeholder={t("editor.fullAddressPlaceholder")}
                  onChange={e => setFormData({...formData, address: e.target.value})}
                  className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                />
              </div>
              
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-2">
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.emergencyName")}</label>
                  <input
                    type="text"
                    value={formData.emergencyContactName || ''}
                    placeholder={t("editor.emergencyNamePlaceholder")}
                    onChange={e => setFormData({...formData, emergencyContactName: e.target.value})}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-500 uppercase tracking-wider mb-1">{t("field.emergencyPhone")}</label>
                  <input 
                    type="tel" 
                    value={formData.emergencyContactPhone || ''}
                    placeholder="+44"
                    onChange={e => setFormData({...formData, emergencyContactPhone: e.target.value})}
                    className="w-full px-4 py-3 rounded-xl border border-gray-200 focus:outline-none focus:border-accent text-sm"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === "services" && (
          <div className="space-y-6">
            <div>
              <h3 className="font-bold">{isBusinessView ? t("editor.servicesTitleTheir") : t("editor.servicesTitleYour")}</h3>
              <p className="text-xs text-gray-500">
                {isBusinessView ? t("editor.servicesHintTheir") : t("editor.servicesHintYour")}
              </p>
            </div>

            {/* FAST PATH: one tap copies a service from the salon's menu.
                Nothing to type, and the price stays editable afterwards. */}
            {menuSuggestions.length > 0 && (
              <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{t("editor.fromMenu")}</p>
                <p className="mt-0.5 text-xs text-gray-500">{t("editor.fromMenuHint")}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {menuSuggestions.map((service) => (
                    <button
                      key={service.id}
                      type="button"
                      onClick={() => addFromMenu(service)}
                      className="flex min-h-11 items-center gap-2 rounded border border-gray-200 bg-white px-4 py-2 text-sm font-semibold transition active:scale-95 btn-hover"
                    >
                      <Plus size={14} className="text-accent-ink" />
                      <span>{service.name}</span>
                      <span className="text-xs font-normal text-gray-500">
                        {formatMoney(Math.round(service.priceMinor), service.currency || currency)} · {service.durationMinutes}{t("editor.minutesAbbrev")}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* ADD YOUR OWN: three fields, stacked on a phone, one row on a
                laptop. inputMode gives phones the right keypad instead of the
                full querty keyboard. */}
            <div className="rounded-2xl border border-gray-100 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-gray-500">{t("editor.addService")}</p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-[1fr_7rem_7rem_auto]">
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleServiceAdd(); } }}
                  placeholder={t("editor.servicePlaceholder")}
                  aria-label={t("editor.serviceNameAria")}
                  className="min-h-11 rounded-xl border border-gray-200 px-4 text-base focus:border-accent focus:outline-none"
                />
                <div className="relative">
                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">£</span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={draft.price}
                    onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleServiceAdd(); } }}
                    placeholder="45"
                    aria-label={t("editor.priceAria")}
                    className="min-h-11 w-full rounded-xl border border-gray-200 pl-8 pr-3 text-base focus:border-accent focus:outline-none"
                  />
                </div>
                <div className="relative">
                  <input
                    type="number"
                    inputMode="numeric"
                    min="5"
                    step="5"
                    value={draft.duration}
                    onChange={(e) => setDraft({ ...draft, duration: e.target.value })}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleServiceAdd(); } }}
                    aria-label={t("editor.durationAria")}
                    className="min-h-11 w-full rounded-xl border border-gray-200 pl-4 pr-10 text-base focus:border-accent focus:outline-none"
                  />
                  <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-gray-500">{t("editor.minutesShort")}</span>
                </div>
                <button
                  type="button"
                  onClick={handleServiceAdd}
                  className="flex min-h-11 items-center justify-center gap-2 rounded-xl bg-black px-6 font-bold text-white transition active:scale-95 btn-hover"
                >
                  <Plus size={16} /> {t("action.add")}
                </button>
              </div>
              {draftError && <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{draftError}</p>}
              {serviceNameError && <p role="alert" className="mt-2 text-xs font-semibold text-red-600">{serviceNameError}</p>}
            </div>
            
            {formData.services.length === 0 ? (
              <div className="rounded-2xl border-2 border-dashed border-gray-200 p-8 text-center">
                <p className="text-sm font-medium text-gray-500">{t("editor.noServicesTitle")}</p>
                <p className="mt-1 text-xs text-gray-500">
                  {isBusinessView ? t("editor.noServicesTheir") : t("editor.noServicesYour")}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-bold uppercase tracking-wide text-gray-500">
                  {t("editor.serviceCount", { count: formData.services.length })}
                </p>
                {formData.services.map((service) => {
                  const isEditing = editingId === service.id;
                  return (
                    <div key={service.id} className="rounded-2xl border border-gray-100 bg-white">
                      {/* Summary row - the whole row is the tap target on a
                          phone, so editing never needs a precise tap. */}
                      <div className="flex items-center gap-3 p-4">
                        <button
                          type="button"
                          onClick={() => setEditingId(isEditing ? null : service.id)}
                          className="flex min-w-0 flex-1 items-center gap-3 text-left"
                          aria-expanded={isEditing}
                        >
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-semibold text-gray-900">{service.name || t("editor.untitledService")}</p>
                            <p className="mt-0.5 text-sm text-gray-500">
                              {formatMoney(Math.round((Number(service.price) || 0) * 100), currency)} · {Number(service.duration) || 0} {t("editor.minutesShort")}
                              {service.category ? ` · ${categoryLabel(service.category)}` : ""}
                            </p>
                          </div>
                          <span className="flex-shrink-0 text-xs font-bold text-accent-ink">
                            {isEditing ? t("editor.done") : t("action.edit")}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setServiceToDelete({ id: service.id, name: service.name || t("editor.serviceFallback") });
                            setDeleteModalOpen(true);
                          }}
                          aria-label={t("editor.removeService", { name: service.name || t("editor.serviceFallback") })}
                          className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl text-gray-500 transition hover:bg-red-50 hover:text-red-600"
                        >
                          <X size={18} />
                        </button>
                      </div>

                      {isEditing && (
                        <div className="grid grid-cols-1 gap-3 border-t border-gray-100 p-4 sm:grid-cols-[1fr_7rem_7rem]">
                          <input
                            type="text"
                            value={service.name || ""}
                            onChange={(e) => handleServiceChange(service.id, "name", e.target.value)}
                            placeholder={t("editor.serviceNamePlaceholder")}
                            aria-label={t("editor.serviceNameAria")}
                            className="min-h-11 rounded-xl border border-gray-200 px-4 text-base focus:border-accent focus:outline-none"
                          />
                          <div className="relative">
                            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-500">£</span>
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0"
                              step="0.01"
                              value={service.price ?? ""}
                              onChange={(e) => handleServiceChange(service.id, "price", parseFloat(e.target.value) || 0)}
                              aria-label={t("editor.priceAria")}
                              className="min-h-11 w-full rounded-xl border border-gray-200 pl-8 pr-3 text-base focus:border-accent focus:outline-none"
                            />
                          </div>
                          <div className="relative">
                            <input
                              type="number"
                              inputMode="numeric"
                              min="5"
                              step="5"
                              value={service.duration ?? ""}
                              onChange={(e) => handleServiceChange(service.id, "duration", parseInt(e.target.value) || 0)}
                              aria-label={t("editor.durationAria")}
                              className="min-h-11 w-full rounded-xl border border-gray-200 pl-4 pr-10 text-base focus:border-accent focus:outline-none"
                            />
                            <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-xs text-gray-500">{t("editor.minutesShort")}</span>
                          </div>
                          <select
                            value={globalCategories.includes(service.category || "") ? service.category : ""}
                            onChange={(e) => handleServiceChange(service.id, "category", e.target.value)}
                            aria-label={t("editor.categoryAria")}
                            className="min-h-11 rounded-xl border border-gray-200 bg-white px-4 text-base focus:border-accent focus:outline-none sm:col-span-3"
                          >
                            <option value="">{t("editor.categoryOptional")}</option>
                            {globalCategories.map((cat) => (
                              <option key={cat} value={cat}>{categoryLabel(cat)}</option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === "hours" && (
          <div className="space-y-6">
            <div>
              <h3 className="font-bold flex items-center gap-2"><Clock size={18} className="text-accent-ink"/> {t("editor.workingHours")}</h3>
              <p className="text-xs text-gray-500">{t("editor.hoursHint")}</p>
            </div>

            {/* "Same as business hours" follows the business's opening hours,
                including later changes; off = these are their own (QA H1). */}
            <label className="flex min-h-11 items-start gap-3 rounded-xl border border-gray-200 bg-white p-3 text-sm">
              <input
                type="checkbox"
                checked={followsBusiness}
                onChange={(e) => setFormData({ ...formData, hoursMode: e.target.checked ? "business" : "custom" })}
                className="mt-0.5 h-5 w-5 rounded text-accent-ink focus:ring-accent"
              />
              <span>
                <span className="block font-semibold text-gray-800">{t("editor.sameAsBusiness")}</span>
                <span className="block text-xs text-gray-500">{t("editor.sameAsBusinessHint")}</span>
              </span>
            </label>

            {!followsBusiness && (
            <div className="space-y-3">
              {formData.hours.map(h => {
                // h.day is the STORED English weekday the availability engine
                // matches on - only the label is translated.
                const dayKey = dayLabelKey(h.day);
                return (
                <div key={h.day} className={`flex flex-wrap items-center gap-x-4 gap-y-2 p-3 bg-gray-50 rounded-xl border ${badHourDays.has(h.day) ? "border-red-300" : "border-gray-100"}`}>
                  <div className="w-28 font-semibold text-sm text-gray-700">{dayKey ? t(dayKey) : h.day}</div>

                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      id={`working-${h.day}`}
                      checked={h.isWorking}
                      onChange={e => handleHourChange(h.day, 'isWorking', e.target.checked)}
                      className="w-4 h-4 text-accent-ink rounded focus:ring-accent"
                    />
                    <label htmlFor={`working-${h.day}`} className="text-xs text-gray-500 font-medium cursor-pointer">{t("editor.working")}</label>
                  </div>

                  {h.isWorking ? (
                    <div className="flex items-center gap-2 ml-auto">
                      <input 
                        type="time" 
                        value={h.open || ''}
                        onChange={e => handleHourChange(h.day, 'open', e.target.value)}
                        className="px-2 py-1.5 rounded-md border border-gray-200 text-xs focus:outline-none focus:border-accent bg-white"
                      />
                      <span className="text-gray-500 text-xs">{t("editor.to")}</span>
                      <input 
                        type="time" 
                        value={h.close || ''}
                        onChange={e => handleHourChange(h.day, 'close', e.target.value)}
                        className="px-2 py-1.5 rounded-md border border-gray-200 text-xs focus:outline-none focus:border-accent bg-white"
                      />
                    </div>
                  ) : (
                    <div className="ml-auto text-xs font-semibold text-gray-500 uppercase tracking-widest px-4">
                      {t("editor.off")}
                    </div>
                  )}
                  {badHourDays.has(h.day) && <p role="alert" className="basis-full text-xs font-semibold text-red-600">{t("editor.hoursInvalidDay")}</p>}
                </div>
                );
              })}
            </div>
            )}
            {hoursError && <p role="alert" className="text-sm font-semibold text-red-600">{hoursError}</p>}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t border-gray-100 bg-gray-50 flex justify-end">
        <button 
          onClick={save}
          className="bg-rose text-white px-6 py-2.5 rounded-xl font-bold transition flex items-center gap-2 text-sm shadow-md btn-hover"
        >
          <Save size={16}/> {t("editor.saveChanges")}
        </button>
      </div>
      
      <DeleteConfirmationModal
        isOpen={deleteModalOpen}
        itemName={serviceToDelete?.name || ""}
        onConfirm={() => {
          if (serviceToDelete) {
            handleServiceRemove(serviceToDelete.id);
            setDeleteModalOpen(false);
            setServiceToDelete(null);
          }
        }}
        onCancel={() => {
          setDeleteModalOpen(false);
          setServiceToDelete(null);
        }}
      />
    </div>
  );
}
