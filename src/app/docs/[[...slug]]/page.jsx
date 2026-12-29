import { DocsBody, DocsDescription, DocsPage, DocsTitle } from "fumadocs-ui/page";
import { findNeighbour } from "fumadocs-core/page-tree";
import { notFound } from "next/navigation";

import { DocsCookieSettingsButton } from "@/components/docs-cookie-settings-button";
import { getMDXComponents } from "@/mdx-components";
import { docsPageMetadata } from "@/lib/docs-social-card";
import { docsPageJsonLd, jsonLd } from "@/lib/docs-structured-data";
import { source } from "@/lib/source";
import { relatedDocs } from "@/lib/related-docs";
import meta from "../../../../content/docs/meta.json";
import references from "../../../../.source/references.json";

const recommendations = relatedDocs(meta.pages, references);
const titles = new Map(source.getPages().map(item => [item.url, item.data.title]));

export default async function DocsPageRoute(props) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) {
    notFound();
  }

  const MDXContent = page.data.body;
  const related = (recommendations.get(page.url) ?? []).filter(url => titles.has(url));

  return (
    // The breadcrumb is off: sidebar sections are folders now (see
    // src/lib/docs-tree.js), and fumadocs would otherwise print the section
    // name above every page title, which these pages never showed.
    <DocsPage role="main" toc={page.data.toc} full={page.data.full} breadcrumb={{ enabled: false }} footer={{ items: findNeighbour(source.pageTree, page.url) }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd(docsPageJsonLd(params.slug, page.data)) }}
      />
      <DocsTitle>{page.data.title}</DocsTitle>
      <DocsDescription>{page.data.description}</DocsDescription>
      <DocsBody>
        <MDXContent components={getMDXComponents()} />
        {related.length > 0 && (
          <nav aria-label="Related guides">
            <h2>Related guides</h2>
            <ul>
              {related.map(url => <li key={url}><a href={url}>{titles.get(url)}</a></li>)}
            </ul>
          </nav>
        )}
      </DocsBody>
      <div className="mt-6 flex items-center justify-between border-t border-fd-border pt-4 text-xs text-fd-muted-foreground">
        <a className="transition-colors hover:text-fd-foreground" href="/privacy#cookies">
          Privacy &amp; Cookies
        </a>
        <DocsCookieSettingsButton />
      </div>
    </DocsPage>
  );
}

export function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) {
    notFound();
  }
  return docsPageMetadata(params.slug, page.data);
}
