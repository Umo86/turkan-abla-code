"use client";

import { useEffect, useState } from "react";

/**
 * r43: the sticky contents list beside a long document (terms, privacy).
 * Desktop only; it reads the section headings StaticPage's <Section> gives
 * an id, so the list can never drift from the text.
 */
export default function DocToc({ label }: { label: string }) {
  const [items, setItems] = useState<{ id: string; text: string }[]>([]);

  useEffect(() => {
    const headings = [...document.querySelectorAll<HTMLHeadingElement>("[data-doc] h2[id]")];
    // Reading the DOM once after mount: the headings are server-rendered.
    setItems(headings.map((h) => ({ id: h.id, text: h.textContent || "" })));
  }, []);

  if (items.length < 3) return <div className="hidden lg:block" aria-hidden="true" />;
  return (
    <nav aria-label={label} className="hidden lg:block">
      <div className="sticky top-[104px] max-h-[calc(100vh-128px)] overflow-y-auto pr-2">
        <p className="mb-3 font-inter text-xs font-medium uppercase tracking-[0.24em] text-gray-500">{label}</p>
        <ol className="border-l border-black/[.08]">
          {items.map((item) => (
            <li key={item.id}>
              <a href={`#${item.id}`} className="-ml-px flex min-h-[36px] items-center border-l border-transparent py-1.5 pl-4 text-sm leading-snug text-gray-600 hover:border-ink hover:text-ink">
                {item.text}
              </a>
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}
