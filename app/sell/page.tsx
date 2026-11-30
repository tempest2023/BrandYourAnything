import type { Metadata } from "next";

import { CreateAuctionForm } from "../create/create-auction-form";

export const metadata: Metadata = {
  title: "Brand your anything — Brand Anything",
  description: "Mark placements on a photo or upload a 3D model, then publish a live sponsorship auction.",
};

export default function SellLaptopPage() {
  return <CreateAuctionForm />;
}
