import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import {
  ArrowPathIcon,
  CalendarDaysIcon,
  CheckCircleIcon,
  HeartIcon,
  MinusIcon,
  PlusIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import { HeartIcon as HeartIconSolid } from "@heroicons/react/24/solid";
import type { Entry } from "../cloud/libraryClient";
import type { EditableListEntry, MediaType } from "../types/domain";
import { getListStatusLabel, LIST_STATUS_ORDER } from "../utils/mediaFormatting";
import { Tooltip } from "./ui/Tooltip";

type EditableMediaListEntry = EditableListEntry & {
  manga_id?: number;
  volume_progress?: number;
  is_rereading?: number | boolean;
  cloud_pending?: boolean;
  cloud_conflict?: string | null;
  cloud_current?: Entry | null;
  cloud_action?: "upsert" | "delete" | null;
};

type ListEntryModalProps = {
  animeId: number;
  mediaType?: MediaType;
  isOpen: boolean;
  entry: EditableMediaListEntry | null;
  title?: string;
  totalEpisodes?: number | null;
  totalVolumes?: number | null;
  onClose: () => void;
  onSaved: (entry: EditableMediaListEntry, message?: string) => void;
  onRemoved: (message?: string) => void;
};

let openListEntryModalCount = 0;

function updateModalOpenClass(delta: 1 | -1) {
  openListEntryModalCount = Math.max(0, openListEntryModalCount + delta);
  document.body.classList.toggle("modal-open", openListEntryModalCount > 0);
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

function dateFromInputValue(value: string) {
  if (!value) return new Date();

  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) {
    return new Date();
  }

  return new Date(year, month - 1, day);
}

function toDateInputValue(value: unknown) {
  if (!value) return "";

  const text = String(value);

  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return text;
  }

  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function clampScore(value: number) {
  return Math.min(10, Math.max(0, Math.round(value * 10) / 10));
}

function normalizeScoreInput(value: string) {
  const trimmed = value.trim();

  if (!trimmed || trimmed === "-") {
    return "";
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? String(clampScore(parsed)) : "";
}

export function ListEntryModal({
  animeId,
  mediaType = "ANIME",
  isOpen,
  entry,
  title,
  totalEpisodes,
  totalVolumes,
  onClose,
  onSaved,
  onRemoved,
}: ListEntryModalProps) {
  const [status, setStatus] = useState("planned");
  const [isFavorite, setIsFavorite] = useState(false);
  const [progress, setProgress] = useState(0);
  const [volumeProgress, setVolumeProgress] = useState(0);
  const [score, setScore] = useState("");
  const [notes, setNotes] = useState("");
  const [startedAt, setStartedAt] = useState("");
  const [completedAt, setCompletedAt] = useState("");
  const [isRewatching, setIsRewatching] = useState(false);
  const [activeRewatchStartedAt, setActiveRewatchStartedAt] = useState<string | null>(null);
  const [repeatCount, setRepeatCount] = useState(0);
  const [openDatePicker, setOpenDatePicker] = useState<"startedAt" | "completedAt" | null>(
    null
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [resolvingConflict, setResolvingConflict] = useState(false);
  const [review, setReview] = useState<EditableMediaListEntry | null>();
  const displayedEntry = review === undefined ? entry : review;
  const conflict = displayedEntry?.cloud_conflict ? displayedEntry : null;
  const conflictPanel = useRef<HTMLElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const hasConflict = Boolean(conflict);

  useEffect(() => {
    if (isOpen && hasConflict) conflictPanel.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen, hasConflict]);

  useEffect(() => {
    if (!isOpen) {
      setReview(undefined);
      setOpenDatePicker(null);
      return;
    }
    updateModalOpenClass(1);

    return () => updateModalOpenClass(-1);
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    setStatus(entry?.status ?? "planned");
    setIsFavorite(Boolean(entry?.is_favorite));
    setProgress(entry?.progress ?? 0);
    setVolumeProgress(entry?.volume_progress ?? 0);
    setScore(entry?.score != null ? String(entry.score) : "");
    setNotes(entry?.notes ?? "");
    setStartedAt(toDateInputValue(entry?.started_at));
    setCompletedAt(toDateInputValue(entry?.completed_at));
    setIsRewatching(Boolean(mediaType === "MANGA" ? entry?.is_rereading : entry?.is_rewatching));
    setActiveRewatchStartedAt(entry?.active_rewatch_started_at ?? null);
    setRepeatCount(Math.max(0, Number(entry?.repeat_count ?? 0)));
    setMessage(null);
  }, [isOpen, entry, mediaType]);

  if (!isOpen) return null;

  const clampedProgress =
    totalEpisodes && totalEpisodes > 0
      ? Math.max(0, Math.min(progress, totalEpisodes))
      : Math.max(0, progress);
  const clampedVolumeProgress =
    totalVolumes && totalVolumes > 0
      ? Math.max(0, Math.min(volumeProgress, totalVolumes))
      : Math.max(0, volumeProgress);
  const isManga = mediaType === "MANGA";
  const preserveOriginalDates = !isManga && (isRewatching || entry?.is_rewatching || entry?.rewatch_completed_at);

  const finishingActiveRewatch = isRewatching && status === "completed";
  const rewatchActive = isRewatching && !finishingActiveRewatch;
  const repeatIncrement = Number(finishingActiveRewatch);
  const rewatchStart = isRewatching ? activeRewatchStartedAt : entry?.rewatch_started_at;
  const rewatchEnd = finishingActiveRewatch ? todayDate() : rewatchActive ? null : entry?.rewatch_completed_at;

  const progressPercent =
    totalEpisodes && totalEpisodes > 0
      ? Math.round((clampedProgress / totalEpisodes) * 100)
      : null;
  const normalizedScore = normalizeScoreInput(score);
  const scoreSliderValue = normalizedScore === "" ? 0 : Number(normalizedScore);
  const scoreLabel = normalizedScore === "" ? "Not rated" : `${normalizedScore} / 10`;

  const markCompleted = () => {
    setStatus("completed");

    if (totalEpisodes && totalEpisodes > 0) {
      setProgress(totalEpisodes);
    }
    if (isManga && totalVolumes && totalVolumes > 0) {
      setVolumeProgress(totalVolumes);
    }

    if (!preserveOriginalDates) {
      setStartedAt((current) => current || todayDate());
      setCompletedAt((current) => current || todayDate());
    }
  };

  const startRewatch = () => {
    setIsRewatching(true);
    setStatus("watching");
    setProgress(0);
    if (isManga) {
      setVolumeProgress(0);
      setStartedAt(todayDate());
      setCompletedAt("");
    } else {
      setActiveRewatchStartedAt(todayDate());
    }
  };

  const stopRewatch = () => {
    setIsRewatching(false);
    setActiveRewatchStartedAt(null);
  };

  async function handleSave() {
    if (busy) return;

    try {
      setBusy(true);
      setMessage(null);

      const finalProgress =
        status === "completed" && totalEpisodes && totalEpisodes > 0
          ? totalEpisodes
          : clampedProgress;

      const data = {
        status,
        isFavorite,
        progress: finalProgress,
        volumeProgress: clampedVolumeProgress,
        score: normalizedScore === "" ? null : Number(normalizedScore),
        notes: notes.trim() || null,
        startedAt: startedAt || null,
        completedAt: completedAt || null,
        isRewatching: rewatchActive,
        isRereading: rewatchActive,
        repeatCount: repeatCount + repeatIncrement,
        ...(!isManga && {
          activeRewatchStartedAt: rewatchActive ? activeRewatchStartedAt : null,
          ...(finishingActiveRewatch && {
            rewatchStartedAt: rewatchStart ?? null,
            rewatchCompletedAt: rewatchEnd ?? null,
          }),
        }),
      };
      const result = isManga
        ? await window.api.saveMyMangaListEntry(animeId, data)
        : await window.api.saveMyListEntry(animeId, data);

      if (!result.ok || !result.entry) {
        if (!result.ok && result.entry) setReview(result.entry);
        setMessage(result.message);
        return;
      }

      setMessage(result.message);
      onSaved(result.entry, result.message);
      onClose();
    } catch (error) {
      console.error(error);
      setMessage("Failed to save changes.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRemove() {
    if (busy) return;

    try {
      setBusy(true);
      setMessage(null);

      const result = isManga
        ? await window.api.removeMyMangaListEntry(animeId)
        : await window.api.removeMyListEntry(animeId);

      if (!result.ok) {
        if (result.entry) setReview(result.entry);
        setMessage(result.message);
        return;
      }

      onRemoved(result.message);
      onClose();
    } catch (error) {
      console.error(error);
      setMessage("Failed to remove entry.");
    } finally {
      setBusy(false);
    }
  }

  async function resolveConflict(choice: "cloud" | "device") {
    if (resolvingConflict) return;
    try {
      setResolvingConflict(true);
      setMessage(null);
      const result = isManga
        ? await window.api.resolveMyMangaListConflict(animeId, choice)
        : await window.api.resolveMyListConflict(animeId, choice);
      if (!result.ok) {
        if (result.entry) setReview(result.entry);
        setMessage(result.message);
        return;
      }
      const resolved: EditableMediaListEntry | null | undefined = result.entry;
      if (review && resolved) {
        setReview(resolved);
        setMessage(resolved.cloud_pending ? result.message : `${result.message} Review your current changes, then save again.`);
        return;
      }
      if (result.entry) onSaved(result.entry, result.message);
      else onRemoved(result.message);
      onClose();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Failed to resolve the cloud conflict.");
    } finally { setResolvingConflict(false); }
  }

  function chooseStatus(nextStatus: string) {
    if (nextStatus === "watching" && !preserveOriginalDates) {
      setStartedAt((current) => current || todayDate());
    }

    if (nextStatus === "completed") {
      markCompleted();
      return;
    }

    if (!preserveOriginalDates) {
      setCompletedAt("");
    }

    setStatus(nextStatus);
  }

  function updateProgress(nextProgress: number) {
    const nextValue =
      totalEpisodes && totalEpisodes > 0
        ? Math.max(0, Math.min(nextProgress, totalEpisodes))
        : Math.max(0, nextProgress);

    setProgress(nextValue);

    if (totalEpisodes && totalEpisodes > 0 && nextValue >= totalEpisodes) {
      markCompleted();
    } else if (finishingActiveRewatch && totalEpisodes && totalEpisodes > 0) {
      setStatus("watching");
    } else if (status === "planned" && nextValue > 0) {
      setStatus("watching");
      if (!preserveOriginalDates) setStartedAt((current) => current || todayDate());
    }
  }

  function updateScoreFromInput(value: string) {
    const trimmed = value.trim();

    if (!trimmed || trimmed === "-") {
      setScore("");
      return;
    }

    if (!/^\d{0,2}(?:\.\d?)?$/.test(trimmed)) {
      return;
    }

    const parsed = Number(trimmed);

    if (!Number.isFinite(parsed) || parsed > 10) {
      return;
    }

    setScore(trimmed);
  }

  function updateScoreFromSlider(value: string) {
    setScore(String(clampScore(Number(value))));
  }

  return (
    <div className="absolute inset-0 z-80 flex items-center justify-center bg-black/82 p-2 sm:px-6 sm:py-4">
      <div ref={editorRef} className="relative flex max-h-[calc(100dvh-16px)] w-full max-w-3xl flex-col rounded-3xl border border-white/10 bg-[#111111]/95 p-3 shadow-2xl sm:max-h-[calc(100dvh-32px)] sm:p-5">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <p className="text-xs uppercase tracking-[0.25em] text-white/35">
              List Entry
            </p>
            <h2 className="mt-2 text-2xl font-semibold text-white">
              Edit list entry
            </h2>
            {title && <p className="mt-2 text-sm text-white/55">{title}</p>}
          </div>

          <Tooltip content="Close">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-xl p-2 text-white/55 transition hover:bg-white/10 hover:text-white"
          >
            <XMarkIcon className="h-5 w-5" />
          </button>
          </Tooltip>
        </div>

        <div className="scroll-container -mr-2 flex min-h-0 flex-1 flex-col space-y-4 overflow-x-hidden overflow-y-auto pr-2 sm:-mr-4 sm:pr-4">
          {conflict && (
            <section ref={conflictPanel} className="rounded-2xl border border-amber-300/25 bg-amber-300/10 p-4" role="alert">
              <p className="font-semibold text-amber-50">An earlier Atlas edit needs review</p>
              <p className="mt-2 text-sm leading-6 text-amber-50/70">Choose which version to keep for this title.</p>
              <dl className="mt-3 grid gap-2 text-sm text-amber-50/85 sm:grid-cols-2">
                <div>
                  <dt className="font-semibold">Queued edit</dt>
                  <dd>{conflict.cloud_action === "delete" ? "Remove this title" : `${getListStatusLabel(conflict.status, mediaType)} · Progress ${conflict.progress ?? 0} · Score ${conflict.score ?? "Unrated"}`}</dd>
                </div>
                <div>
                  <dt className="font-semibold">Cloud version</dt>
                  <dd>{conflict.cloud_current === undefined ? "Current values unavailable"
                    : !conflict.cloud_current || conflict.cloud_current.deleted ? "Title is absent from the cloud list"
                    : `${getListStatusLabel(conflict.cloud_current.status, mediaType)} · Progress ${conflict.cloud_current.progress} · Score ${conflict.cloud_current.score ?? "Unrated"}`}</dd>
                </div>
              </dl>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" disabled={busy || resolvingConflict} onClick={() => void resolveConflict("cloud")} className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white">Keep cloud version</button>
                <button type="button" disabled={busy || resolvingConflict} onClick={() => void resolveConflict("device")} className="rounded-xl bg-amber-100 px-4 py-2 text-sm font-semibold text-black">{conflict.cloud_action === "delete" ? "Apply queued removal" : "Apply queued edit"}</button>
              </div>
            </section>
          )}
          {displayedEntry?.cloud_pending && !conflict && (
            <p className="rounded-2xl border border-sky-300/20 bg-sky-300/10 px-4 py-3 text-sm text-sky-50/80" role="status">Saved on this device and waiting for Atlas acknowledgement.</p>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className="flex items-center justify-between gap-4 rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-white">Favorite</p>
                <p className="mt-1 text-sm text-white/45">
                  Pin this title to the top of its segment.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setIsFavorite((current) => !current)}
                className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm transition ${
                  isFavorite
                    ? "border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-white"
                    : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10 hover:text-white"
                }`}
              >
                {isFavorite ? (
                  <HeartIconSolid className="h-4 w-4" />
                ) : (
                  <HeartIcon className="h-4 w-4" />
                )}
                {isFavorite ? "Favorited" : "Favorite"}
              </button>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-white">
                    {isManga ? "Rereading" : "Rewatching"}
                  </p>
                  <p className="mt-1 text-sm text-white/45">
                    Starts from {isManga ? "chapter" : "episode"} 0 and counts on completion.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={finishingActiveRewatch}
                  onClick={rewatchActive ? stopRewatch : startRewatch}
                  className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-2 text-sm transition disabled:cursor-default ${
                    rewatchActive
                      ? "border-[var(--app-accent)] bg-[var(--app-accent-soft)] text-white"
                      : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <ArrowPathIcon className="h-4 w-4" />
                  {finishingActiveRewatch ? "Completed" : rewatchActive ? "Active" : "Start"}
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-4">
          <div>
            <label className="mb-2 block text-sm text-white/65">Status</label>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {LIST_STATUS_ORDER.map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => chooseStatus(option)}
                  className={`rounded-2xl border px-3 py-2.5 text-sm transition ${
                    status === option
                      ? "border-[var(--app-accent)] bg-[var(--app-accent)] text-black shadow-lg shadow-[var(--app-accent)]/15"
                      : "border-white/10 bg-white/5 text-white/65 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  {getListStatusLabel(option, mediaType)}
                </button>
              ))}
            </div>
          </div>

          <div className={isManga ? "order-2" : ""}>
            <div className="mb-2 flex items-center justify-between gap-4">
              <label className="block text-sm text-white/65">
                {isManga ? "Chapter progress" : "Progress"}
              </label>
              <span className="text-sm text-white/35">
                {clampedProgress}
                {totalEpisodes ? ` / ${totalEpisodes}` : ""}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <Tooltip content="Decrease progress">
              <button
                type="button"
                onClick={() => updateProgress(clampedProgress - 1)}
                aria-label="Decrease progress"
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/75 transition hover:bg-white/10 hover:text-white"
              >
                <MinusIcon className="h-4 w-4" />
              </button>
              </Tooltip>

              <input
                type="number"
                min={0}
                max={totalEpisodes ?? undefined}
                value={progress}
                onChange={(event) => updateProgress(Number(event.target.value))}
                className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />

              <Tooltip content="Increase progress">
              <button
                type="button"
                onClick={() => updateProgress(clampedProgress + 1)}
                aria-label="Increase progress"
                className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/75 transition hover:bg-white/10 hover:text-white"
              >
                <PlusIcon className="h-4 w-4" />
              </button>
              </Tooltip>
            </div>

            {progressPercent !== null && (
              <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[var(--app-accent)] shadow-[0_0_14px_var(--app-accent)]"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            )}
          </div>

          {isManga && (
            <div className="order-1">
              <div className="mb-2 flex items-center justify-between gap-4">
                <label className="block text-sm text-white/65">Volume progress</label>
                <span className="text-sm text-white/35">
                  {clampedVolumeProgress}
                  {totalVolumes ? ` / ${totalVolumes}` : ""}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Tooltip content="Decrease volume progress">
                <button
                  type="button"
                  onClick={() => setVolumeProgress(Math.max(0, clampedVolumeProgress - 1))}
                  aria-label="Decrease volume progress"
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/75 transition hover:bg-white/10 hover:text-white"
                >
                  <MinusIcon className="h-4 w-4" />
                </button>
                </Tooltip>
                <input
                  type="number"
                  min={0}
                  max={totalVolumes ?? undefined}
                  value={volumeProgress}
                  onChange={(event) =>
                    setVolumeProgress(
                      totalVolumes
                        ? Math.max(0, Math.min(Number(event.target.value), totalVolumes))
                        : Math.max(0, Number(event.target.value))
                    )
                  }
                  className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <Tooltip content="Increase volume progress">
                <button
                  type="button"
                  onClick={() =>
                    setVolumeProgress(
                      totalVolumes
                        ? Math.min(totalVolumes, clampedVolumeProgress + 1)
                        : clampedVolumeProgress + 1
                    )
                  }
                  aria-label="Increase volume progress"
                  className="inline-flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-white/10 bg-white/5 text-white/75 transition hover:bg-white/10 hover:text-white"
                >
                  <PlusIcon className="h-4 w-4" />
                </button>
                </Tooltip>
              </div>
            </div>
          )}
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <DatePickerField
              id="startedAt"
              label="Start date"
              value={startedAt}
              open={openDatePicker === "startedAt"}
              editorRef={editorRef}
              footerRef={footerRef}
              onOpenChange={(open) => setOpenDatePicker(open ? "startedAt" : null)}
              onChange={setStartedAt}
            />

            <DatePickerField
              id="completedAt"
              label="End date"
              value={completedAt}
              open={openDatePicker === "completedAt"}
              editorRef={editorRef}
              footerRef={footerRef}
              onOpenChange={(open) => setOpenDatePicker(open ? "completedAt" : null)}
              onChange={setCompletedAt}
            />

            <label className="block">
              <span className="mb-2 block text-sm text-white/65">
                Total {isManga ? "rereads" : "rewatches"}
              </span>
              <input
                type="number"
                min={repeatIncrement}
                value={repeatCount + repeatIncrement}
                onChange={(event) =>
                  setRepeatCount(Math.max(0, Math.floor(Number(event.target.value) || 0) - repeatIncrement))
                }
                className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-white outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
              />
            </label>
          </div>

          {!isManga && (rewatchActive || rewatchEnd) && (
            <section className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3">
              <h3 className="text-sm font-medium text-white">
                {rewatchActive ? "Current rewatch" : "Most recent rewatch dates"}
              </h3>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-white/55">Start date</dt>
                  <dd className="mt-1 text-white">{rewatchStart || "Unavailable"}</dd>
                </div>
                <div>
                  <dt className="text-white/55">End date</dt>
                  <dd className="mt-1 text-white">{rewatchEnd || "In progress"}</dd>
                </div>
              </dl>
            </section>
          )}

          <div>
            <div className="mb-2 flex items-center justify-between gap-4">
              <label className="block text-sm text-white/65">Score</label>
              <span className="text-sm text-white/35">{scoreLabel}</span>
            </div>

            <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_7rem_auto] sm:items-center">
                <input
                  type="range"
                  min={0}
                  max={10}
                  step={0.1}
                  value={scoreSliderValue}
                  onChange={(event) => updateScoreFromSlider(event.target.value)}
                  aria-label="Score slider from 0 to 10"
                  className="h-2 w-full cursor-pointer accent-[var(--app-accent)]"
                />

                <input
                  type="number"
                  min={0}
                  max={10}
                  step={0.1}
                  value={score}
                  onChange={(event) => updateScoreFromInput(event.target.value)}
                  onBlur={() => setScore((current) => normalizeScoreInput(current))}
                  onFocus={(event) => event.currentTarget.select()}
                  placeholder="None"
                  aria-label="Score from 0 to 10"
                  className="h-12 w-full rounded-2xl border border-white/10 bg-black/25 px-4 text-center text-lg font-semibold text-white outline-none placeholder:text-white/25 [appearance:textfield] focus:border-white/25 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />

                <button
                  type="button"
                  onClick={() => setScore("")}
                  disabled={!score.trim()}
                  className="inline-flex h-12 items-center justify-center rounded-2xl border border-white/10 bg-white/5 px-4 text-sm font-medium text-white/65 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-35"
                >
                  Clear
                </button>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs text-white/35">
                <span>0</span>
                <span>Personal score out of 10</span>
                <span>10</span>
              </div>
            </div>
          </div>

          <div className="flex min-h-[150px] flex-1 flex-col">
            <label className="mb-2 block text-sm text-white/65">Notes</label>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Optional notes..."
              className="min-h-0 flex-1 resize-none rounded-2xl border border-white/10 bg-black/25 px-4 py-3 text-white outline-none placeholder:text-white/25"
            />
          </div>
        </div>

        {message && (
          <div role="status" className="mt-4 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/75">
            {message}
          </div>
        )}

        <div ref={footerRef} className="mt-auto flex flex-col gap-3 pt-4 sm:flex-row sm:items-center sm:justify-between">
          <button
            type="button"
            onClick={handleRemove}
            disabled={busy || resolvingConflict || Boolean(conflict)}
            className="flex items-center justify-center gap-2 rounded-2xl border border-red-400/15 bg-red-500/10 px-4 py-3 text-sm text-red-200 transition hover:bg-red-500/15 disabled:opacity-50"
          >
            <TrashIcon className="h-4 w-4" />
            Remove
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              disabled={busy || resolvingConflict}
              className="flex-1 rounded-2xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white/75 transition hover:bg-white/10 hover:text-white disabled:opacity-50 sm:flex-none"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleSave}
              disabled={busy || resolvingConflict || Boolean(conflict)}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-2xl bg-[var(--app-accent)] px-5 py-3 text-sm font-semibold text-black shadow-lg shadow-[var(--app-accent)]/15 transition hover:scale-[1.01] active:scale-[0.99] disabled:opacity-50 sm:flex-none"
            >
              <CheckCircleIcon className="h-4 w-4" />
              {busy ? "Saving..." : "Save changes"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function DatePickerField({
  id,
  label,
  value,
  open,
  editorRef,
  footerRef,
  onOpenChange,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  open: boolean;
  editorRef: RefObject<HTMLDivElement | null>;
  footerRef: RefObject<HTMLDivElement | null>;
  onOpenChange: (open: boolean) => void;
  onChange: (value: string) => void;
}) {
  const [visibleMonth, setVisibleMonth] = useState(() => dateFromInputValue(value));
  const triggerRef = useRef<HTMLButtonElement>(null);
  const calendarRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const trigger = triggerRef.current;
    const calendar = calendarRef.current;
    const editor = editorRef.current;
    const footer = footerRef.current;
    if (!open || !trigger || !calendar || !editor || !footer) return;

    function placeCalendar() {
      if (!trigger || !calendar || !editor || !footer) return;
      const gap = 8;
      const bounds = editor.getBoundingClientRect();
      const anchor = trigger.getBoundingClientRect();
      const left = Math.max(bounds.left, 0) + gap;
      const right = Math.min(bounds.right, window.innerWidth) - gap;
      const top = Math.max(bounds.top, 0) + gap;
      const bottom = Math.min(footer.getBoundingClientRect().top, window.innerHeight) - gap;
      const width = Math.min(288, Math.max(0, right - left));
      const maxHeight = Math.max(0, bottom - top);

      calendar.style.width = `${width}px`;
      calendar.style.maxHeight = `${maxHeight}px`;
      const height = Math.min(maxHeight, calendar.scrollHeight + calendar.offsetHeight - calendar.clientHeight);
      const below = anchor.bottom + gap;
      const above = anchor.top - gap - height;
      const preferredTop = below + height <= bottom ? below : above;
      const centeredLeft = anchor.left + (anchor.width - width) / 2;
      calendar.style.left = `${Math.max(left, Math.min(centeredLeft, right - width)) - bounds.left - editor.clientLeft}px`;
      calendar.style.top = `${Math.max(top, Math.min(preferredTop, bottom - height)) - bounds.top - editor.clientTop}px`;
      calendar.style.visibility = "visible";
    }

    placeCalendar();
    const observer = new ResizeObserver(placeCalendar);
    for (const element of [trigger, calendar, editor, footer]) observer.observe(element);
    window.addEventListener("resize", placeCalendar);
    document.addEventListener("scroll", placeCalendar, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", placeCalendar);
      document.removeEventListener("scroll", placeCalendar, true);
    };
  }, [open, editorRef, footerRef]);

  useEffect(() => {
    if (!open) return;
    function handleOutsidePointer(event: PointerEvent) {
      if (!(event.target instanceof Node)) return;
      if (triggerRef.current?.contains(event.target) || calendarRef.current?.contains(event.target)) return;
      onOpenChange(false);
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onOpenChange(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("pointerdown", handleOutsidePointer, true);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("pointerdown", handleOutsidePointer, true);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [open, onOpenChange]);

  const selectedDate = value ? dateFromInputValue(value) : null;
  const monthLabel = visibleMonth.toLocaleDateString(undefined, {
    month: "long",
    year: "numeric",
  });

  const days = useMemo(() => {
    const year = visibleMonth.getFullYear();
    const month = visibleMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const start = new Date(year, month, 1 - firstDay.getDay());

    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start);
      date.setDate(start.getDate() + index);
      return date;
    });
  }, [visibleMonth]);

  function moveMonth(offset: number) {
    setVisibleMonth(
      (current) => new Date(current.getFullYear(), current.getMonth() + offset, 1)
    );
  }

  function togglePicker() {
    const nextOpen = !open;

    if (nextOpen && value) {
      setVisibleMonth(dateFromInputValue(value));
    }

    onOpenChange(nextOpen);
  }

  function selectDate(date: Date) {
    onChange(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
        date.getDate()
      ).padStart(2, "0")}`
    );
    onOpenChange(false);
  }

  return (
    <div className="relative">
      <span className="mb-2 flex items-center gap-2 text-sm text-white/65">
        <CalendarDaysIcon className="h-4 w-4" />
        {label}
      </span>

      <button
        ref={triggerRef}
        type="button"
        onClick={togglePicker}
        className="flex h-12 w-full items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/25 px-4 text-left text-white outline-none transition hover:border-white/20 hover:bg-white/[0.04]"
        aria-expanded={open}
        aria-controls={`${id}-calendar`}
      >
        <span className={value ? "text-white" : "text-white/30"}>
          {value || "Pick date"}
        </span>
        <CalendarDaysIcon className="h-4 w-4 text-white/45" />
      </button>

      {open && editorRef.current && createPortal(
        <div
          id={`${id}-calendar`}
          ref={calendarRef}
          className="invisible scroll-container absolute z-10 overflow-y-auto rounded-3xl border border-white/10 bg-[#151515]/98 p-3 shadow-2xl backdrop-blur-md"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => moveMonth(-1)}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              Prev
            </button>
            <p className="text-sm font-semibold text-white">{monthLabel}</p>
            <button
              type="button"
              onClick={() => moveMonth(1)}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              Next
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center text-[11px] uppercase text-white/35">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
              <div key={day} title={day} className="py-1">
                {day[0]}
              </div>
            ))}
          </div>

          <div className="mt-1 grid grid-cols-7 gap-1">
            {days.map((date) => {
              const isCurrentMonth = date.getMonth() === visibleMonth.getMonth();
              const isSelected =
                selectedDate &&
                date.getFullYear() === selectedDate.getFullYear() &&
                date.getMonth() === selectedDate.getMonth() &&
                date.getDate() === selectedDate.getDate();

              return (
                <button
                  key={date.toISOString()}
                  type="button"
                  onClick={() => selectDate(date)}
                  className={`h-8 rounded-xl text-sm transition ${
                    isSelected
                      ? "bg-white font-semibold text-black"
                      : isCurrentMonth
                        ? "text-white/75 hover:bg-white/10 hover:text-white"
                        : "text-white/25 hover:bg-white/5"
                  }`}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onChange("");
                onOpenChange(false);
              }}
              className="rounded-xl px-3 py-2 text-sm text-white/45 transition hover:bg-white/10 hover:text-white"
            >
              Clear
            </button>
            <button
              type="button"
              onClick={() => selectDate(new Date())}
              className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-sm text-white/75 transition hover:bg-white/10 hover:text-white"
            >
              Today
            </button>
          </div>
        </div>,
        editorRef.current
      )}
    </div>
  );
}
