import { ArrowLeftIcon } from "@heroicons/react/24/outline";

type MediaDetailsSkeletonProps = {
  mediaType: "ANIME" | "MANGA";
  onBack: () => void;
};

export function MediaDetailsSkeleton({ mediaType, onBack }: MediaDetailsSkeletonProps) {
  return (
    <div className="relative isolate h-full overflow-hidden rounded-3xl bg-[#0f0f0f] text-white">
      <div className="h-full overflow-hidden">
        <div className="flex h-56 items-start justify-center bg-[radial-gradient(ellipse_at_55%_0%,var(--app-accent-soft),transparent_78%)] pt-20">
          <div role="status" className="flex items-center gap-2.5 rounded-full border border-white/10 bg-[#151515]/80 px-3.5 py-2 text-sm text-white/75 shadow-lg">
            <span aria-hidden="true" className="size-4 rounded-full border-2 border-white/15 border-t-(--app-accent) motion-safe:animate-spin" />
            Loading {mediaType === "MANGA" ? "manga" : "anime"} details…
          </div>
        </div>

        <div aria-hidden="true" className="relative -mt-20 px-4 pb-24 sm:px-6 lg:pl-8">
          <div className="grid items-start gap-6 lg:grid-cols-[10rem_minmax(0,1fr)]">
            <div className="h-64 w-40 rounded-2xl border border-white/10 bg-linear-to-br from-white/10 via-white/5 to-(--app-accent-soft) shadow-xl" />

            <div className="rounded-[2rem] border border-white/10 bg-[#141414] bg-[radial-gradient(ellipse_at_top_right,var(--app-accent-soft),transparent_54%)] p-6">
              <div className="motion-safe:animate-pulse">
                <div className="flex flex-wrap gap-2">
                  <div className="h-7 w-24 rounded-full bg-(--app-accent-soft)" />
                  <div className="h-7 w-12 rounded-full bg-white/8" />
                  <div className="h-7 w-20 rounded-full bg-white/8" />
                  <div className="h-7 w-24 rounded-full bg-white/8" />
                </div>
                <div className="mt-4 h-8 w-3/4 max-w-sm rounded-lg bg-white/12" />
                <div className="mt-3 h-3 w-2/3 max-w-xs rounded bg-white/7" />

                <div className="mb-3 mt-7 space-y-2">
                  <div className="h-2.5 w-28 rounded bg-white/10" />
                  <div className="h-3 w-48 max-w-full rounded bg-white/6" />
                </div>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                  {[0, 1, 2, 3, 4].map((index) => (
                    <div
                      key={index}
                      className={index === 0
                        ? "min-h-28 rounded-2xl border border-(--app-accent)/20 bg-(--app-accent-soft) p-4"
                        : "min-h-28 rounded-2xl border border-white/8 bg-black/20 p-4"}
                    >
                      <div className="flex items-center justify-between gap-4">
                        <div className="h-2.5 w-24 rounded bg-white/10" />
                        <div className="size-4 shrink-0 rounded-full bg-white/8" />
                      </div>
                      <div className="mt-3 h-5 w-28 rounded bg-white/12" />
                      <div className="mt-2 h-3 w-20 rounded bg-white/6" />
                    </div>
                  ))}
                </div>

                <div className="mt-5 grid grid-cols-2 gap-4 border-t border-white/8 pt-5 xl:grid-cols-4">
                  {[0, 1, 2, 3, 4].map((index) => (
                    <div key={index} className="space-y-2">
                      <div className="h-2 w-14 rounded bg-white/8" />
                      <div className="h-3.5 w-24 max-w-full rounded bg-white/10" />
                    </div>
                  ))}
                </div>
                <div className="mt-5 flex gap-2">
                  <div className="h-9 w-20 rounded-xl bg-white/8" />
                  <div className="h-9 w-20 rounded-xl bg-white/8" />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-6 grid gap-8 xl:grid-cols-[1fr_18rem]">
            <div className="space-y-3 rounded-3xl border border-white/8 bg-white/2 p-6">
              <div className="h-4 w-28 rounded bg-white/8" />
              <div className="h-3 w-3/4 rounded bg-white/5" />
            </div>
            <div className="hidden rounded-3xl border border-white/8 bg-white/4 xl:block" />
          </div>
        </div>
      </div>

      <div className="pointer-events-none absolute inset-x-0 bottom-4 flex justify-center">
        <button
          type="button"
          onClick={onBack}
          className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/10 bg-[#1a1a1a]/90 px-4 py-2.5 text-sm text-white/80 shadow-2xl backdrop-blur-md transition hover:bg-[#262626] hover:text-white focus-visible:outline-2 focus-visible:outline-white"
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
          Back
        </button>
      </div>
    </div>
  );
}
