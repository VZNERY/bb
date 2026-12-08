import type { ReactNode } from "react";
import type { ConsumeDragClickSuppression } from "@/components/ui/use-drag-click-suppression";
import type { SidebarSectionId } from "../model/sidebar-section-id.js";
import { SidebarSectionOrderList } from "./SidebarSectionOrderList.js";
import { SectionThreadDndProvider } from "../dnd/SectionThreadDndContext.js";
import { SectionThreadDragOverlayPortal } from "./ProjectRow.js";
import type { SectionThreadDndState } from "../dnd/useSectionThreadDnd.js";

interface ReorderableSidebarSectionOrderListProps {
  children: (
    sectionId: SidebarSectionId,
    consumeClickSuppression: ConsumeDragClickSuppression,
  ) => ReactNode;
  leading?: ReactNode;
  order: readonly SidebarSectionId[];
  threadDnd: SectionThreadDndState | null;
}

export function ReorderableSidebarSectionOrderList({
  children,
  leading,
  order,
  threadDnd,
}: ReorderableSidebarSectionOrderListProps) {
  if (!threadDnd) {
    return (
      <SidebarSectionOrderList order={order} leading={leading}>
        {(sectionId) => children(sectionId, () => false)}
      </SidebarSectionOrderList>
    );
  }

  return (
    <SectionThreadDndProvider value={threadDnd}>
      <SidebarSectionOrderList
        order={order}
        leading={leading}
        dndContextProps={threadDnd.dndContextProps}
        trailing={
          <SectionThreadDragOverlayPortal
            activeThread={threadDnd.activeThread}
          />
        }
      >
        {(sectionId) => children(sectionId, threadDnd.consumeClickSuppression)}
      </SidebarSectionOrderList>
    </SectionThreadDndProvider>
  );
}
