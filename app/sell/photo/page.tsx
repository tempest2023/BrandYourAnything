import type { Metadata } from "next";
import { PhotoAuctionForm } from "./photo-auction-form";

export const metadata: Metadata = {
  title: "Sell space on a photo — Brand Anything",
  description: "Photograph your object, draw the spaces you can offer and publish a sponsorship auction.",
};

export default function PhotoSellerPage() {
  return <PhotoAuctionForm />;
}
