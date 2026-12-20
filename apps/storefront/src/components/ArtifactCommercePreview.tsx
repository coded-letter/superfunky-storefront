import { useT } from "@funky/ui";
import type { ArtifactCommercePreview as Preview } from "../lib/artifactCommercePreview";

export function ArtifactCommercePreview({ preview, error, loadingLabel }: {
  preview: Preview;
  error: Error | null;
  loadingLabel: string;
}) {
  const t = useT();
  return (
    <section className="grid gap-6" data-artifact-commerce-preview>
      <header className="grid gap-3">
        <h1 className="m-0 text-3xl font-bold">{preview.title}</h1>
        {preview.description ? <p className="m-0">{preview.description}</p> : null}
      </header>
      {preview.image ? <img src={preview.image.url} alt={preview.image.alt} className="max-w-full" /> : null}
      {preview.items.length ? (
        <ul className="m-0 grid list-none gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4">
          {preview.items.map((item) => (
            <li key={item.id}>
              <a href={item.href} className="grid gap-2 text-inherit no-underline">
                {item.image ? <img src={item.image.url} alt={item.image.alt} className="max-w-full" /> : null}
                <span>{item.title}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      <div aria-live="polite">
        <p className="m-0 text-sm text-zinc-500">{t("artifact.preview_notice")}</p>
        <p className="m-0 text-sm text-zinc-500">
          {error ? `${preview.kind === "product" ? t("product.unavailable") : t("error.archive_unavailable")}: ${error.message}` : loadingLabel}
        </p>
        {error ? <button type="button" onClick={() => window.location.reload()}>{t("artifact.retry")}</button> : null}
      </div>
    </section>
  );
}
