import { describe, expect, it } from "vitest";
import { makeSidebarThread } from "./fixtures.js";
import {
  activeThreadAliasKey,
  classifyActiveThread,
  dismissActiveThread,
  isDismissed,
  pruneDismissals,
  selectActiveThreads,
  ACTIVE_THREAD_RECENT_WINDOW_MS,
} from "./active-threads.js";

const NOW = 1_000_000;

describe("classifyActiveThread", () => {
  it("labels a thread blocked on the user as needs-you", () => {
    const thread = makeSidebarThread({
      id: "thr_block",
      hasPendingInteraction: true,
      indicator: "waiting-for-input",
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("needs-you");
  });

  it("labels a failed queued send as needs-you", () => {
    const thread = makeSidebarThread({ id: "thr_q", queuedWork: "failed" });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("needs-you");
  });

  it("labels a genuinely running thread as working", () => {
    const thread = makeSidebarThread({
      id: "thr_run",
      status: "active",
      runtimeStatus: "active",
      indicator: "runtime",
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("working");
  });

  it("labels background activity as working", () => {
    const thread = makeSidebarThread({
      id: "thr_bg",
      activity: { backgroundAgents: 1 },
      indicator: "background-agent",
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("working");
  });

  it("never lists child threads", () => {
    const child = makeSidebarThread({
      id: "thr_child",
      parentThreadId: "thr_parent",
      status: "active",
      runtimeStatus: "active",
      indicator: "runtime",
    });
    expect(classifyActiveThread(child, { now: NOW })).toBeNull();
  });

  it("prefers needs-you over working", () => {
    const thread = makeSidebarThread({
      id: "thr_both",
      status: "active",
      hasPendingInteraction: true,
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("needs-you");
  });

  it("labels an unread outcome as recent", () => {
    const thread = makeSidebarThread({
      id: "thr_unread",
      lastReadAt: 0,
      latestAttentionAt: NOW - 10,
      indicator: "unread-success",
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("recent");
  });

  it("labels recent durable work as recent", () => {
    const thread = makeSidebarThread({
      id: "thr_recent",
      lastReadAt: 10,
      latestAttentionAt: 5,
      experimental_statusChangedAt: NOW - 1000,
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBe("recent");
  });

  it("does not treat a mere visit (old work, read) as recent", () => {
    const thread = makeSidebarThread({
      id: "thr_visit",
      lastReadAt: NOW,
      latestAttentionAt: 5,
      experimental_statusChangedAt: NOW - ACTIVE_THREAD_RECENT_WINDOW_MS - 1,
    });
    expect(classifyActiveThread(thread, { now: NOW })).toBeNull();
  });

  it("never classifies archived or hidden threads", () => {
    const archived = makeSidebarThread({
      id: "thr_arch",
      archivedAt: 1,
      hasPendingInteraction: true,
    });
    const hidden = makeSidebarThread({
      id: "thr_hidden",
      isHidden: true,
      status: "active",
    });
    expect(classifyActiveThread(archived, { now: NOW })).toBeNull();
    expect(classifyActiveThread(hidden, { now: NOW })).toBeNull();
  });
});

describe("dismissal lifecycle", () => {
  it("hides a thread after dismissal without later work", () => {
    const thread = makeSidebarThread({
      id: "thr_d",
      status: "active",
      experimental_statusChangedAt: 500,
    });
    const dismissals = dismissActiveThread({}, thread);
    expect(isDismissed(thread, dismissals)).toBe(true);
  });

  it("keeps a thread dismissed through reading and renaming (no status change)", () => {
    const thread = makeSidebarThread({
      id: "thr_d2",
      status: "active",
      experimental_statusChangedAt: 500,
      updatedAt: 500,
    });
    const dismissals = dismissActiveThread({}, thread);
    const afterReadRename = {
      ...thread,
      updatedAt: 900,
      lastReadAt: 900,
      title: "Renamed",
    };
    expect(isDismissed(afterReadRename, dismissals)).toBe(true);
  });

  it("stays hidden through the same run and reappears on the next dispatch", () => {
    const starting = makeSidebarThread({
      id: "thr_d3",
      status: "starting",
      experimental_statusChangedAt: 500,
    });
    const dismissals = dismissActiveThread({}, starting);
    const active = {
      ...starting,
      status: "active" as const,
      experimental_statusChangedAt: 600,
    };
    const idle = {
      ...starting,
      status: "idle" as const,
      experimental_statusChangedAt: 700,
    };
    expect(isDismissed(active, dismissals)).toBe(true);
    expect(isDismissed(idle, dismissals)).toBe(true);
    const settled = pruneDismissals(dismissals, [idle]);
    expect(isDismissed(idle, settled)).toBe(true);
    expect(
      isDismissed({ ...active, experimental_statusChangedAt: 800 }, settled),
    ).toBe(false);
    expect(
      isDismissed(
        { ...starting, experimental_statusChangedAt: 800 },
        dismissals,
      ),
    ).toBe(false);
  });

  it("drops dismissals for archived or re-surfaced threads", () => {
    const dismissed = makeSidebarThread({
      id: "thr_keep",
      experimental_statusChangedAt: 500,
    });
    const archivedNow = makeSidebarThread({
      id: "thr_gone",
      archivedAt: 1,
      experimental_statusChangedAt: 500,
    });
    const resurfaced = makeSidebarThread({
      id: "thr_up",
      status: "starting",
      experimental_statusChangedAt: 2000,
    });
    const dismissals = {
      thr_keep: { at: 500, awaitingSettlement: false },
      thr_gone: { at: 500, awaitingSettlement: false },
      thr_up: { at: 500, awaitingSettlement: false },
      thr_absent: { at: 500, awaitingSettlement: false },
    };
    const pruned = pruneDismissals(dismissals, [
      dismissed,
      archivedNow,
      resurfaced,
    ]);
    expect(pruned).toEqual({
      thr_keep: { at: 500, awaitingSettlement: false },
    });
  });
});

describe("selectActiveThreads", () => {
  it("groups, orders, and de-duplicates rows by highest precedence", () => {
    const needsYou = makeSidebarThread({
      id: "thr_needs",
      hasPendingInteraction: true,
      latestAttentionAt: 100,
    });
    const working = makeSidebarThread({
      id: "thr_work",
      status: "active",
      latestAttentionAt: 50,
    });
    const recent = makeSidebarThread({
      id: "thr_recent",
      experimental_statusChangedAt: NOW - 5,
    });
    const idle = makeSidebarThread({
      id: "thr_idle",
      experimental_statusChangedAt: NOW - ACTIVE_THREAD_RECENT_WINDOW_MS - 1,
      lastReadAt: NOW,
      latestAttentionAt: 1,
    });
    const selection = selectActiveThreads([idle, recent, working, needsYou], {
      now: NOW,
    });
    expect(selection.sections.map((section) => section.label)).toEqual([
      "needs-you",
      "working",
      "recent",
    ]);
    expect(selection.total).toBe(3);
    expect(selection.sections[0]?.threads[0]?.id).toBe("thr_needs");
  });

  it("omits dismissed rows but still shows active siblings", () => {
    const dismissedThread = makeSidebarThread({
      id: "thr_dismissed",
      status: "active",
      experimental_statusChangedAt: 500,
    });
    const liveThread = makeSidebarThread({
      id: "thr_live",
      status: "active",
    });
    const dismissals = dismissActiveThread({}, dismissedThread);
    const selection = selectActiveThreads([dismissedThread, liveThread], {
      now: NOW,
      dismissals,
    });
    const workingIds =
      selection.sections
        .find((section) => section.label === "working")
        ?.threads.map((thread) => thread.id) ?? [];
    expect(workingIds).toEqual(["thr_live"]);
  });

  it("caps the Recent section", () => {
    const rows = Array.from({ length: 10 }, (_, index) =>
      makeSidebarThread({
        id: `thr_recent_${index}`,
        experimental_statusChangedAt: NOW - index,
      }),
    );
    const selection = selectActiveThreads(rows, {
      now: NOW,
      recentLimit: 3,
    });
    const recent = selection.sections.find(
      (section) => section.label === "recent",
    );
    expect(recent?.threads).toHaveLength(3);
  });

  it("produces unique alias render keys per section", () => {
    expect(activeThreadAliasKey("needs-you", "thr_x")).toBe(
      "active-thread/needs-you/thr_x",
    );
    expect(activeThreadAliasKey("recent", "thr_x")).not.toBe(
      activeThreadAliasKey("needs-you", "thr_x"),
    );
  });
});
