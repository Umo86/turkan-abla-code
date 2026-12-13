"use client";

import { useId, useState } from "react";
import { Check, Upload } from "lucide-react";
import { useT } from "@/context/LocaleContext";
import { profilesMessages } from "@/lib/i18n/messages/profiles";
import { downscaleImage } from "@/lib/imageResize";
import Monogram from "@/components/Monogram";
import { NO_AVATAR, PRESET_AVATARS, isNoAvatar, isUploadedAvatar, presetAvatar } from "@/lib/avatars";

/**
 * The picture picker for customers and staff (r44): an uploaded photo -
 * resized in the browser to a 512px JPEG before it is ever sent
 * (src/lib/avatars.ts caps it on the server too) - or, for people who do not
 * want to upload one, exactly three ready-made pictures: Man, Woman and the
 * Turkan Abla logo.
 *
 * Nothing chosen shows the person's initials everywhere (components/Monogram);
 * "Use my initials instead" goes back to that. A legacy value (one of the old
 * illustrations) shows the preset it now renders as selected.
 *
 * Each preset is a real button with aria-pressed, a visible label and an
 * 88px round target; the selected one gets the gold ring and a tick. A photo
 * she uploaded stays offered after she picks a preset, so she can go back.
 */
export default function AvatarPicker({
  value,
  onChange,
  onError,
  personName = "",
}: {
  value: string;
  onChange: (value: string) => void;
  /** A translated message for a photo that is too big or unreadable ("" clears it). */
  onError?: (message: string) => void;
  /** The person's name, for the initials preview when nothing is chosen. */
  personName?: string;
}) {
  const t = useT(profilesMessages);
  const helpId = useId();
  // The uploaded photo, remembered while she tries the presets.
  const isOwnPhoto = (candidate: string) => isUploadedAvatar(candidate) || (!isNoAvatar(candidate) && !presetAvatar(candidate));
  const [uploaded, setUploaded] = useState(() => (isOwnPhoto(value) ? value : ""));
  // The saved picture often arrives after the first render (the profile
  // loads): adopt it then, without an effect.
  const [seen, setSeen] = useState(value);
  if (seen !== value) {
    setSeen(value);
    if (isOwnPhoto(value)) setUploaded(value);
  }
  const selectedSlot = presetAvatar(value)?.id ?? null;
  const noneSelected = isNoAvatar(value);
  const uploadedSelected = Boolean(uploaded) && value === uploaded;

  const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { onError?.(t("avatar.tooLarge")); return; }
    void downscaleImage(file, 512)
      .then((dataUrl) => { setUploaded(dataUrl); onChange(dataUrl); onError?.(""); })
      .catch(() => onError?.(t("avatar.unreadable")));
  };

  // Selected: the 3px gold ring (the one accent), offset from the picture.
  const disc = (selected: boolean) =>
    `relative block overflow-hidden rounded-full bg-black ring-offset-2 ring-offset-white transition-shadow motion-reduce:transition-none ${
      selected ? "ring-[3px] ring-accent" : "ring-1 ring-black/10 group-hover:ring-2 group-hover:ring-black/40"
    }`;
  const tick = (selected: boolean) =>
    selected ? (
      <span aria-hidden="true" className="absolute -bottom-1 -right-1 flex h-7 w-7 items-center justify-center rounded-full bg-ink text-accent ring-2 ring-white">
        <Check size={16} strokeWidth={3} />
      </span>
    ) : null;

  return (
    <fieldset className="min-w-0 space-y-4" data-avatar-picker aria-describedby={helpId}>
      <legend className="text-sm font-semibold text-gray-900">{t("avatar.legend")}</legend>
      <p id={helpId} className="-mt-2 text-sm text-gray-600">{t("avatar.help")}</p>

      <div className="flex flex-wrap items-center gap-3">
        {/* What shows now when nothing is chosen, or her own photo. */}
        {uploaded ? (
          <button type="button" onClick={() => onChange(uploaded)} aria-pressed={uploadedSelected} aria-label={t("avatar.yourPhoto")} title={t("avatar.yourPhoto")} className="group relative shrink-0 rounded-full">
            <span className={`${disc(uploadedSelected)} h-14 w-14`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a data: URL */}
              <img src={uploaded} alt="" className="h-full w-full object-cover" />
            </span>
            {tick(uploadedSelected)}
          </button>
        ) : noneSelected ? (
          <Monogram name={personName || "T"} size={56} />
        ) : null}
        <label className="btn-outline cursor-pointer focus-within:ring-2 focus-within:ring-ink focus-within:ring-offset-2">
          <Upload size={16} aria-hidden="true" />
          <span>{uploaded ? t("avatar.change") : t("avatar.upload")}</span>
          {/* sr-only, not hidden: display:none takes the picker out of the tab order. */}
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onFile} className="sr-only" />
        </label>
      </div>

      <div className="grid max-w-sm grid-cols-3 gap-2 sm:gap-4" data-avatar-presets>
        {PRESET_AVATARS.map((avatar) => {
          const selected = selectedSlot === avatar.id && !uploadedSelected;
          return (
            <button
              key={avatar.id}
              type="button"
              onClick={() => onChange(avatar.src)}
              aria-pressed={selected}
              data-avatar-slot={avatar.id}
              className="group flex min-w-0 flex-col items-center gap-2 rounded-lg px-1 py-2"
            >
              <span className="relative block">
                <span className={`${disc(selected)} h-[88px] w-[88px]`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- three small static files at a fixed size */}
                  <img src={avatar.src} alt="" width={88} height={88} className={`h-full w-full ${avatar.id === "logo" ? "object-contain" : "object-cover"}`} />
                </span>
                {tick(selected)}
              </span>
              <span className={`text-center text-sm leading-tight ${selected ? "font-semibold text-ink" : "text-gray-700"}`}>{t(`avatar.slot.${avatar.id}`)}</span>
            </button>
          );
        })}
      </div>

      {!noneSelected && (
        <button type="button" onClick={() => onChange(NO_AVATAR)} className="btn-link text-sm text-gray-700">
          {t("avatar.none")}
        </button>
      )}
    </fieldset>
  );
}
