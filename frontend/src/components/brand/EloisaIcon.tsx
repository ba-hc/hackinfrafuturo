import type { ImgHTMLAttributes } from "react";

export type EloisaIconTone = "carbon" | "aqua" | "white" | "teal";

export type EloisaIconProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  "src" | "srcSet" | "alt" | "width" | "height" | "aria-hidden" | "aria-label" | "role"
> & {
  tone?: EloisaIconTone;
  assetBasePath?: string;
  size?: number;
  ariaHidden?: boolean;
  alt?: string;
};

/** Initial taken from the same wordmark; no extra dot or alternate symbol. */
export function EloisaIcon({
  tone = "aqua",
  assetBasePath = "/brand",
  size = 32,
  ariaHidden = false,
  alt = "eloisa",
  style,
  ...props
}: EloisaIconProps) {
  const base = assetBasePath.replace(/\/$/, "");
  return (
    <img
      {...props}
      src={`${base}/icon/eloisa-initial-${tone}.svg`}
      width={size}
      height={size}
      alt={ariaHidden ? "" : alt}
      aria-hidden={ariaHidden || undefined}
      style={{ display: "block", ...style, objectFit: "contain" }}
    />
  );
}
