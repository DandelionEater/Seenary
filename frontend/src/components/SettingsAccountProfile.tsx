import { useEffect, useRef, useState, type ComponentType, type SVGProps } from "react";
import { CameraIcon, TrashIcon, UserCircleIcon } from "@heroicons/react/24/outline";
import { ProfilePictureCrop } from "./ProfilePictureCrop";
import { forgetProfilePictureSource, getProfilePictureSource, rememberProfilePictureSource, type ProfilePictureSource } from "../utils/profilePictureSources";

type AccountShortcut = {
  label: string;
  destination: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
};

const imageTypes = ["image/jpeg", "image/png", "image/webp"];

export function SettingsAccountProfile({ accountId, username, picture, loading, loadError, onPictureChange, onNotify, shortcuts, onNavigate }: {
  accountId: number;
  username: string;
  picture: string | null;
  loading: boolean;
  loadError: boolean;
  onPictureChange: (picture: string | null) => void;
  onNotify: (kind: "success" | "error", title: string, message: string) => void;
  shortcuts: AccountShortcut[];
  onNavigate: (destination: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const pictureButtonRef = useRef<HTMLButtonElement>(null);
  const activeRef = useRef(false);
  const draftId = useRef(0);
  const historyVersion = useRef(0);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<{
    source: Blob | string | null;
    selectedPicture?: string;
    savedSource?: ProfilePictureSource;
    id: number;
    accent: string;
  } | null>(null);
  const [recentPictures, setRecentPictures] = useState<string[] | null>(null);
  const [removingRecent, setRemovingRecent] = useState(false);
  const [cropError, setCropError] = useState("");
  const supportsPictures = Boolean(window.api.getProfilePicture && window.api.setProfilePicture);
  const cropOpen = draft !== null;

  useEffect(() => {
    activeRef.current = true;
    return () => { activeRef.current = false; };
  }, []);

  useEffect(() => {
    if (loadError) onNotify("error", "Profile picture unavailable", "Could not load your profile picture.");
  }, [loadError, onNotify]);

  useEffect(() => {
    const getProfilePicture = window.api.getProfilePicture;
    if (!cropOpen || !getProfilePicture) return;

    let active = true;
    const version = historyVersion.current;
    void getProfilePicture(true).then((result) => {
      if (active && result.ok && version === historyVersion.current) {
        setRecentPictures(result.recentProfilePictures ?? (result.profilePicture ? [result.profilePicture] : []));
      }
    }).catch(() => {
      // The current photo and the file picker are still available offline.
    });
    return () => { active = false; };
  }, [cropOpen]);

  function openCrop(source: Blob | string | null, selectedPicture?: string, savedSource?: ProfilePictureSource) {
    setCropError("");
    const trigger = pictureButtonRef.current;
    const accent = trigger ? getComputedStyle(trigger).getPropertyValue("--app-accent").trim() : "";
    setDraft({ source, selectedPicture, savedSource, id: ++draftId.current, accent: accent || "#a78bfa" });
  }

  async function chooseRecent(selectedPicture: string) {
    const requestId = ++draftId.current;
    const savedSource = await getProfilePictureSource(accountId, selectedPicture).catch(() => undefined);
    if (!activeRef.current || requestId !== draftId.current) return;
    openCrop(savedSource?.image ?? selectedPicture, selectedPicture, savedSource);
  }

  function chooseFile(file: File) {
    if (!imageTypes.includes(file.type) || file.size > 10 * 1024 * 1024) {
      setCropError("Choose a JPEG, PNG, or WebP image up to 10 MB.");
      return;
    }
    openCrop(file);
  }

  function closeCrop() {
    if (saving) return;
    draftId.current += 1;
    setDraft(null);
    pictureButtonRef.current?.focus();
  }

  async function savePicture(next: string | null, editSource?: ProfilePictureSource) {
    const update = window.api.setProfilePicture;
    if (!update || saving || removingRecent) return;
    setSaving(true);
    setCropError("");
    try {
      const result = await update(next);
      if (!result.ok) throw new Error(result.message || "Could not save your profile picture.");
      historyVersion.current += 1;
      const savedPicture = result.profilePicture ?? null;
      const savedEditSource = savedPicture && editSource
        ? await rememberProfilePictureSource(accountId, savedPicture, editSource).then(() => true, () => false)
        : true;
      onPictureChange(savedPicture);
      if (!activeRef.current) return;
      if (result.recentProfilePictures) setRecentPictures(result.recentProfilePictures);
      setDraft(null);
      onNotify(
        "success",
        next ? "Profile picture saved" : "Profile picture removed",
        next ? savedEditSource ? "Your account picture has been updated." : "The crop was saved, but this device could not keep an editable copy."
          : "Your account now shows the default avatar.",
      );
      window.requestAnimationFrame(() => pictureButtonRef.current?.focus());
    } catch (error) {
      if (!activeRef.current) return;
      const message = error instanceof Error && error.message ? error.message : "Could not update your picture.";
      if (draft) setCropError(message);
      else onNotify("error", "Profile picture update failed", message);
    } finally {
      if (activeRef.current) setSaving(false);
    }
  }

  async function removeRecentPicture(pictureToRemove: string) {
    const remove = window.api.removeRecentProfilePicture;
    if (!remove || removingRecent || saving) return;
    setRemovingRecent(true);
    setCropError("");
    draftId.current += 1;
    try {
      const result = await remove(pictureToRemove);
      if (!result.ok) throw new Error(result.message || "Could not remove the recent picture.");
      historyVersion.current += 1;
      const clearedSource = await forgetProfilePictureSource(accountId, pictureToRemove).then(() => true, () => false);
      if (!activeRef.current) return;
      setRecentPictures(result.recentProfilePictures ?? (recentPictures ?? []).filter((entry) => entry !== pictureToRemove));
      onNotify(
        clearedSource ? "success" : "error",
        "Recent picture removed",
        clearedSource ? "The picture was removed from Recents." : "This device could not clear its editable copy.",
      );
    } catch (error) {
      if (activeRef.current) setCropError(error instanceof Error ? error.message : "Could not remove the recent picture.");
    } finally {
      if (activeRef.current) setRemovingRecent(false);
    }
  }

  return (
    <section aria-label="Seenary account profile" className="relative overflow-hidden rounded-3xl border border-white/10 bg-white/[0.03]">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_left,var(--app-accent-soft),transparent_65%)] opacity-60" />
      <div className="relative flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:px-6">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-3xl border border-white/12 bg-[#181818]">
          {picture ? <img src={picture} alt="" className="size-full object-cover" />
            : <UserCircleIcon aria-hidden="true" className="size-10 text-(--app-accent)" />}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="break-all text-xl font-semibold tracking-tight text-white">{username}</h2>
          <div className="mt-3 flex flex-wrap gap-2">
            {shortcuts.map(({ label, destination, icon: Icon }) => (
              <button
                key={destination}
                type="button"
                aria-controls={destination}
                onClick={() => onNavigate(destination)}
                className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/70 transition hover:border-(--app-accent)/40 hover:bg-(--app-accent-soft) hover:text-white focus-visible:outline-2 focus-visible:outline-(--app-accent)"
              >
                <Icon aria-hidden="true" className="size-3.5 shrink-0 text-(--app-accent)" />
                <span className="break-all text-left">{label}</span>
              </button>
            ))}
          </div>
        </div>
        {supportsPictures && (
          <div className="shrink-0 self-start sm:self-center">
            <input ref={inputRef} type="file" accept={imageTypes.join(",")} hidden onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (file) chooseFile(file);
            }} />
            <div className={`w-38 overflow-hidden rounded-xl border border-white/12 bg-white/5 motion-safe:transition-[height] motion-safe:duration-200 ${picture ? "h-[74px]" : "h-[38px]"}`}>
              <button ref={pictureButtonRef} type="button" disabled={saving || loading} onClick={() => openCrop(null)} className="flex h-9 w-full items-center justify-center gap-2 px-2 text-sm font-medium text-white/85 hover:bg-white/8 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--app-accent) disabled:opacity-45">
                <CameraIcon aria-hidden="true" className="size-4 text-(--app-accent)" />
                {saving ? "Saving…" : picture ? "Change picture" : "Add picture"}
              </button>
              {picture && (
                <button type="button" disabled={saving || loading} onClick={() => void savePicture(null)} className="relative flex h-9 w-full items-center justify-center gap-2 px-2 text-sm text-white/60 before:pointer-events-none before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-white/12 hover:bg-rose-400/10 hover:text-rose-200 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--app-accent) disabled:opacity-45">
                  <TrashIcon aria-hidden="true" className="size-4 text-(--app-accent)" />
                  Remove picture
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {draft && <ProfilePictureCrop key={draft.id} source={draft.source} selectedPicture={draft.selectedPicture}
        startingView={draft.savedSource?.view} accent={draft.accent} saving={saving} error={cropError}
        recentPictures={recentPictures ?? (picture ? [picture] : [])} removingRecent={removingRecent}
        onClearCrop={() => openCrop(null)}
        onRemoveRecent={window.api.removeRecentProfilePicture ? (recent) => void removeRecentPicture(recent) : undefined}
        onChooseRecent={(recent) => void chooseRecent(recent)} onChooseImage={() => inputRef.current?.click()} onDropImage={chooseFile}
        onClose={closeCrop} onSave={(next, editSource) => void savePicture(next, editSource)} />}
    </section>
  );
}
