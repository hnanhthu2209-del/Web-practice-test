// Shared "type a name, confirm or cancel" control — used for both "Add
// term" and "+ Add subject" in library-view.tsx, which differ only in
// label and which Server Action they call on submit.
"use client";

import { useState } from "react";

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
        className="min-w-0 flex-1 rounded border border-zinc-300 px-2 py-1 text-sm"
        placeholder={placeholder}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") submit();
          else if (e.key === "Escape") onCancel();
        }}
      />
      <button
        onClick={submit}
        className="rounded bg-black px-3 py-1 text-sm font-medium text-white"
      >
        {confirmLabel}
      </button>
      <button
        onClick={onCancel}
        className="rounded border border-zinc-300 px-3 py-1 text-sm"
      >
        Cancel
      </button>
    </div>
  );
}
