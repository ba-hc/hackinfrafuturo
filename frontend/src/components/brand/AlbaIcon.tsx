import type { ImgHTMLAttributes } from "react";

/** "alba": fondo naranjo; "noche": fondo oscuro; "crema": fondo claro con el sol en naranjo. */
export type AlbaIconTone = "alba" | "noche" | "crema";

export type AlbaIconProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  "src" | "srcSet" | "alt" | "width" | "height" | "aria-hidden" | "aria-label" | "role"
> & {
  tone?: AlbaIconTone;
  assetBasePath?: string;
  size?: number;
  ariaHidden?: boolean;
  alt?: string;
};

const archivo: Record<AlbaIconTone, string> = {
  alba: "alba-icono.svg",
  noche: "alba-icono-noche.svg",
  crema: "alba-icono-crema.svg",
};

/** Ícono de aplicación: el símbolo dentro de un cuadrado redondeado. */
export function AlbaIcon({
  tone = "alba",
  assetBasePath = "/brand",
  size = 32,
  ariaHidden = false,
  alt = "Alba Salud",
  style,
  ...props
}: AlbaIconProps) {
  const base = assetBasePath.replace(/\/$/, "");
  return (
    <img
      {...props}
      src={`${base}/icon/${archivo[tone]}`}
      width={size}
      height={size}
      alt={ariaHidden ? "" : alt}
      aria-hidden={ariaHidden || undefined}
      style={{ display: "block", ...style, objectFit: "contain" }}
    />
  );
}
