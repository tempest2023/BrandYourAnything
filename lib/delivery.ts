export type Delivery = {
  position: number;
  title: string;
  spot_name: string;
  brand: string;
  total: number;
  deposit: number | null;
  seller: boolean;
  buyer: boolean;
  revision: number;
  has_artwork: boolean;
  approved_at: string | null;
  has_photo: boolean;
  received_at: string | null;
};

export const MAX_DELIVERY_UPLOAD = 3 * 1024 * 1024;
