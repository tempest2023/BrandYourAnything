"use client";

import { useEffect, useRef } from "react";

// Seed the existing upload control so FormData and subsequent file changes
// follow exactly the same path as a file chosen in the bid form.
export function usePreviewFile(file?: File | null) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!file || !ref.current) return;
    const transfer = new DataTransfer();
    transfer.items.add(file);
    ref.current.files = transfer.files;
  }, [file]);
  return ref;
}
