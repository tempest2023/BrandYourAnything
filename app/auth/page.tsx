import type { Metadata } from "next";
import { cookies } from "next/headers";

import { LOCALE_COOKIE, normalizeLocale, translate } from "@/lib/i18n";

import type { AuthMode } from "./auth-form";
import { AuthPage } from "./auth-page";

export async function generateMetadata(): Promise<Metadata> {
  const locale = normalizeLocale((await cookies()).get(LOCALE_COOKIE)?.value);
  return {
    title: translate(locale, "auth.metaTitle"),
    description: translate(locale, "auth.metaDescription"),
  };
}

type AuthRouteProps = {
  searchParams: Promise<{
    mode?: string | string[];
    confirmed?: string | string[];
    next?: string | string[];
  }>;
};

export default async function AuthRoute({ searchParams }: AuthRouteProps) {
  const parameters = await searchParams;
  const mode: AuthMode = parameters.mode === "sign-in" ? "sign-in" : "sign-up";
  const confirmed = parameters.confirmed === "1";

  const next = parameters.next;
  const nextPath = typeof next === "string" && (next === "/manage" || /^\/[a-z0-9][a-z0-9_-]{1,46}[a-z0-9_-]\/delivery$/.test(next)) ? next : null;
  return <AuthPage initialMode={mode} emailConfirmed={confirmed} nextPath={nextPath} />;
}
