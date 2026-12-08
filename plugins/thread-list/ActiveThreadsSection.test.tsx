// @vitest-environment jsdom
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PluginThreadListProps } from "@get-bb/plugin-sdk/app";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";
import { makePluginProject, makeSidebarThread } from "./app/model/fixtures.js";
import {
  resetPreferencesSyncForTest,
  setPreferencesMirrorStorageForTest,
} from "./app/preferences/preferences-sync.js";
import { defaultPreferences } from "./shared/preferences.js";

const app = await loadPluginApp(() => import("./app"));
const registration = app.threadLists[0];
if (!registration) throw new Error("thread-list slot not registered");

const PROJECT_ID = "proj_personal";
const NOW = Date.now();

const NEEDS_YOU = makeSidebarThread({
  id: "thr_needs",
  projectId: PROJECT_ID,
  title: "Needs you thread",
  hasPendingInteraction: true,
  indicator: "waiting-for-input",
});
const WORKING = makeSidebarThread({
  id: "thr_working",
  projectId: PROJECT_ID,
  title: "Working thread",
  status: "active",
  runtimeStatus: "active",
  indicator: "runtime",
});
const RECENT = makeSidebarThread({
  id: "thr_recent",
  projectId: PROJECT_ID,
  title: "Recent thread",
  experimental_statusChangedAt: NOW - 1000,
});
const ARCHIVED = makeSidebarThread({
  id: "thr_archived",
  projectId: PROJECT_ID,
  title: "Archived thread",
  archivedAt: NOW - 1000,
  hasPendingInteraction: true,
});

const CHILD = makeSidebarThread({
  id: "thr_child",
  projectId: PROJECT_ID,
  title: "Child thread",
  parentThreadId: "thr_working",
  status: "active",
  runtimeStatus: "active",
  indicator: "runtime",
});
const THREADS = [NEEDS_YOU, WORKING, RECENT, ARCHIVED, CHILD];

const scrollElement = document.createElement("div");

function props(): PluginThreadListProps {
  return {
    activeThreadId: null,
    activeProjectId: PROJECT_ID,
    isCompactViewport: false,
    experimental_scrollElement: scrollElement,
    onNavigate: () => undefined,
  };
}

async function mount(preferences: Record<string, unknown>) {
  setPreferencesMirrorStorageForTest(null);
  return act(async () =>
    renderSlot(registration, props(), {
      sidebarThreads: {
        projects: [
          makePluginProject({
            id: PROJECT_ID,
            name: "Personal",
            isPersonal: true,
          }),
        ],
        sections: [],
        threads: THREADS,
      },
      rpc: {
        listPreferences: () => ({
          preferences: { ...defaultPreferences(), ...preferences },
        }),
        setPreference: (input: unknown) => input,
      },
    }),
  );
}

afterEach(() => {
  cleanup();
  resetPreferencesSyncForTest();
  setPreferencesMirrorStorageForTest(undefined);
});

describe("ActiveThreadsSection", () => {
  it("is hidden when the preference is off", async () => {
    const { container } = await mount({ showActiveThreads: false });
    expect(
      container.querySelector(
        "[data-sidebar-section-id='active-threads-view']",
      ),
    ).toBeNull();
  });

  it("uses one native, collapsible section with native rows", async () => {
    const { container } = await mount({ showActiveThreads: true });
    const section = container.querySelector(
      "[data-sidebar-section-id='active-threads-view']",
    );
    if (!(section instanceof HTMLElement))
      throw new Error("Active section not rendered");
    expect(within(section).getByText("Active")).toBeTruthy();
    expect(within(section).queryByText("Recent")).toBeNull();
    expect(within(section).queryByText("Needs you")).toBeNull();
    expect(within(section).queryByText("Working")).toBeNull();
    expect(
      section.querySelectorAll("a[data-sidebar-active-thread-alias]"),
    ).toHaveLength(3);
    expect(
      section.querySelectorAll("[data-sidebar-thread-shortcut-target]"),
    ).toHaveLength(0);
    fireEvent.click(
      within(section).getByRole("button", { name: "Collapse Active section" }),
    );
    expect(
      within(section).getByRole("button", { name: "Expand Active section" }),
    ).toBeTruthy();
    expect(
      section.querySelector("a[data-sidebar-active-thread-alias]"),
    ).toBeNull();
  });

  it("removes a shortcut from its native context menu without removing the original", async () => {
    const { container } = await mount({ showActiveThreads: true });
    const alias = container.querySelector(
      `a[data-sidebar-active-thread-alias='${WORKING.id}']`,
    );
    if (!alias) throw new Error("Working thread shortcut not rendered");
    fireEvent.contextMenu(alias);
    fireEvent.click(
      await screen.findByRole("menuitem", { name: "Remove from Active" }),
    );
    expect(
      container.querySelector(
        `a[data-sidebar-active-thread-alias='${WORKING.id}']`,
      ),
    ).toBeNull();
    expect(
      container.querySelector(`a[data-sidebar-thread-id='${WORKING.id}']`),
    ).toBeTruthy();
  });
});
