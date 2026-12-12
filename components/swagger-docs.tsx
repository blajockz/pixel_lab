"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import "swagger-ui-dist/swagger-ui.css";
import { ESSENTIAL_PAGES, type EssentialPage } from "@/lib/openapi";
import { N7gdLogo } from "./n7gd-logo";
import { PixelIcon } from "./pixel-icon";
import { Wordmark } from "./scene-shell";

const ROLE_BADGE: Record<EssentialPage["role"], string> = {
  Public: "!bg-cyan !text-ink",
  Participant: "!bg-success !text-ink",
  Organizer: "!bg-sun !text-ink",
  Admin: "!bg-magenta !text-ink",
};

export function SwaggerDocs() {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const node = hostRef.current;
    if (!node) return;

    void import("swagger-ui-dist/swagger-ui-es-bundle").then((mod) => {
      if (!active || !hostRef.current) return;
      const SwaggerUIBundle = mod.default;
      hostRef.current.innerHTML = "";
      SwaggerUIBundle({
        domNode: hostRef.current,
        url: "/api/openapi",
        docExpansion: "list",
        defaultModelsExpandDepth: 1,
        displayRequestDuration: true,
        filter: true,
        persistAuthorization: true,
        withCredentials: true,
        requestInterceptor: (req) => {
          req.credentials = "same-origin";
          return req;
        },
      });
    });

    return () => {
      active = false;
      if (node) node.innerHTML = "";
    };
  }, []);

  return (
    <div className="grid-bg flex min-h-dvh flex-col">
      <header
        className="flex flex-wrap items-center gap-3 border-b-4 border-ink bg-night-2 px-4 py-2.5"
        style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
      >
        <Link href="/" className="flex items-center gap-3">
          <N7gdLogo className="w-[64px]" />
          <Wordmark size="sm" />
        </Link>
        <span className="badge !bg-cyan !text-ink">Swagger &amp; Navigation</span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <a href="/api/openapi" target="_blank" rel="noreferrer" className="btn btn-sm btn-ghost">
            <PixelIcon name="download" size={14} /> OpenAPI JSON
          </a>
          <Link href="/" className="btn btn-sm btn-ghost">
            Home
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 sm:p-6">
        <section aria-labelledby="nav-directory-title" className="space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h1 id="nav-directory-title" className="font-pixel text-2xl font-bold text-cream">
              Essential Routes
            </h1>
            <p className="text-sm text-lilac">
              Quick navigation for testers — open any screen directly or test its APIs below.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {ESSENTIAL_PAGES.map((page) => (
              <article key={page.path} className="panel-dark flex flex-col justify-between gap-3 p-3.5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <code className="font-mono text-sm font-bold text-cyan">
                      {page.path}
                      {page.alias ? <span className="text-xs font-normal text-lilac"> ({page.alias})</span> : null}
                    </code>
                    <span className={`badge text-xs ${ROLE_BADGE[page.role]}`}>{page.role}</span>
                  </div>
                  <h2 className="font-pixel text-base font-semibold text-cream">{page.label}</h2>
                  <p className="text-xs leading-relaxed text-lilac">{page.summary}</p>
                  {page.apis.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {page.apis.map((api) => (
                        <code key={api} className="border border-night-3 bg-night px-1.5 py-0.5 font-mono text-[0.68rem] text-cream/90">
                          {api}
                        </code>
                      ))}
                    </div>
                  )}
                </div>
                <Link href={page.path} target="_blank" className="btn btn-sm btn-ghost w-full justify-center">
                  Open {page.path}
                </Link>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="swagger-title" className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="swagger-title" className="font-pixel text-2xl font-bold text-cream">
              Interactive API Explorer (Swagger)
            </h2>
            <p className="text-xs text-lilac">
              Tip: sign in via <code className="text-cyan">POST /api/access</code> or{" "}
              <code className="text-cyan">POST /api/team/session</code> first — your browser cookie is sent automatically.
            </p>
          </div>
          <div className="swagger-mobile-wrap overflow-x-auto border-[3px] border-ink bg-white text-[#1f2937] shadow-[6px_6px_0_#0b0820]">
            <div ref={hostRef} className="min-h-[24rem] p-2 sm:p-4" />
          </div>
        </section>
      </main>
    </div>
  );
}
