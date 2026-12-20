import type { ReleaseReminderGroups } from '../utils/releaseReminderSettings';
import type {
  AnimeMedia,
  AnimeThemeMusicItem,
  DiscoverMediaResult,
  DiscoverShelfResult,
  ReleaseCalendarResult,
  StudioCatalogResult,
  ArtistCatalogResult,
  ImportPayload,
  ImportPreviewItem,
  MediaSearchResults,
  MediaType,
  PersonDetails,
  MediaPeoplePage,
  SeenaryBackup,
  TrackedAnimeEntry,
  TrackedMangaEntry,
} from "./domain";
import type { RecommendationPreferencesRequest, RecommendationPreferencesReply, CommunityRecommendationRequest, CommunityRecommendationReply, RecommendationStateRequest, RecommendationStateReply, RecommendationFeedbackRequest, RecommendationHiddenRequest } from './sinceYouLiked';

export {};

type AuthUser = {
  id: number;
  username: string;
  username_normalized: string;
  tutorial_dismissed: number;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
};

type AuthResponse = {
  ok: boolean;
  message: string;
  user?: AuthUser;
};

type SessionResponse = {
  authenticated: boolean;
  user: AuthUser | null;
  expiresAt?: number;
};

type AniListLinkedAccount = {
  anilistUserId: number;
  anilistUsername: string;
  originalAniListUsername: string;
  lastImportAt: string | null;
  updatedAt: string;
};

type MalLinkedAccount = {
  malUserId: number;
  malUsername: string;
  originalMalUsername: string;
  lastImportAt: string | null;
  updatedAt: string;
};

type AppSettings = {
  themeAccent: "violet" | "rose" | "amber" | "emerald" | "custom";
  customAccentColor: string;
  titleLanguage: "userPreferred" | "english" | "romaji" | "native";
  showTrendingCarousel: boolean;
  autoRotateTrending: boolean;
  autoScrollHomeShelves: boolean;
  hideAdultContent: boolean;
  overlayOpacity: number;
  overlayBackground: "solid" | "glass" | "transparent";
  backgroundDim: number;
  animationLevel: "full" | "reduced" | "off";
  backgroundGlows: boolean;
  compactMode: boolean;
  discoverDensity: "comfortable" | "balanced" | "compact";
  homeDensity: "comfortable" | "balanced" | "compact";
  myListDensity: "comfortable" | "balanced" | "compact";
  releaseRemindersEnabled: boolean;
  releaseReminderMinutes: number[];
  releaseReminderGroups: ReleaseReminderGroups;
  startView: "home" | "list" | "search";
  shareAnonymousUsageStatistics: boolean;
  analyticsConsentDecided: boolean;
};

type SyncActivityItem = {
  id: number | string;
  user_id?: number;
  anime_id?: number | null;
  manga_id?: number | null;
  media_type?: "ANIME" | "MANGA";
  animeTitle?: string | null;
  anime_title?: string | null;
  operation: string;
  status: string;
  attempts?: number;
  last_error?: string | null;
  next_attempt_at?: string | null;
  created_at: string;
  updated_at?: string;
  message?: string | null;
  changedFields?: Array<{
    field: string;
    from: unknown;
    to: unknown;
  }>;
};

type SyncProgressEvent = {
  operation: "manual-sync" | "pull-anilist" | "pull-mal";
  stage: "waiting-retry" | "queued" | "starting" | "fetching" | "hydrating" | "mapping" | "reconciling" | "saving" | "processing" | "complete" | "failed" | "cancelled";
  label: string;
  current?: number | null;
  total?: number | null;
  updatedAt?: string;
  retryAt?: string | null;
  retryAllowed?: boolean;
  errorCode?: string | null;
  fetched?: Partial<Record<"ANIME" | "MANGA", number>>;
  cancellable?: boolean;
};

