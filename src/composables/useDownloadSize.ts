import { useI18n } from "vue-i18n";

/** The weight of a download as the interface writes it: « 12,3 Mo », "34 MB". */
export function useDownloadSize(): (bytes: number) => string {
  const { t, locale } = useI18n();
  const format = (n: number, digits: number) =>
    new Intl.NumberFormat(locale.value, { maximumFractionDigits: digits }).format(n);
  return (bytes) => {
    const mb = bytes / (1024 * 1024);
    if (mb >= 1) return t("study.offline.mb", { n: format(mb, mb < 10 ? 1 : 0) });
    return t("study.offline.kb", { n: format(Math.max(1, bytes / 1024), 0) });
  };
}
