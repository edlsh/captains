// T3 0.1.18 dropped the package root these came from. For older versions, install.sh replaces
// this file with a re-export of that root.
export {
  EnvironmentId,
  NodeId,
  PlanId,
  ProjectId,
  type RuntimeRequestId,
  ThreadId,
} from "@t3tools/contracts/baseSchemas";
export type { ScopedProjectRef, ScopedThreadRef } from "@t3tools/contracts/environment";
export type { ContextMenuItem } from "@t3tools/contracts/ipc";
export { clampManagedRuntimeMode } from "@t3tools/contracts/managedPolicy";
export type { ModelSelection } from "@t3tools/contracts/modelSelection";
export {
  type OrchestrationV2ProjectedTurnItem,
  type OrchestrationV2TurnItem,
  ThreadGroup,
  isListedThreadLineage,
} from "@t3tools/contracts/orchestrationV2";
export { ProjectIconColor } from "@t3tools/contracts/project";
export {
  ProviderDriverKind,
  ProviderInstanceId,
  isProviderDriverKind,
} from "@t3tools/contracts/providerInstance";
export type { RuntimeMode, UserInputAttachments } from "@t3tools/contracts/providerPolicy";
export {
  type ScheduledTask,
  type ScheduledTaskSchedule,
  type ScheduledTaskUpsertSchedule,
  scheduledTaskThreadMode,
} from "@t3tools/contracts/scheduledTask";
export { resolveEnvironmentMachineKind } from "@t3tools/contracts/server";
export {
  type ClientSettings,
  DEFAULT_CLIENT_SETTINGS,
  type ServerSettings,
} from "@t3tools/contracts/settings";
