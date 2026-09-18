// Shared "type a name, confirm or cancel" control — used for both "Add
// term" and "+ Add subject" in library-view.tsx, which differ only in
// label and which Server Action they call on submit.
"use client";

import { useState } from "react";
import { btnGhost, btnPrimary, field } from "@/components/ui/kit";

export function InlineAddForm({
  placeholder,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  placeholder: string;
  confirmLabel: string;
  onConfirm: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState("");

  function submit() {
    if (!value.trim()) return;
    onConfirm(value);
  }

  return (
    <div className="flex flex-wrap gap-2">
      <input
        autoFocus
        className={`${field} min-w-0 flex-1`}
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          else if (e.key === "Escape") onCancel();
        }}
      />
      <button onClick={submit} className={`${btnPrimary} px-4 py-1.5 text-sm`}>
        {confirmLabel}
      </button>
      <button onClick={onCancel} className={`${btnGhost} px-3.5 py-1.5 text-sm`}>
        Cancel
      </button>
    </div>
  );
}
