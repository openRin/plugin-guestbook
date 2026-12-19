import { defineAdminPlugin } from "@openrin/plugin-kernel/admin";
import { MessageSquareHeart } from "lucide-vue-next";
import { loadGuestbookAdminLocale } from "./i18n/admin-async.ts";
import { GUESTBOOK_PLUGIN_ID } from "./lib/types.ts";

const NAV_LABELS: Readonly<Record<string, string>> = {
  en: "Guestbook",
  "zh-CN": "留言板",
  "zh-TW": "留言板",
  ja: "ゲストブック",
};

export const guestbookAdminPlugin = defineAdminPlugin({
  id: GUESTBOOK_PLUGIN_ID,
  inject: ["admin"],
  apply(ctx) {
    const admin = ctx.require("admin");
    for (const [locale, label] of Object.entries(NAV_LABELS)) {
      ctx.onDispose(admin.addMessages(locale, { guestbook: { nav: label } }));
    }
    ctx.onDispose(admin.addLocaleLoader(loadGuestbookAdminLocale));
    ctx.onDispose(
      admin.addRoute({
        path: "/guestbook",
        name: "guestbook",
        component: () => import("./admin/GuestbookPage.vue"),
        meta: {
          titleKey: "guestbook.nav",
          permission: "site:manage",
          skeleton: "list",
          featureId: GUESTBOOK_PLUGIN_ID,
        },
      }),
    );
    ctx.onDispose(
      admin.addNavItem({
        id: "guestbook",
        labelKey: "guestbook.nav",
        to: "/guestbook",
        icon: MessageSquareHeart,
        section: "content",
        order: 44,
        permission: "site:manage",
        featureId: GUESTBOOK_PLUGIN_ID,
      }),
    );
  },
});

export default guestbookAdminPlugin;
