export type UpdateCheckResult =
  | "up-to-date"
  | "update-ready"
  | "offline"
  | "error"
  | "not-ready"
  | "busy";

export type UpdateToolActions = {
  checkForUpdates: () => Promise<UpdateCheckResult>;
  hasReadyUpdate: () => boolean;
  applyUpdate: () => boolean;
};

export type UpdateToolActionsRef = {
  current: UpdateToolActions | null;
};
