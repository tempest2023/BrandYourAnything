import type { Metadata } from "next";

import { DeliveryPage } from "./workspace";

export const metadata: Metadata = { title: "Placement delivery — Brand Anything", robots: { index: false, follow: false } };

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  return <DeliveryPage slug={(await params).slug} />;
}
