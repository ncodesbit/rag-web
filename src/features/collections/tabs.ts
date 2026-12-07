export const WORKSPACE_TABS = ["documents", "ask", "search"] as const;
export type WorkspaceTab = (typeof WORKSPACE_TABS)[number];

export function parseTab(value: unknown): WorkspaceTab {
  return WORKSPACE_TABS.find((tab) => tab === value) ?? "documents";
}
