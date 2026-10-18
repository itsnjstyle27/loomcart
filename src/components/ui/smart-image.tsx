"use client";

import Image, { type ImageProps } from "next/image";
import { isUnsplash, unsplashLoader } from "@/shared/images";

/**
 * next/image with the right loader per source: Unsplash photography is resized by its own
 * CDN (no double processing); uploads go through Next's optimizer. A client component only
 * because loader functions cannot cross the server → client boundary.
 */
export function SmartImage(props: ImageProps) {
  const src = typeof props.src === "string" ? props.src : "";
  return <Image {...props} loader={isUnsplash(src) ? unsplashLoader : undefined} />;
}
