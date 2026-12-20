import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { ArrowPathIcon, ArrowUpTrayIcon, CheckIcon, MagnifyingGlassPlusIcon, PhotoIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { ModalShell } from "./ui/ModalShell";
import type { PictureCropView, ProfilePictureSource } from "../utils/profilePictureSources";

const initialView: PictureCropView = { zoom: 1, x: 0.5, y: 0.5 };
const pictureSize = 256;
const maxEncodedLength = "data:image/jpeg;base64,".length + 65536;
const toolButton = "grid size-9 place-items-center rounded-xl border border-white/12 bg-white/5 text-(--app-accent) transition hover:border-(--app-accent)/40 hover:bg-(--app-accent)/12 focus-visible:outline-2 focus-visible:outline-(--app-accent) disabled:opacity-40";
const removeButton = "absolute z-10 grid place-items-center rounded-full border border-white/20 bg-black/80 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-(--app-accent) hover:bg-black [@media(hover:none)]:opacity-100";

function getCrop(image: ImageBitmap, view: PictureCropView) {
  const size = Math.min(image.width, image.height) / view.zoom;
  return {
    size,
    left: Math.max(0, Math.min(view.x * image.width - size / 2, image.width - size)),
    top: Math.max(0, Math.min(view.y * image.height - size / 2, image.height - size)),
  };
}

function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, view: PictureCropView) {
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) return false;
  const { left, top, size } = getCrop(image, view);
  context.fillStyle = "#181818";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, left, top, size, size, 0, 0, canvas.width, canvas.height);
  return true;
}

