import { memo, useEffect, useMemo, useState } from "react";
import { useAtom, useAtomValue } from "jotai";
import type { SidebarThread } from "../model/sidebar-thread.js";
import {
  dismissActiveThread,
  pruneDismissals,
  selectActiveThreads,
} from "../model/active-threads.js";
import {
  sidebarActiveThreadsCollapsedAtom,
  sidebarActiveThreadsDismissedAtom,
  sidebarShowActiveThreadsAtom,
} from "../preferences/atoms.js";
import { ThreadRow } from "../rows/ThreadRow.js";
import { TopLevelSidebarSection } from "./TopLevelSidebarSection.js";

const ACTIVE_ROW_OPTIONS = {
  kind: "default",
  depth: 0,
  isCompact: false,
} as const;

interface ActiveThreadsSectionProps {
  threads: readonly SidebarThread[];
  selectedThreadId: string | undefined;

  onNavigate?: () => void;
}

function ActiveThreadsSectionComponent({
  threads,
  selectedThreadId,
  onNavigate,
}: ActiveThreadsSectionProps) {
  const showActiveThreads = useAtomValue(sidebarShowActiveThreadsAtom);
  const [dismissals, setDismissals] = useAtom(
    sidebarActiveThreadsDismissedAtom,
  );

  useEffect(() => {
    if (!showActiveThreads) return;
    const pruned = pruneDismissals(dismissals, threads);
    if (pruned !== dismissals) setDismissals(pruned);
  }, [showActiveThreads, threads, dismissals, setDismissals]);

  const [isCollapsed, setIsCollapsed] = useAtom(
    sidebarActiveThreadsCollapsedAtom,
  );
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!showActiveThreads) return;
    const refresh = () => setNow(Date.now());
    const firstTick = window.setTimeout(refresh, 0);
    const interval = window.setInterval(refresh, 60_000);
    return () => {
      window.clearTimeout(firstTick);
      window.clearInterval(interval);
    };
  }, [showActiveThreads]);

  const selection = useMemo(
    () =>
      showActiveThreads
        ? selectActiveThreads(threads, { now, dismissals }).sections.flatMap(
            (section) => section.threads,
          )
        : [],
    [showActiveThreads, threads, dismissals, now],
  );

  if (!showActiveThreads) return null;

  return (
    <TopLevelSidebarSection
      label="Active"
      sectionId="active-threads-view"
      collapseControl={{
        isCollapsed,
        onToggleCollapsed: () => setIsCollapsed((current) => !current),
      }}
      collapsedThreads={selection}
    >
      {selection.map((thread) => (
        <ThreadRow
          key={thread.id}
          thread={thread}
          isActive={selectedThreadId === thread.id}
          crossProjectId={null}
          onProjectSelect={onNavigate}
          options={ACTIVE_ROW_OPTIONS}
          onRemoveFromActive={() =>
            setDismissals((previous) => dismissActiveThread(previous, thread))
          }
        />
      ))}
    </TopLevelSidebarSection>
  );
}

export const ActiveThreadsSection = memo(ActiveThreadsSectionComponent);
