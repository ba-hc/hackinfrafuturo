import type { ImgHTMLAttributes } from "react";

/** Color del logo según el fondo: "color" y "tinta" sobre fondos claros; "noche" y "blanco" sobre fondos oscuros. */
export type AlbaLogoTone = "color" | "noche" | "tinta" | "blanco";
/** "horizontal" para barras y encabezados, "vertical" para portadas, "simbolo" cuando no cabe el nombre. */
export type AlbaLogoLayout = "horizontal" | "vertical" | "simbolo";

export type AlbaLogoProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  "src" | "srcSet" | "alt" | "width" | "height" | "aria-hidden" | "aria-label" | "role"
> & {
  tone?: AlbaLogoTone;
  layout?: AlbaLogoLayout;
  /** URL base, sin depender de un router ni de un framework. */
  assetBasePath?: string;
  width?: number;
  /** Usar true cuando un enlace padre ya tiene nombre accesible. */
  ariaHidden?: boolean;
  alt?: string;
};

const archivo: Record<AlbaLogoLayout, string> = {
  horizontal: "alba-salud",
  vertical: "alba-salud-vertical",
  simbolo: "alba-simbolo",
};

/** Logo de Alba Salud: el sol que asoma sobre agua quieta. SVG como imagen, sin hooks. */
export function AlbaLogo({
  tone = "color",
  layout = "horizontal",
  assetBasePath = "/brand",
  width = 140,
  ariaHidden = false,
  alt = "Alba Salud",
  style,
  ...props
}: AlbaLogoProps) {
  const base = assetBasePath.replace(/\/$/, "");
  return (
    <img
      {...props}
      src={`${base}/logo/${archivo[layout]}-${tone}.svg`}
      width={width}
      alt={ariaHidden ? "" : alt}
      aria-hidden={ariaHidden || undefined}
      style={{ display: "block", maxWidth: "100%", ...style, height: "auto" }}
    />
  );
}
