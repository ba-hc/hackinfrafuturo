import gsap from 'gsap'
import { useGSAP } from '@gsap/react'
import { useRef, type RefObject } from 'react'

gsap.registerPlugin(useGSAP)
export { gsap, useGSAP }

export function useMotion<T extends HTMLElement>(key: string, setup: (element: T) => void): RefObject<T | null> {
  const scope = useRef<T>(null)
  useGSAP(
    () => {
      const mm = gsap.matchMedia()
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        if (scope.current) setup(scope.current)
      })
      return () => mm.revert()
    },
    { scope, dependencies: [key], revertOnUpdate: true },
  )
  return scope
}
