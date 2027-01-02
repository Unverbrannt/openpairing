/** The broadcast's settings and the projector's link (`…/broadcast/settings`, `…/projector-link`). */
import { apiFetch } from "@/lib/client/api-fetch";
import type { ProjectorLive } from "@/lib/hall/projector-live";
import type { BroadcastSettingsInput } from "@/lib/validations/broadcast";

export type BroadcastSettings = Required<BroadcastSettingsInput> & { projectorKey: string | null; projectorLive: ProjectorLive };

const of = (tournamentId: string) => `/api/tournaments/${tournamentId}`;
export const loadBroadcastSettings = (id: string) => apiFetch<BroadcastSettings>(`${of(id)}/broadcast/settings`, { cache: "no-store" });
export const saveBroadcastSettings = (id: string, body: BroadcastSettingsInput) => apiFetch<Required<BroadcastSettingsInput>>(`${of(id)}/broadcast/settings`, { method: "PATCH", body });
export const renewProjectorLink = (id: string) => apiFetch<{ projectorKey: string }>(`${of(id)}/projector-link`, { method: "POST" });
export const saveProjectorLive = (id: string, body: ProjectorLive) => apiFetch<ProjectorLive>(`/api/projector/${id}/settings`, { method: "PUT", body });
