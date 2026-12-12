import { useRef } from "react"
import { motion, useInView, useReducedMotion, UseInViewOptions } from "motion/react"

import { cn } from "@/lib/utils"

interface ShimmeringTextProps {
  /** Texto a mostrar mientras Eloísa trabaja */
  text: string
  /** Duración de un ciclo de respiración, en segundos */
  duration?: number
  /** Retraso antes de empezar */
  delay?: number
  /** Repetir el ciclo */
  repeat?: boolean
  /** Pausa entre ciclos, en segundos */
  repeatDelay?: number
  className?: string
  /** Empezar cuando entra en pantalla */
  startOnView?: boolean
  /** Animar una sola vez */
  once?: boolean
  inViewMargin?: UseInViewOptions["margin"]
  /** Se mantiene por compatibilidad; la respiración no usa degradado. */
  spread?: number
  /** Color del texto */
  color?: string
  /** Se mantiene por compatibilidad; la respiración no usa degradado. */
  shimmerColor?: string
}

/**
 * Texto "en curso": respira con un cambio suave de opacidad en un solo color,
 * en vez de un brillo con degradado. Más sereno y legible en todo momento;
 * con movimiento reducido queda fijo y el texto sigue diciendo qué pasa.
 */
export function ShimmeringText({
  text,
  duration = 2,
  delay = 0,
  repeat = true,
  repeatDelay = 0.5,
  className,
  startOnView = true,
  once = false,
  inViewMargin,
  color,
}: ShimmeringTextProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const isInView = useInView(ref, { once, margin: inViewMargin })
  const reducir = useReducedMotion()
  const animar = (!startOnView || isInView) && !reducir

  return (
    <motion.span
      ref={ref}
      className={cn("relative inline-block text-[var(--eloisa-text-secondary)]", className)}
      style={color ? { color } : undefined}
      initial={{ opacity: reducir ? 1 : 0 }}
      animate={animar ? { opacity: [1, 0.55, 1] } : { opacity: 1 }}
      transition={
        animar
          ? { duration: duration + repeatDelay, delay, repeat: repeat ? Infinity : 0, ease: [0.45, 0, 0.55, 1] }
          : { duration: 0.3, delay }
      }
    >
      {text}
    </motion.span>
  )
}
