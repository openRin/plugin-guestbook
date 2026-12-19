import { apiRequest, mutateJson } from "@openrin/admin-runtime";
import type {
  GuestbookAdminListResult,
  GuestbookAdminMessageDTO,
  GuestbookModerateAction,
  GuestbookSettings,
  GuestbookStatusFilter,
} from "../lib/types.ts";

const BASE = "/api/v1/admin/guestbook";

export const guestbookApi = {
  listMessages(params: {
    page: number;
    pageSize: number;
    status: GuestbookStatusFilter;
  }): Promise<GuestbookAdminListResult> {
    const qs = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
      status: params.status,
    });
    return apiRequest<GuestbookAdminListResult>(`${BASE}/messages?${qs.toString()}`, {
      method: "GET",
    });
  },

  moderateMessage(
    id: number,
    action: GuestbookModerateAction,
    reply?: string,
  ): Promise<{ item: GuestbookAdminMessageDTO }> {
    return mutateJson<{ item: GuestbookAdminMessageDTO }>("PATCH", `${BASE}/messages/${id}`, {
      action,
      reply,
    });
  },

  deleteMessage(id: number): Promise<{ ok: boolean }> {
    return apiRequest<{ ok: boolean }>(`${BASE}/messages/${id}`, { method: "DELETE" });
  },

  getSettings(): Promise<{ settings: GuestbookSettings }> {
    return apiRequest<{ settings: GuestbookSettings }>(`${BASE}/settings`, { method: "GET" });
  },

  updateSettings(patch: Partial<GuestbookSettings>): Promise<{ settings: GuestbookSettings }> {
    return mutateJson<{ settings: GuestbookSettings }>("PUT", `${BASE}/settings`, patch);
  },
};
