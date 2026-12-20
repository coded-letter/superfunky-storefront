import { Link } from "react-router-dom";
import { Seo, useT } from "@funky/ui";
import { WordPressSpecialPageContent } from "./WordPressSpecialPageContent";

export function NotFoundContent() {
  const t = useT();
  const fallback = (
    <section id="sf-404" className="sf-404 mx-auto mt-16 grid max-w-lg gap-4 rounded-3xl border border-zinc-200/80 bg-white p-10 text-center shadow-soft dark:border-zinc-800 dark:bg-zinc-900">
      <Seo title={t("not_found.title")} robots="noindex, follow" />
      <h1 className="m-0 font-display text-2xl font-bold text-zinc-900 dark:text-zinc-100">{t("not_found.title")}</h1>
      <p className="m-0 text-zinc-500 dark:text-zinc-400">{t("not_found.message")}</p>
      <Link to="/" className="mx-auto text-sm font-semibold text-brand-600 no-underline hover:text-brand-500 dark:text-brand-400">
        {t("nav.home")}
      </Link>
    </section>
  );
  return <WordPressSpecialPageContent pageSlug="404" fallback={fallback} />;
}
