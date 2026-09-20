// "Set up your test" screen, ported from the prototype's renderSetup.
// Bank switching and bank rename/delete live here (not on the library
// card) per PRD §4.2/§4.3. All config is local state owned by the parent
// TestFlow — this component is just the form for it.
//
// Styled from screen 1c of design-con-bo.html. Native radios and checkboxes
// are kept rather than rebuilt as custom controls: they come with keyboard
// and screen-reader behaviour that a div cannot be talked into, and
// accent-color tints them to the palette for free.
"use client";

import { useTransition } from "react";
import { deleteBank, renameBank } from "@/app/actions";
import type { Bank } from "@/lib/types";
import type { SetupConfig } from "@/lib/test-session";
import { btnDanger, btnGhost, btnPrimary, card, display, selectField } from "@/components/ui/kit";

const TIMER_PRESETS = [15, 30, 45, 60, 90];

export function SetupView({
  subjectName,
  banks,
  bankId,
  onBankChange,
  onBankRenamed,
  onBankDeleted,
  config,
  onConfigChange,
  onCancel,
  onStart,
  starting,
}: {
  subjectName: string;
  banks: Bank[];
  bankId: string;
  onBankChange: (id: string) => void;
  onBankRenamed: (id: string, name: string) => void;
  onBankDeleted: (id: string) => void;
  config: SetupConfig;
  onConfigChange: (config: SetupConfig) => void;
  onCancel: () => void;
  onStart: () => void;
  starting: boolean;
}) {
  const [isPending, startTransition] = useTransition();
  const bank = banks.find((b) => b.id === bankId);
  if (!bank) return null;

  function set<K extends keyof SetupConfig>(key: K, value: SetupConfig[K]) {
    onConfigChange({ ...config, [key]: value });
  }

  function handleRename() {
    const name = window.prompt("Rename bank", bank!.name);
    if (!name || !name.trim() || name.trim() === bank!.name) return;
    const trimmed = name.trim();
    startTransition(async () => {
      try {
        await renameBank(bank!.id, trimmed);
        onBankRenamed(bank!.id, trimmed);
      } catch (e) {
        window.alert(e instanceof Error ? e.message : "Rename failed.");
      }
    });
  }

  function handleDelete() {
    const confirmed = window.confirm(
      `Delete bank "${bank!.name}"? This removes ${bank!.question_count} questions — this can't be undone.`,
    );
    if (!confirmed) return;
    startTransition(async () => {
      try {
        await deleteBank(bank!.id);
        onBankDeleted(bank!.id);
      } catch (e) {
        window.alert(e instanceof Error ? e.message : "Delete failed.");
      }
    });
  }

  return (
    <main className="mx-auto w-full max-w-2xl flex-1 p-4 sm:p-6">
      <div className={`${card} p-5 sm:p-6`}>
        <section className="mb-5">
          <h3 className={`${display} mb-2 text-base`}>Bank</h3>
          <div className="flex flex-wrap items-center gap-2">
            <span className={`${display} text-lg`}>{subjectName}</span>
            {banks.length > 1 ? (
              <select
                className={`${selectField} w-auto py-1.5`}
                value={bankId}
                onChange={(e) => onBankChange(e.target.value)}
              >
                {banks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} · {b.question_count} Q
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-sm text-ink-soft">{bank.name}</span>
            )}
            <span className="text-sm text-ink-faint">{bank.question_count} questions</span>
          </div>
          <div className="mt-2 flex gap-2">
            <button
              onClick={handleRename}
              disabled={isPending}
              className={`${btnGhost} px-3 py-1 text-xs`}
            >
              Rename bank
            </button>
            <button
              onClick={handleDelete}
              disabled={isPending}
              className={`${btnDanger} px-3 py-1 text-xs`}
            >
              Delete bank
            </button>
          </div>
        </section>

        <section className="mb-5">
          <h3 className={`${display} mb-2 text-base`}>Question count</h3>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              className="h-4 w-4 accent-[var(--pink)]"
              name="count-mode"
              checked={config.countMode === "all"}
              onChange={() => set("countMode", "all")}
            />
            All {bank.question_count} questions
          </label>
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input
              type="radio"
              className="h-4 w-4 accent-[var(--pink)]"
              name="count-mode"
              checked={config.countMode === "custom"}
              onChange={() => set("countMode", "custom")}
            />
            Random subset of
            <input
              type="number"
              min={1}
              max={bank.question_count}
              value={config.customCount}
              onChange={(e) =>
                set(
                  "customCount",
                  Math.max(1, Math.min(bank.question_count, +e.target.value || 1)),
                )
              }
              className="w-20 rounded-full border-2 border-ink bg-surface px-3 py-1 text-sm"
            />
          </label>
        </section>

        <section className="mb-5">
          <h3 className={`${display} mb-2 text-base`}>Shuffle</h3>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--pink)]"
              checked={config.shuffleQuestions}
              onChange={(e) => set("shuffleQuestions", e.target.checked)}
            />
            Randomize question order
          </label>
          <label className="mt-1 flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--pink)]"
              checked={config.shuffleOptions}
              onChange={(e) => set("shuffleOptions", e.target.checked)}
            />
            Randomize option order
          </label>
        </section>

        <section className="mb-5">
          <label className={`${display} flex items-center gap-2 text-base`}>
            <input
              type="checkbox"
              className="h-4 w-4 accent-[var(--pink)]"
              checked={config.timerOn}
              onChange={(e) => set("timerOn", e.target.checked)}
            />
            Timer
          </label>
          {config.timerOn && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {TIMER_PRESETS.map((m) => (
                <button
                  key={m}
                  onClick={() => set("timerMinutes", m)}
                  className={`rounded-full border-2 border-ink px-3.5 py-1 text-xs font-semibold transition-colors ${
                    config.timerMinutes === m
                      ? "bg-ink text-paper"
                      : "bg-surface hover:bg-surface-sunken"
                  }`}
                >
                  {m} min
                </button>
              ))}
              <input
                type="number"
                min={1}
                max={300}
                value={config.timerMinutes}
                onChange={(e) => set("timerMinutes", Math.max(1, +e.target.value || 1))}
                className="w-20 rounded-full border-2 border-ink bg-surface px-3 py-1 text-sm"
              />
              <span className="text-xs text-ink-faint">minutes</span>
            </div>
          )}
        </section>

        <section className="mb-5">
          <h3 className={`${display} mb-2 text-base`}>Pass threshold</h3>
          <div className="flex items-center gap-2 text-sm">
            <input
              type="number"
              min={0}
              max={100}
              value={config.passThreshold}
              onChange={(e) =>
                set("passThreshold", Math.max(0, Math.min(100, +e.target.value || 0)))
              }
              className="w-20 rounded-full border-2 border-ink bg-surface px-3 py-1 text-sm"
            />
            % correct to pass
          </div>
        </section>

        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className={`${btnGhost} text-sm`}>
            Cancel
          </button>
          <button
            onClick={onStart}
            disabled={starting}
            className={`${btnPrimary} text-sm`}
          >
            {starting ? "Loading…" : "Start test"}
          </button>
        </div>
      </div>
    </main>
  );
}