declare global {
  interface Window {
    desktopReleaseNotifications?: {
      onTick: (callback: () => void) => () => void;
      show: (notice: import('../utils/releaseReminders').ReleaseNotice) => Promise<{ ok: boolean }>;
      clear: () => Promise<{ ok: boolean }>;
      onOpen: (callback: (payload: { id: number; type: 'ANIME' | 'MANGA' }) => void) => () => void;
    };
  }
  type AutoSyncCompleteEvent = {
    ok: boolean;
    message: string;
    scope?: "cloud-library";
    synced?: number;
    failed?: number;
    pending?: number;
    syncedItems?: Array<{ animeTitle?: string | null; provider?: string | null }>;
    activity?: Array<{
      animeTitle?: string | null;
      anime_title?: string | null;
      operation?: string;
      status?: string;
    }>;
  };
}

type DesktopUpdateInfo = {
  version: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseDate?: string | null;
  manualDownload?: boolean;
  manualDownloadUrl?: string | null;
};

declare global {
  const __APP_VERSION__: string;

  interface Window {
    legacyApi?: Window['api'];
    desktopExternal?: {
      open: (url: string) => Promise<{ ok: boolean }>;
    };
    api: {
      searchMedia: (
        query: string,
        hideAdultContent?: boolean,
        options?: { signal?: AbortSignal }
      ) => Promise<MediaSearchResults>;
      getDiscoverMedia: (hideAdultContent?: boolean, mediaType?: MediaType) => Promise<DiscoverMediaResult>;
      getDiscoverTags: (hideAdultContent?: boolean) => Promise<string[]>;
      getDiscoverGenres: (hideAdultContent?: boolean) => Promise<string[]>;
      getDiscoverShelfAnime: (
        shelfId: string,
        page?: number,
        hideAdultContent?: boolean,
        mediaType?: "ANIME" | "MANGA"
      ) => Promise<DiscoverShelfResult>;
      getReleaseCalendar: (
        start: number,
        end: number,
        hideAdultContent?: boolean,
        mediaType?: "ANIME" | "MANGA",
        page?: number
      ) => Promise<ReleaseCalendarResult>;
      getStudioMedia: (
        studioId: number,
        page?: number,
        hideAdultContent?: boolean
      ) => Promise<StudioCatalogResult>;
      getArtistMedia: (
        artistSlug: string,
        page?: number,
        hideAdultContent?: boolean
      ) => Promise<ArtistCatalogResult>;
      getAnimeThemeMusic: (
        anilistId: number,
        titles?: string[]
      ) => Promise<AnimeThemeMusicItem[]>;
      previewAniListImport: (username: string) => Promise<{
        ok: boolean;
        message?: string;
        username?: string;
        preview?: {
          totalFound: number;
          groups: Array<{
            status: string;
            mediaType?: "ANIME" | "MANGA";
            items: ImportPreviewItem[];
          }>;
        };
      }>;
      importAniList: (
        username: string,
        selectedStatuses?: string[],
        selectedMediaKeys?: string[],
        options?: { signal?: AbortSignal }
      ) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        message: string;
        summary?: {
          sourceUsername: string;
          totalFound: number;
          selectedStatuses: string[];
          selectedAnimeIds: number[];
          imported: number;
          created: number;
          updated: number;
          skipped: number;
          mappingFailures?: Array<{
            malAnimeId?: number | null;
            malMangaId?: number | null;
            mediaType?: "ANIME" | "MANGA";
            title?: string | null;
            reason?: string | null;
            message?: string | null;
          }>;
        };
      }>;
      previewMalImport: (username: string, options?: { signal?: AbortSignal }) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        message?: string;
        username?: string;
        preview?: {
          totalFound: number;
          skipped?: number;
          groups: Array<{
            status: string;
            mediaType?: "ANIME" | "MANGA";
            items: ImportPreviewItem[];
          }>;
        };
      }>;
      importMal: (
        username: string,
        selectedStatuses?: string[],
        selectedMediaKeys?: string[],
        options?: { signal?: AbortSignal }
      ) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        message: string;
        summary?: {
          sourceUsername: string;
          totalFound: number;
          selectedStatuses: string[];
          selectedAnimeIds: number[];
          imported: number;
          created: number;
          updated: number;
          skipped: number;
          mapped?: number;
          unmapped?: number;
          mappingFailures?: Array<{
            malAnimeId?: number | null;
            malMangaId?: number | null;
            mediaType?: "ANIME" | "MANGA";
            title?: string | null;
            reason?: string | null;
            message?: string | null;
          }>;
        };
      }>;
      previewTextImport: (text: string, hideAdultContent?: boolean, mediaType?: "ANIME" | "MANGA", options?: { signal?: AbortSignal }) => Promise<{
        ok: boolean;
        message?: string;
        preview?: {
          totalFound: number;
          unmatched?: string[];
          groups: Array<{
            status: string;
            items: Array<{
              animeId: number;
              mangaId?: number;
              mediaId?: number;
              mediaType?: "ANIME" | "MANGA";
              status: string;
              progress: number;
              score: number | null;
              notes: string | null;
              title: {
                romaji?: string | null;
                english?: string | null;
                native?: string | null;
                userPreferred?: string | null;
              };
              coverImage?: {
                large?: string | null;
              };
              episodes?: number | null;
              chapters?: number | null;
              volumes?: number | null;
              volumeProgress?: number;
              format?: string | null;
              season?: string | null;
              seasonYear?: number | null;
              sourceTitle?: string;
              guessed?: boolean;
              guessedFrom?: string | null;
              interpretedTitle?: string | null;
              media?: AnimeMedia;
            }>;
          }>;
        };
      }>;
      previewPdfImport: (pdfBase64: string, hideAdultContent?: boolean, mediaType?: "ANIME" | "MANGA", options?: { signal?: AbortSignal }) => Promise<{
        ok: boolean;
        message?: string;
        preview?: {
          totalFound: number;
          unmatched?: string[];
          groups: Array<{
            status: string;
            items: Array<{
              animeId: number;
              mangaId?: number;
              mediaId?: number;
              mediaType?: "ANIME" | "MANGA";
              status: string;
              progress: number;
              score: number | null;
              notes: string | null;
              title: {
                romaji?: string | null;
                english?: string | null;
                native?: string | null;
                userPreferred?: string | null;
              };
              coverImage?: {
                large?: string | null;
              };
              episodes?: number | null;
              chapters?: number | null;
              volumes?: number | null;
              volumeProgress?: number;
              format?: string | null;
              season?: string | null;
              seasonYear?: number | null;
              sourceTitle?: string;
              guessed?: boolean;
              guessedFrom?: string | null;
              interpretedTitle?: string | null;
              media?: AnimeMedia;
            }>;
          }>;
        };
      }>;
      importTextList: (
        entries: ImportPreviewItem[],
        selectedMediaKeys?: string[],
        options?: { signal?: AbortSignal }
      ) => Promise<{
        ok: boolean;
        cancelled?: boolean;
        message: string;
        summary?: {
          sourceUsername: string;
          totalFound: number;
          selectedStatuses: string[];
          selectedAnimeIds: number[];
          imported: number;
          created: number;
          updated: number;
          skipped: number;
        };
      }>;
      getSettings: () => Promise<AppSettings>;
      getStartupSettings?: () => {
        local: Promise<AppSettings>;
        analyticsConsent: Promise<Pick<AppSettings, "analyticsConsentDecided" | "shareAnonymousUsageStatistics"> | null>;
      };
      getRecommendationPreferences: (request: RecommendationPreferencesRequest) => Promise<RecommendationPreferencesReply>;
      getCommunityRecommendations: (request: CommunityRecommendationRequest) => Promise<CommunityRecommendationReply>;
      getSinceYouLikedState: (request: RecommendationStateRequest) => Promise<RecommendationStateReply>;
      setSinceYouLikedFeedback: (request: RecommendationFeedbackRequest) => Promise<{ ok: boolean; message?: string }>;
      setSinceYouLikedHidden: (request: RecommendationHiddenRequest) => Promise<{ ok: boolean; message?: string }>;
      updateSettings: (settings: Partial<AppSettings>) => Promise<AppSettings>;
      recordEngagement: (payload: {
        platform: string;
        appVersion: string;
      }) => Promise<{
        ok: boolean;
        recorded: boolean;
        duplicate?: boolean;
        disabled?: boolean;
        activityDate?: string;
        message?: string;
      }>;
      getSyncStatus: () => Promise<{
        ok: boolean;
        message?: string;
        linked?: boolean;
        linkedProviders?: Array<"anilist" | "mal">;
        provider?: "anilist" | "mal" | null;
        providerLabel?: string | null;
        syncTargetsLabel?: string | null;
        autoSyncEnabled?: boolean;
        pendingCount?: number;
        lastSuccessfulPulls?: Partial<Record<"anilist" | "mal", string>>;
      }>;
      setAutoSync: (enabled: boolean) => Promise<{
        ok: boolean;
        message?: string;
        linked?: boolean;
        linkedProviders?: Array<"anilist" | "mal">;
        provider?: "anilist" | "mal" | null;
        providerLabel?: string | null;
        syncTargetsLabel?: string | null;
        autoSyncEnabled?: boolean;
        pendingCount?: number;
      }>;
      runSyncNow: () => Promise<{
        ok: boolean;
        message: string;
        synced?: number;
        failed?: number;
        excluded?: number;
        pending?: number;
      }>;
      pullFromAniList: () => Promise<ImportPayload & {
        ok: boolean;
        queued?: boolean;
        partial?: boolean;
        message: string;
        summary?: {
          sourceUsername: string;
          totalFound: number;
          selectedStatuses: string[];
          selectedAnimeIds: number[];
          imported: number;
          created: number;
          updated: number;
          skipped: number;
        };
      }>;
      pullFromMal: () => Promise<ImportPayload & {
        ok: boolean;
        queued?: boolean;
        partial?: boolean;
        message: string;
        summary?: {
          sourceUsername: string;
          totalFound: number;
          selectedStatuses: string[];
          selectedAnimeIds: number[];
          imported: number;
          created: number;
          updated: number;
          skipped: number;
          mapped?: number;
          unmapped?: number;
        };
      }>;
      cancelProviderPull?: (provider: "anilist" | "mal") => Promise<{ ok: boolean; cancelled?: boolean; message?: string }>;
      onSyncProgress: (callback: (progress: SyncProgressEvent) => void) => () => void;
      onAutoSyncComplete: (callback: (result: AutoSyncCompleteEvent) => void) => () => void;
      getSyncActivity: () => Promise<{
        ok: boolean;
        message?: string;
        pending?: SyncActivityItem[];
        completed?: SyncActivityItem[];
        failed?: SyncActivityItem[];
        pulled?: SyncActivityItem[];
        excluded?: SyncActivityItem[];
      }>;
      restoreSyncExclusion: (payload: {
        id?: number | string;
        provider: "anilist" | "mal";
        mediaType: MediaType;
        mediaId: number;
      }) => Promise<{ ok: boolean; message: string }>;
      excludeSyncEntry: (payload: {
        id?: number | string;
        provider: "anilist" | "mal";
        mediaType: MediaType;
        mediaId: number;
      }) => Promise<{ ok: boolean; message: string }>;
      getAnimeDetails: (id: number) => Promise<AnimeMedia>;
      getMediaPeople: (type: MediaType, id: number, kind: 'character' | 'staff', page?: number) => Promise<MediaPeoplePage>;
      getAnimeFranchiseStartDate: (id: number) => Promise<{
        franchiseStartDate: AnimeMedia["franchiseStartDate"];
      }>;
      getMediaDetails: (mediaType: MediaType, id: number) => Promise<AnimeMedia>;
      getCharacterDetails: (id: number) => Promise<PersonDetails>;
      getStaffDetails: (id: number) => Promise<PersonDetails>;
      cacheMinimalAnime: (media: AnimeMedia) => Promise<{ ok: boolean; message?: string }>;
      cacheMinimalManga: (media: AnimeMedia) => Promise<{ ok: boolean; message?: string }>;

      register: (username: string, password: string) => Promise<AuthResponse>;
      login: (username: string, password: string) => Promise<AuthResponse>;
      startAniListLogin: (username?: string, options?: { signal?: AbortSignal }) => Promise<
        AuthResponse & {
          needsProfile?: boolean;
          needsUsername?: boolean;
          signupToken?: string;
          providerUsername?: string;
          importPending?: boolean;
          anilist?: {
            id: number;
            username: string;
          };
          suggestedUsername?: string;
          import?: {
            ok: boolean;
            message: string;
          };
        }
      >;
      completeAniListLogin: (username: string, signupToken?: string) => Promise<
        AuthResponse & {
          importPending?: boolean;
          import?: {
            ok: boolean;
            message: string;
          };
        }
      >;
      startMalLogin: (username?: string, options?: { signal?: AbortSignal }) => Promise<
        AuthResponse & {
          needsProfile?: boolean;
          needsUsername?: boolean;
          signupToken?: string;
          providerUsername?: string;
          importPending?: boolean;
          mal?: {
            id: number;
            username: string;
          };
          suggestedUsername?: string;
          import?: {
            ok: boolean;
            message: string;
          };
        }
      >;
      completeMalLogin: (username: string, signupToken?: string) => Promise<
        AuthResponse & {
          importPending?: boolean;
          import?: {
            ok: boolean;
            message: string;
          };
        }
      >;
      getAniListLinkStatus: () => Promise<{
        ok: boolean;
        message?: string;
        linked: boolean;
        account?: AniListLinkedAccount | null;
        localCredentialsConfirmed?: boolean | null;
      }>;
      linkAniListAccount: () => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        account?: AniListLinkedAccount | null;
        needsConflictResolution?: boolean;
        conflict?: {
          anilistUserId: number;
          anilistUsername: string;
          sourceUser: {
            id: number;
            username: string;
          } | null;
          targetUser: {
            id: number;
            username: string;
          };
        };
        import?: {
          ok: boolean;
          message: string;
        };
      }>;
      resolveAniListLinkConflict: (action: "transfer" | "merge") => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        account?: AniListLinkedAccount | null;
        resolution?: "transfer" | "merge";
        mergeSummary?: {
          movedEntries: number;
        } | null;
      }>;
      unlinkAniListAccount: (password: string) => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        needsLocalPassword?: boolean;
        localCredentialsConfirmed?: boolean;
      }>;
      getMalLinkStatus: () => Promise<{
        ok: boolean;
        message?: string;
        linked: boolean;
        account?: MalLinkedAccount | null;
        localCredentialsConfirmed?: boolean | null;
      }>;
      linkMalAccount: () => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        account?: MalLinkedAccount | null;
        needsConflictResolution?: boolean;
        conflict?: {
          malUserId: number;
          malUsername: string;
          sourceUser: {
            id: number;
            username: string;
          } | null;
          targetUser: {
            id: number;
            username: string;
          };
        };
      }>;
      resolveMalLinkConflict: (action: "transfer" | "merge") => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        account?: MalLinkedAccount | null;
        resolution?: "transfer" | "merge";
        mergeSummary?: {
          movedEntries: number;
        } | null;
      }>;
      unlinkMalAccount: (password: string) => Promise<{
        ok: boolean;
        message: string;
        linked: boolean;
        needsLocalPassword?: boolean;
        localCredentialsConfirmed?: boolean;
      }>;
      getRecoveryEmail: () => Promise<{ ok: boolean; message?: string; configured?: boolean; email?: string | null; pendingEmail?: string | null; pendingCode?: boolean; resendAt?: string | null }>;
      getProfilePicture?: (includeHistory?: boolean) => Promise<{ ok: boolean; message?: string; profilePicture?: string | null; recentProfilePictures?: string[] }>;
      setProfilePicture?: (picture: string | null) => Promise<{ ok: boolean; message?: string; profilePicture?: string | null; recentProfilePictures?: string[] }>;
      removeRecentProfilePicture?: (picture: string) => Promise<{ ok: boolean; message?: string; recentProfilePictures?: string[] }>;
      setRecoveryEmail: (email: string, password: string) => Promise<{ ok: boolean; message: string }>;
      verifyRecoveryEmailCode: (code: string) => Promise<{ ok: boolean; message: string }>;
      resendRecoveryEmailCode: () => Promise<{ ok: boolean; message: string; resendAt?: string }>;
      verifyRecoveryEmail: (token: string) => Promise<{ ok: boolean; message: string }>;
      requestPasswordReset: (email: string) => Promise<{ ok: boolean; message: string }>;
      resetPassword: (token: string, password: string) => Promise<{ ok: boolean; message: string }>;
      changePassword: (currentPassword: string, newPassword: string) => Promise<{ ok: boolean; message: string }>;
      setPasswordAndUnlink?: (provider: 'anilist' | 'mal', password: string) => Promise<{ ok: boolean; message: string }>;
      setLocalPassword: (password: string) => Promise<{
        ok: boolean;
        message: string;
        localCredentialsConfirmed?: boolean;
      }>;
      logout: () => Promise<{ ok: boolean; message: string }>;
      exportAccountData: () => Promise<{ ok: boolean; message?: string; export?: unknown }>;
      deleteAccount: (usernameConfirmation: string, password: string) => Promise<{ ok: boolean; message: string }>;
      getSession: () => Promise<SessionResponse>;

      setTutorialDismissed: (dismissed: boolean) => Promise<{
        ok: boolean;
        message: string;
        user: AuthUser | null;
      }>;

      getMyList: () => Promise<{
        ok: boolean;
        message?: string;
        entries: TrackedAnimeEntry[];
      }>;

      getMyListEntry: (animeId: number) => Promise<{
        ok: boolean;
        message?: string;
        entry: TrackedAnimeEntry | null;
      }>;

      saveMyListEntry: (
        animeId: number,
        data: {
          status?: string;
          isFavorite?: boolean;
          progress?: number;
          score?: number | null;
          notes?: string | null;
          startedAt?: string | null;
          completedAt?: string | null;
          isRewatching?: boolean;
          activeRewatchStartedAt?: string | null;
          rewatchStartedAt?: string | null;
          rewatchCompletedAt?: string | null;
          repeatCount?: number;
        }
      ) => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedAnimeEntry;
      }>;

      removeMyListEntry: (animeId: number) => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedAnimeEntry;
      }>;
      resolveMyListConflict: (animeId: number, choice: "cloud" | "device") => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedAnimeEntry | null;
      }>;

      getMyMangaList: () => Promise<{
        ok: boolean;
        message?: string;
        entries: TrackedMangaEntry[];
      }>;

      getMyMangaListEntry: (mangaId: number) => Promise<{
        ok: boolean;
        message?: string;
        entry: TrackedMangaEntry | null;
      }>;

      saveMyMangaListEntry: (
        mangaId: number,
        data: {
          status?: string;
          isFavorite?: boolean;
          progress?: number;
          volumeProgress?: number;
          score?: number | null;
          notes?: string | null;
          startedAt?: string | null;
          completedAt?: string | null;
          isRereading?: boolean;
          repeatCount?: number;
        }
      ) => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedMangaEntry;
      }>;

      removeMyMangaListEntry: (mangaId: number) => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedMangaEntry;
      }>;
      resolveMyMangaListConflict: (mangaId: number, choice: "cloud" | "device") => Promise<{
        ok: boolean;
        message: string;
        entry?: TrackedMangaEntry | null;
      }>;

      clearMyList: (options?: { queueProviderDeletion?: boolean }) => Promise<{
        ok: boolean;
        message: string;
        removedCount?: number;
        animeRemovedCount?: number;
        mangaRemovedCount?: number;
      }>;

      clearMyMangaList: (options?: { queueProviderDeletion?: boolean }) => Promise<{
        ok: boolean;
        message: string;
        removedCount?: number;
        animeRemovedCount?: number;
        mangaRemovedCount?: number;
      }>;

      clearAllMediaLists: (options?: { queueProviderDeletion?: boolean }) => Promise<{
        ok: boolean;
        message: string;
        removedCount?: number;
        animeRemovedCount?: number;
        mangaRemovedCount?: number;
      }>;

      exportLocalBackup: (preferenceBundle?: {
        portablePreferences?: unknown;
        desktopPreferences?: unknown;
      }) => Promise<SeenaryBackup>;

      importLocalBackup: (backup: unknown) => Promise<{
        ok: boolean;
        message: string;
        imported?: number;
        animeImported?: number;
        mangaImported?: number;
        skipped?: number;
        settings?: unknown;
        portablePreferences?: unknown;
        desktopPreferences?: unknown;
        backupVersion?: number;
        preferencesRestored?: boolean;
        syncFailuresRestored?: number;
        pendingDeletionsRestored?: number;
      }>;
      repairCachedData: () => Promise<{
        ok: boolean;
        message: string;
        removedDetails?: number;
        removedMedia?: number;
        clearedWebCache?: boolean;
        restartRecommended?: boolean;
      }>;
    };
    desktopUpdater?: {
      checkForUpdates?: () => Promise<{
        ok: boolean;
        updateAvailable?: boolean;
        info?: DesktopUpdateInfo | null;
        message?: string;
      }>;
      onUpdateAvailable: (callback: (info: DesktopUpdateInfo) => void) => () => void;
      onUpdateDownloading: (
        callback: (progress: {
          percent?: number;
          transferred?: number;
          total?: number;
          bytesPerSecond?: number;
        }) => void
      ) => () => void;
      onUpdateDownloaded: (callback: (info: DesktopUpdateInfo) => void) => () => void;
      onUpdateError: (callback: (error: { message?: string }) => void) => () => void;
      downloadUpdate: () => Promise<{ ok: boolean; manual?: boolean; message?: string }>;
      installUpdate: () => Promise<{ ok: boolean; message?: string }>;
      remindLater: () => Promise<{ ok: boolean }>;
      getState: () => Promise<{
        ok: boolean;
        available?: boolean;
        manualDownload?: boolean;
        checking: boolean;
        downloading: boolean;
        intervalMs: number;
        availableUpdate?: DesktopUpdateInfo | null;
        downloadedUpdate?: DesktopUpdateInfo | null;
      }>;
    };
    desktopMaintenance?: {
      repairCaches: () => Promise<{
        ok: boolean;
        clearedWebCache: boolean;
        message?: string;
      }>;
      restartApp: () => void;
    };
    desktopShortcuts?: {
      getHideShowShortcut: () => Promise<{
        ok: boolean;
        enabled: boolean;
        accelerator: string;
        defaultAccelerator?: string;
        registrationMethod?: "native" | "unavailable";
        registered?: boolean;
        message?: string;
      }>;
      setHideShowShortcut: (payload: {
        enabled: boolean;
        accelerator: string;
      }) => Promise<{
        ok: boolean;
        enabled: boolean;
        accelerator: string;
        registered?: boolean;
        message?: string;
      }>;
      setShortcutRecordingActive: (active: boolean) => Promise<{
        ok: boolean;
        active: boolean;
        message?: string;
      }>;
    };
    desktopStartup?: {
      getStartupSetting: () => Promise<{
        ok: boolean;
        available: boolean;
        openAtLogin: boolean;
        wasOpenedAtLogin?: boolean;
        message?: string;
      }>;
      setStartupSetting: (enabled: boolean) => Promise<{
        ok: boolean;
        available: boolean;
        openAtLogin: boolean;
        wasOpenedAtLogin?: boolean;
        message?: string;
      }>;
    };
    desktopEnvironment?: {
      getInfo: () => Promise<{
        ok: boolean;
        platform: string;
        architecture: string;
        displayBackend: "wayland" | "x11" | "other" | "unknown";
        desktopEnvironment: string | null;
        sessionType: string | null;
        ozonePlatform: string;
        capabilities: {
          exactWindowPositioning: boolean;
          liveWindowResize: "supported" | "verify";
          globalShortcuts: "native" | "unavailable";
          launchAtLogin: boolean;
        };
      }>;
    };
    desktopWindow?: {
      closeApp: () => void;
      onFocusSearch: (callback: () => void) => () => void;
      getWindowState: () => Promise<{
        ok: boolean;
        preset?: "compact" | "balanced" | "cinematic" | "custom";
        message?: string;
        bounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
        customBounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
        presets?: Array<{
          id: "compact" | "balanced" | "cinematic";
          width: number;
          height: number;
        }>;
        capabilities?: {
          exactPositioning: boolean;
          liveResize: "supported" | "verify";
        };
      }>;
      setWindowPreset: (preset: "compact" | "balanced" | "cinematic") => Promise<{
        ok: boolean;
        preset?: "compact" | "balanced" | "cinematic" | "custom";
        message?: string;
        bounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
        customBounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
      }>;
      setCustomBounds: (bounds: { width: number; height: number }) => Promise<{
        ok: boolean;
        preset?: "custom";
        message?: string;
        minimum?: {
          width: number;
          height: number;
        };
        bounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
        customBounds?: {
          x: number;
          y: number;
          width: number;
          height: number;
        } | null;
      }>;
      onWindowStateChanged: (
        callback: (state: {
          ok: boolean;
          preset?: "compact" | "balanced" | "cinematic" | "custom";
          bounds?: {
            x: number;
            y: number;
            width: number;
            height: number;
          } | null;
          customBounds?: {
            x: number;
            y: number;
            width: number;
            height: number;
          } | null;
        }) => void
      ) => () => void;
    };
    desktopDiagnostics?: { getInfo: () => Promise<Record<string, unknown>> };
    desktopLaunchTiming?: { mark: (event: string) => void; waitForApi?: () => Promise<void> };
    desktopLibrary?: {
      update: (state: { signedIn: boolean; watching: Array<{ id: number; type: "ANIME" | "MANGA"; title: string }>; recent: Array<{ id: number; type: "ANIME" | "MANGA"; title: string }>; continueWatching: { id: number; type: "ANIME" | "MANGA"; title: string } | null }) => void;
      onNavigate: (callback: (action: { action: "watching" } | { action: "title"; id: number; type: "ANIME" | "MANGA" }) => void) => () => void;
    };
    desktopConfig?: {
      getLayoutOrders: (userId: number) => Promise<{
        ok: boolean;
        message?: string;
        personalLayoutOrder?: string[];
        mangaPersonalLayoutOrder?: string[];
        discoverGridLayout?: Array<{ id: string; columns: number; rows: number }>;
        discoverHiddenSections?: string[];
        discoverLayoutOrder?: string[];
        myListSectionOrder?: string[];
        mangaMyListSectionOrder?: string[];
        personalGridLayout?: Array<{ id: string; columns: number; rows: number; orientation?: "horizontal" | "vertical"; hidden?: boolean }>;
        mangaPersonalGridLayout?: Array<{ id: string; columns: number; rows: number; orientation?: "horizontal" | "vertical"; hidden?: boolean }>;
      }>;
      setLayoutOrders: (
        userId: number,
        layouts: {
          personalLayoutOrder?: string[];
          mangaPersonalLayoutOrder?: string[];
          discoverGridLayout?: Array<{ id: string; columns: number; rows: number }>;
        discoverHiddenSections?: string[];
        discoverLayoutOrder?: string[];
          myListSectionOrder?: string[];
          mangaMyListSectionOrder?: string[];
          personalGridLayout?: Array<{ id: string; columns: number; rows: number; orientation?: "horizontal" | "vertical"; hidden?: boolean }>;
          mangaPersonalGridLayout?: Array<{ id: string; columns: number; rows: number; orientation?: "horizontal" | "vertical"; hidden?: boolean }>;
        }
      ) => {
        ok: boolean;
        message?: string;
        personalLayoutOrder?: string[];
        mangaPersonalLayoutOrder?: string[];
        discoverGridLayout?: Array<{ id: string; columns: number; rows: number }>;
        discoverHiddenSections?: string[];
        discoverLayoutOrder?: string[];
        myListSectionOrder?: string[];
        mangaMyListSectionOrder?: string[];
      };
      deleteLayoutOrders: (userId: number) => Promise<{ ok: boolean; message?: string }>;
    };
    systemLocale?: {
      locale: string | null;
      locales: string[];
      regionalFormat?: {
        localeName?: string | null;
        shortDate?: string | null;
        longDate?: string | null;
        shortTime?: string | null;
        longTime?: string | null;
        is24Hour?: boolean;
        amDesignator?: string | null;
        pmDesignator?: string | null;
        dateSeparator?: string | null;
        timeSeparator?: string | null;
      } | null;
    };
  }
}
