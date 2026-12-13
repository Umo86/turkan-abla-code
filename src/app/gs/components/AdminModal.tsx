"use client";

import React from "react";
import { X } from "lucide-react";

import { useT } from "@/context/LocaleContext";
import { commonMessages } from "@/lib/i18n/messages/common";

interface AdminModalProps {
  isOpen: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

export default function AdminModal({ isOpen, title, onClose, children }: AdminModalProps) {
  // `title` arrives already translated from the tab that opened the modal.
  const t = useT(commonMessages);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
      <div className="bg-white rounded-2xl w-full max-w-lg overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col">
        <div className="p-6 border-b border-gray-100 flex justify-between items-start">
          <h3 className="text-lg font-bold text-gray-900">{title}</h3>
          <button onClick={onClose} aria-label={t("action.close")} className="text-gray-500 hover:text-gray-600 transition">
            <X size={20} />
          </button>
        </div>

        <div className="p-6 space-y-4 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
