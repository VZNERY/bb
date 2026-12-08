import type {
  PluginSidebarThread,
  PluginSidebarThreadIndicator,
} from "@get-bb/plugin-sdk/app";

export type ActiveThreadLabel = "needs-you" | "working" | "recent";

export const ACTIVE_THREAD_SECTION_LABELS: Record<ActiveThreadLabel, string> = {
  "needs-you": "Needs you",
  working: "Working",
  recent: "Recent",
};

export const ACTIVE_THREAD_LABEL_ORDER: readonly ActiveThreadLabel[] = [
  "needs-you",
  "working",
  "recent",
];

export const ACTIVE_THREAD_RECENT_WINDOW_MS = 24 * 60 * 60 * 1000;

export const ACTIVE_THREAD_RECENT_LIMIT = 6;

const ALIAS_PREFIX = "active-thread";

export function activeThreadAliasKey(
  label: ActiveThreadLabel,
  threadId: string,
): string {
  return `${ALIAS_PREFIX}/${label}/${threadId}`;
}

const NEEDS_YOU_INDICATORS: ReadonlySet<PluginSidebarThreadIndicator> = new Set(
  ["waiting-for-input", "unread-error", "queued-failed"],
);

const WORKING_INDICATORS: ReadonlySet<PluginSidebarThreadIndicator> = new Set([
  "runtime",
  "workflow",
  "background-agent",
  "background-command",
  "plan-mode",
  "working-draft",
  "queued-waiting",
]);

const BUSY_STATUSES: ReadonlySet<PluginSidebarThread["status"]> = new Set([
  "starting",
  "active",
  "stopping",
]);

const RUNNING_RUNTIME_STATUSES: ReadonlySet<
  PluginSidebarThread["runtimeStatus"]
> = new Set(["starting", "active", "stopping", "provisioning"]);

function hasLiveActivity(thread: PluginSidebarThread): boolean {
  const activity = thread.activity;
  return (
    activity.workflows > 0 ||
    activity.backgroundAgents > 0 ||
    activity.backgroundCommands > 0 ||
    activity.planMode > 0
  );
}

export function isThreadWorking(thread: PluginSidebarThread): boolean {
  return (
    BUSY_STATUSES.has(thread.status) ||
    RUNNING_RUNTIME_STATUSES.has(thread.runtimeStatus) ||
    hasLiveActivity(thread) ||
    WORKING_INDICATORS.has(thread.indicator)
  );
}

export function isThreadNeedingYou(thread: PluginSidebarThread): boolean {
  return (
    thread.hasPendingInteraction ||
    thread.queuedWork === "failed" ||
    NEEDS_YOU_INDICATORS.has(thread.indicator)
  );
}

export interface ClassifyOptions {
  now: number;

  recentWindowMs?: number;
}

export function classifyActiveThread(
  thread: PluginSidebarThread,
  options: ClassifyOptions,
): ActiveThreadLabel | null {
  if (thread.isArchived || thread.isHidden || thread.parentThreadId !== null) {
    return null;
  }
  if (isThreadNeedingYou(thread)) return "needs-you";
  if (isThreadWorking(thread)) return "working";

  const windowMs = options.recentWindowMs ?? ACTIVE_THREAD_RECENT_WINDOW_MS;
  const changedRecently =
    thread.experimental_statusChangedAt > 0 &&
    options.now - thread.experimental_statusChangedAt <= windowMs;
  if (thread.isUnread || changedRecently) return "recent";

  return null;
}

interface ActiveThreadDismissal {
  at: number;
  awaitingSettlement: boolean;
}
export type ActiveThreadDismissals = Readonly<
  Record<string, ActiveThreadDismissal>
>;
export function dismissActiveThread(
  dismissals: ActiveThreadDismissals,
  thread: PluginSidebarThread,
): ActiveThreadDismissals {
  return {
    ...dismissals,
    [thread.id]: {
      at: thread.experimental_statusChangedAt,
      awaitingSettlement: BUSY_STATUSES.has(thread.status),
    },
  };
}
export function isDismissed(
  thread: PluginSidebarThread,
  dismissals: ActiveThreadDismissals,
): boolean {
  const snapshot = dismissals[thread.id];
  if (snapshot === undefined) return false;
  if (thread.experimental_statusChangedAt <= snapshot.at) return true;
  return !(
    thread.status === "starting" ||
    (thread.status === "active" && !snapshot.awaitingSettlement)
  );
}

export function pruneDismissals(
  dismissals: ActiveThreadDismissals,
  threads: readonly PluginSidebarThread[],
): ActiveThreadDismissals {
  const byId = new Map(threads.map((thread) => [thread.id, thread]));
  let changed = false;
  const next: Record<string, ActiveThreadDismissal> = {};
  for (const [threadId, snapshot] of Object.entries(dismissals)) {
    const thread = byId.get(threadId);
    if (!thread || thread.isArchived || !isDismissed(thread, dismissals)) {
      changed = true;
      continue;
    }
    if (
      snapshot.awaitingSettlement &&
      (thread.status === "idle" || thread.status === "error") &&
      thread.experimental_statusChangedAt > snapshot.at
    ) {
      changed = true;
      next[threadId] = {
        at: thread.experimental_statusChangedAt,
        awaitingSettlement: false,
      };
    } else {
      next[threadId] = snapshot;
    }
  }
  return changed ? next : dismissals;
}
export interface ActiveThreadSection {
  label: ActiveThreadLabel;
  title: string;
  threads: readonly PluginSidebarThread[];
}

export interface ActiveThreadsSelection {
  sections: readonly ActiveThreadSection[];
  total: number;
}

export interface SelectActiveThreadsOptions extends ClassifyOptions {
  dismissals?: ActiveThreadDismissals;
  recentLimit?: number;
}

function attentionSortKey(thread: PluginSidebarThread): number {
  return Math.max(
    thread.latestAttentionAt,
    thread.experimental_statusChangedAt,
  );
}

export function selectActiveThreads(
  threads: readonly PluginSidebarThread[],
  options: SelectActiveThreadsOptions,
): ActiveThreadsSelection {
  const dismissals = options.dismissals ?? {};
  const recentLimit = options.recentLimit ?? ACTIVE_THREAD_RECENT_LIMIT;
  const buckets: Record<ActiveThreadLabel, PluginSidebarThread[]> = {
    "needs-you": [],
    working: [],
    recent: [],
  };

  for (const thread of threads) {
    const label = classifyActiveThread(thread, options);
    if (label === null) continue;
    if (isDismissed(thread, dismissals)) continue;
    buckets[label].push(thread);
  }

  const sections: ActiveThreadSection[] = [];
  let total = 0;
  for (const label of ACTIVE_THREAD_LABEL_ORDER) {
    let rows = buckets[label];
    if (rows.length === 0) continue;
    rows = [...rows].sort(
      (left, right) => attentionSortKey(right) - attentionSortKey(left),
    );
    if (label === "recent" && rows.length > recentLimit) {
      rows = rows.slice(0, recentLimit);
    }
    sections.push({
      label,
      title: ACTIVE_THREAD_SECTION_LABELS[label],
      threads: rows,
    });
    total += rows.length;
  }

  return { sections, total };
}
