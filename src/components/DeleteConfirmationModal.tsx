"use client";

import React, { useState } from "react";
import { AlertTriangle, X } from "lucide-react";

import { useT } from "@/context/LocaleContext";
import { mergeMessages } from "@/lib/i18n/t";
import { commonMessages } from "@/lib/i18n/messages/common";
import { customerMessages } from "@/lib/i18n/messages/customer";

const messages = mergeMessages(commonMessages, customerMessages);

/**
 * The word typed to confirm comes from the dictionary ("delete" / "sil"). The
 * English word is always accepted too, so nobody is stuck if they type it.
 */
const FALLBACK_CONFIRM_WORD = "delete";

/** Lower-cases without a Turkish locale: "SİL" lower-cases to "si\u0307l", so drop the dot. */
function normaliseConfirm(value: string): string {
  return value.trim().toLowerCase().replace(/\u0307/g, "");
}

interface DeleteConfirmationModalProps {
  isOpen: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  itemName: string;
}

export default function DeleteConfirmationModal({ isOpen, onConfirm, onCancel, itemName }: DeleteConfirmationModalProps) {
  const [inputValue, setInputValue] = useState("");
  const t = useT(messages);
  const confirmWord = t("delete.word");
  const confirmed = [normaliseConfirm(confirmWord), FALLBACK_CONFIRM_WORD].includes(normaliseConfirm(inputValue));

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl w-full max-w-md overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
        <div className="p-6 border-b border-red-100 bg-red-50 flex justify-between items-start">
          <div className="flex gap-3 items-center">
            <div className="w-10 h-10 bg-red-100 text-red-600 rounded-full flex items-center justify-center flex-shrink-0">
              <AlertTriangle size={20} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-red-900">{t("delete.title")}</h3>
              <p className="text-sm text-red-700 mt-1">{t("delete.cannotUndo")}</p>
            </div>
          </div>
          <button onClick={() => {
            setInputValue("");
            onCancel();
          }} className="text-red-400 hover:text-red-600 transition">
            <X size={20} />
          </button>
        </div>
        
        <div className="p-6 space-y-4">
          <p className="text-gray-700 text-sm">
            {t("delete.aboutLead")} <span className="font-bold text-gray-900">{itemName}</span>
            {t("delete.aboutTail")}
          </p>
          <p className="text-gray-600 text-sm">
            {t("delete.confirmLead")} <strong>{confirmWord}</strong> {t("delete.confirmTail")}
          </p>

          <input
            type="text"
            placeholder={t("delete.placeholder")}
            value={inputValue || ''}
            onChange={(e) => setInputValue(e.target.value)}
            className="w-full px-4 py-3 border border-gray-300 rounded-xl focus:border-red-500 focus:ring-1 focus:ring-red-500 transition outline-none"
          />
          
          <div className="flex gap-3 pt-4">
            <button 
              onClick={() => {
                setInputValue("");
                onCancel();
              }}
              className="flex-1 py-3 bg-gray-100 text-gray-700 font-semibold rounded-xl transition btn-hover"
            >
              {t("action.cancel")}
            </button>
            <button
              onClick={() => {
                if (confirmed) {
                  onConfirm();
                  setInputValue("");
                }
              }}
              disabled={!confirmed}
              className="flex-1 py-3 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {t("delete.confirm")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