export function ProfilePictureCrop({ source, selectedPicture, startingView, accent, recentPictures, saving, removingRecent, error, onChooseImage, onChooseRecent, onDropImage, onClearCrop, onRemoveRecent, onClose, onSave }: {
  source: Blob | string | null;
  selectedPicture?: string;
  startingView?: PictureCropView;
  accent: string;
  recentPictures: string[];
  saving: boolean;
  removingRecent: boolean;
  error: string;
  onChooseImage: () => void;
  onChooseRecent: (picture: string) => void;
  onDropImage: (file: File) => void;
  onClearCrop: () => void;
  onRemoveRecent?: (picture: string) => void;
  onClose: () => void;
  onSave: (picture: string, editSource?: ProfilePictureSource) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const chooseButtonRef = useRef<HTMLButtonElement>(null);
  const drag = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const [image, setImage] = useState<ImageBitmap | null>(null);
  const [view, setView] = useState(startingView ?? initialView);
  const [previewError, setPreviewError] = useState("");
  const [draggingFile, setDraggingFile] = useState(false);

  useEffect(() => { (source ? canvasRef.current : chooseButtonRef.current)?.focus(); }, [source]);

  useEffect(() => {
    if (!source) return;
    let active = true;
    let bitmap: ImageBitmap | undefined;
    async function loadImage(imageSource: Blob | string) {
      try {
        const file = typeof imageSource === "string" ? await (await fetch(imageSource)).blob() : imageSource;
        bitmap = await createImageBitmap(file);
        if (active) setImage(bitmap);
        else bitmap.close();
      } catch {
        if (active) setPreviewError("Could not open this image. Choose a different picture.");
      }
    }
    void loadImage(source);
    return () => { active = false; bitmap?.close(); };
  }, [source]);

  useEffect(() => {
    if (canvasRef.current && image && !drawCrop(canvasRef.current, image, view)) {
      setPreviewError("This device could not prepare the picture.");
    }
  }, [image, view]);

  function reposition(dx: number, dy: number, previewSize: number) {
    if (!image || saving || previewSize <= 0) return;
    setView((current) => {
      const { left, top, size } = getCrop(image, current);
      const { left: nextLeft, top: nextTop } = getCrop(image, {
        ...current,
        x: (left + size / 2 - dx * size / previewSize) / image.width,
        y: (top + size / 2 - dy * size / previewSize) / image.height,
      });
      return {
        ...current,
        x: (nextLeft + size / 2) / image.width,
        y: (nextTop + size / 2) / image.height,
      };
    });
  }

  function movePointer(event: PointerEvent<HTMLCanvasElement>) {
    const previous = drag.current;
    if (!previous || previous.pointerId !== event.pointerId) return;
    drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    reposition(event.clientX - previous.x, event.clientY - previous.y, event.currentTarget.clientWidth);
  }

  function saveCrop() {
    const canvas = canvasRef.current;
    if (!canvas || !image || !drawCrop(canvas, image, view)) return;
    const editSource = source instanceof Blob ? { image: source, view } : undefined;
    if (selectedPicture && ((typeof source === "string" && view.zoom === 1 && image.width === image.height)
      || (startingView && view.x === startingView.x && view.y === startingView.y && view.zoom === startingView.zoom))) {
      onSave(selectedPicture, editSource);
      return;
    }
    const picture = canvas.toDataURL("image/jpeg", 0.8);
    const encoded = picture.length <= maxEncodedLength ? picture : canvas.toDataURL("image/jpeg", 0.62);
    if (encoded.length > maxEncodedLength) {
      setPreviewError("This picture is too large after resizing. Choose another image.");
      return;
    }
    onSave(encoded, editSource);
  }

  return createPortal(
    <ModalShell ariaLabel="Profile picture editor" onClose={onClose} zClassName="z-100" style={{ "--app-accent": accent } as CSSProperties}
      panelClassName="scroll-container max-w-md max-h-[85dvh] overflow-y-auto p-5 sm:p-6">
      <h2 className="text-xl font-semibold text-white">Profile picture</h2>
      <p className="mt-1 min-h-10 text-sm text-white/60 sm:min-h-5">
        {typeof source === "string" ? "Upload the original to recover cropped areas."
          : source ? "Drag the image or use the arrow keys to reposition it." : "Upload an image or pick a recent picture."}
      </p>

      {source ? <div className="group relative mx-auto mt-5 aspect-square w-full max-w-64 overflow-hidden rounded-3xl border border-white/15 bg-[#181818]">
        <canvas
          ref={canvasRef}
          width={pictureSize}
          height={pictureSize}
          aria-label="Profile picture crop preview"
          tabIndex={0}
          className="block size-full touch-none cursor-grab active:cursor-grabbing focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
          onPointerDown={(event) => {
            if (!image || saving || event.button !== 0 || drag.current) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
          }}
          onPointerMove={movePointer}
          onLostPointerCapture={() => { drag.current = null; }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 20 : 6;
            const directions: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step],
            };
            const direction = directions[event.key];
            if (!direction) return;
            event.preventDefault();
            reposition(...direction, event.currentTarget.clientWidth);
          }}
        />
        {!image && !previewError && <p role="status" className="absolute inset-0 grid place-items-center text-sm text-white/60">Opening picture…</p>}
        <button type="button" aria-label="Clear selected picture" title="Clear selected picture" disabled={saving}
          onClick={onClearCrop} className={`${removeButton} right-2 top-2 size-7`}>
          <XMarkIcon aria-hidden="true" className="size-4" />
        </button>
      </div> : (
        <div
          aria-label="Profile picture drop zone"
          className={`mx-auto mt-5 flex aspect-square w-full max-w-64 flex-col items-center justify-center gap-3 rounded-3xl border border-dashed bg-[radial-gradient(ellipse_at_50%_25%,color-mix(in_srgb,var(--app-accent)_14%,transparent),transparent_78%)] p-5 text-center transition-colors ${draggingFile ? "border-(--app-accent) bg-(--app-accent)/12" : "border-(--app-accent)/30 bg-white/[0.03]"}`}
          onDragOver={(event) => {
            event.preventDefault();
            if (!event.dataTransfer.types.includes("Files")) return;
            event.dataTransfer.dropEffect = "copy";
            setDraggingFile(true);
          }}
          onDragLeave={(event) => {
            if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
              setDraggingFile(false);
            }
          }}
          onDrop={(event) => {
            event.preventDefault();
            setDraggingFile(false);
            const file = event.dataTransfer.files[0];
            if (file) onDropImage(file);
          }}
        >
          <span className="grid size-11 place-items-center rounded-2xl border border-(--app-accent)/25 bg-(--app-accent)/12 text-(--app-accent)">
            <PhotoIcon aria-hidden="true" className="size-5" />
          </span>
          <p className="text-sm font-medium text-white/80">{draggingFile ? "Drop to open the crop editor" : "Drag and drop an image here"}</p>
          <button ref={chooseButtonRef} type="button" onClick={onChooseImage} className="inline-flex items-center gap-2 rounded-xl border border-(--app-accent)/30 bg-(--app-accent)/12 px-3 py-2 text-sm font-medium text-white hover:bg-(--app-accent)/20 focus-visible:outline-2 focus-visible:outline-(--app-accent)">
            <ArrowUpTrayIcon aria-hidden="true" className="size-4 text-(--app-accent)" />
            Upload image
          </button>
        </div>
      )}

      <label className="mt-4 flex h-12 items-center gap-3 rounded-2xl border border-white/10 bg-white/[0.04] px-3 text-sm text-white/80 has-disabled:opacity-45">
        <MagnifyingGlassPlusIcon aria-hidden="true" className="size-4 shrink-0 text-(--app-accent)" />
        <span>Zoom</span>
        <input type="range" min={1} max={4} step={0.05} value={view.zoom} disabled={!image || saving}
          className="min-w-0 flex-1 accent-(--app-accent)"
          onChange={(event) => {
            const zoom = Number(event.currentTarget.value);
            setView((current) => ({ ...current, zoom }));
          }} />
        <span aria-hidden="true" className="w-10 text-right text-xs tabular-nums text-white/60">{Math.round(view.zoom * 100)}%</span>
      </label>
      {recentPictures.length > 0 && (
        <section aria-label="Recent profile pictures" className="mt-5">
          <h3 className="text-sm font-medium text-white/80">Recent pictures</h3>
          <div className="mt-2 grid max-w-72 grid-cols-5 gap-2">
            {recentPictures.map((picture, index) => (
              <div key={picture} className="group relative aspect-square">
                <button
                  type="button"
                  aria-label={`Use recent picture ${index + 1}`}
                  aria-pressed={selectedPicture === picture}
                  disabled={saving}
                  onClick={() => { if (selectedPicture !== picture) onChooseRecent(picture); }}
                  className="block size-full overflow-hidden rounded-xl border border-white/15 transition hover:border-white/70 focus-visible:outline-2 focus-visible:outline-(--app-accent) aria-pressed:border-(--app-accent) aria-pressed:ring-1 aria-pressed:ring-(--app-accent) disabled:opacity-45"
                >
                  <img src={picture} alt="" className="size-full object-cover" />
                </button>
                {onRemoveRecent && (
                  <button type="button" aria-label={`Remove recent picture ${index + 1}`} title="Remove from recent pictures"
                    disabled={saving || removingRecent} onClick={() => onRemoveRecent(picture)}
                    className={`${removeButton} right-0.5 top-0.5 size-5`}>
                    <XMarkIcon aria-hidden="true" className="size-3" />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
      {(previewError || error) && <p role="alert" className="mt-3 text-sm text-rose-200">{previewError || error}</p>}

      <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-4">
        <div className={`flex gap-2 ${source ? "" : "invisible"}`}>
          <button type="button" aria-label="Choose another image" title="Choose another image" disabled={!source || saving} onClick={onChooseImage} className={toolButton}>
            <ArrowUpTrayIcon aria-hidden="true" className="size-4" />
          </button>
          <button type="button" aria-label="Reset crop" title="Reset crop" disabled={!image || saving} onClick={() => setView(initialView)} className={toolButton}>
            <ArrowPathIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
        <div className="ml-auto flex gap-2">
          <button type="button" disabled={saving} onClick={onClose} className="rounded-xl border border-white/12 px-3 py-2 text-sm text-white/80 hover:bg-white/8 disabled:opacity-45">Cancel</button>
          <button type="button" disabled={!image || saving || removingRecent} onClick={saveCrop} className="inline-flex min-w-30 items-center justify-center gap-1.5 rounded-xl bg-(--app-accent) px-3 py-2 text-sm font-semibold text-black hover:brightness-110 focus-visible:outline-2 focus-visible:outline-white disabled:opacity-45">
            <CheckIcon aria-hidden="true" className="size-4" />
            {saving ? "Saving…" : "Save picture"}
          </button>
        </div>
      </div>
    </ModalShell>,
    document.body,
  );
}
