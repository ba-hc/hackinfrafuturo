import type { ImgHTMLAttributes } from "react";

export type EloisaLogoTone = "dark" | "light" | "mono";

export type EloisaLogoProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  "src" | "srcSet" | "alt" | "width" | "height" | "aria-hidden" | "aria-label" | "role"
> & {
  /** Color of the letters, not the background: dark on light surfaces. */
  tone?: EloisaLogoTone;
  /** URL base, with no dependency on a particular router or framework. */
  assetBasePath?: string;
  width?: number;
  /** Use true when a parent link already has an accessible name. */
  ariaHidden?: boolean;
  alt?: string;
};

const files: Record<EloisaLogoTone, string> = {
  dark: "eloisa-presencia-carbon.svg",
  light: "eloisa-presencia-white.svg",
  mono: "eloisa-presencia-black.svg",
};

/** Pure SVG-as-image component; no hooks, runtime library or client boundary. */
export function EloisaLogo({
  tone = "dark",
  assetBasePath = "/brand",
  width = 160,
  ariaHidden = false,
  alt = "eloisa",
  style,
  ...props
}: EloisaLogoProps) {
  const base = assetBasePath.replace(/\/$/, "");
  return (
    <img
      {...props}
      src={`${base}/logo/${files[tone]}`}
      width={width}
      alt={ariaHidden ? "" : alt}
      aria-hidden={ariaHidden || undefined}
      style={{ display: "block", maxWidth: "100%", ...style, height: "auto" }}
    />
  );
}
