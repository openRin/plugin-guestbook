import type { TranslationSections } from "@openrin/i18n/async";
import type {} from "./index.ts";

export async function loadGuestbookAdminLocale(locale: string): Promise<TranslationSections> {
  switch (locale) {
    case "zh-TW":
      return (await import("./dictionaries/zh-TW.ts")).guestbookAdmin;
    case "en":
      return (await import("./dictionaries/en.ts")).guestbookAdmin;
    case "ja":
      return (await import("./dictionaries/ja.ts")).guestbookAdmin;
    default:
      return (await import("./dictionaries/zh-CN.ts")).guestbookAdmin;
  }
}
