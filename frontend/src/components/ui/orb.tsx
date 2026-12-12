import { useEffect, useMemo, useRef } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'

export type AgentState = null | 'thinking' | 'listening' | 'talking'
export type OrbTheme = 'amanecer' | 'durazno' | 'arcilla'
export type OrbIntensity = 'calma' | 'normal' | 'alta'

export type OrbProps = {
  colors?: [string, string]
  colorsRef?: React.RefObject<[string, string]>
  resizeDebounce?: number
  seed?: number
  agentState?: AgentState
  ready?: boolean
  volumeMode?: 'auto' | 'manual'
  manualInput?: number
  manualOutput?: number
  inputVolumeRef?: React.RefObject<number>
  outputVolumeRef?: React.RefObject<number>
  getInputVolume?: () => number
  getOutputVolume?: () => number
  theme?: OrbTheme
  intensity?: OrbIntensity
  interactive?: boolean
  className?: string
}

interface PaletaVidrio {
  /** Naranjo amanecer dominante del vidrio */
  luz: string
  /** Durazno dorado secundario */
  cielo: string
  /** Terracota profunda para pliegues y profundidad */
  profundo: string
  /** Destello nacarado rosado en bordes y pliegues */
  nacar: string
  /** Núcleo blanco cálido */
  nucleo: string
  /** Halo cálido atmosférico exterior */
  halo: string
}

const PALETAS: Record<OrbTheme, PaletaVidrio> = {
  amanecer: {
    luz: '#F5AE8C',
    cielo: '#FBD5B4',
    profundo: '#D06C4A',
    nacar: '#FFE3D4',
    nucleo: '#FFFFFF',
    halo: '#F8C4A6',
  },
  durazno: {
    luz: '#F6B896',
    cielo: '#FAD7B0',
    profundo: '#D97757',
    nacar: '#FFE2D3',
    nucleo: '#FFFFFF',
    halo: '#F9CDB3',
  },
  arcilla: {
    luz: '#E8875F',
    cielo: '#F2B27A',
    profundo: '#8F3F21',
    nacar: '#F7C2B0',
    nucleo: '#FFF8F3',
    halo: '#EE9F7A',
  },
}

const ESCALA_INTENSIDAD: Record<OrbIntensity, number> = {
  calma: 0.72,
  normal: 1.0,
  alta: 1.32,
}

export function Orb({
  colors,
  colorsRef,
  resizeDebounce = 100,
  seed = 1866,
  agentState = null,
  ready = false,
  volumeMode = 'auto',
  manualOutput,
  outputVolumeRef,
  getOutputVolume,
  theme = 'amanecer',
  intensity = 'normal',
  interactive = true,
  className,
}: OrbProps) {
  const pointerRef = useRef({ x: 0, y: 0 })

  return (
    <div
      className={className ?? 'relative h-full w-full'}
      onPointerMove={
        interactive
          ? (e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              if (!rect.width || !rect.height) return
              pointerRef.current.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
              pointerRef.current.y = -(((e.clientY - rect.top) / rect.height) * 2 - 1)
            }
          : undefined
      }
      onPointerLeave={
        interactive
          ? () => {
              pointerRef.current.x = 0
              pointerRef.current.y = 0
            }
          : undefined
      }
    >
      <Canvas
        dpr={[1, 2]}
        resize={{ debounce: resizeDebounce }}
        gl={{
          alpha: true,
          antialias: true,
          premultipliedAlpha: true,
          powerPreference: 'high-performance',
        }}
      >
        <LiquidGlassOrbScene
          colors={colors}
          colorsRef={colorsRef}
          seed={seed}
          agentState={agentState}
          ready={ready}
          volumeMode={volumeMode}
          manualOutput={manualOutput}
          outputVolumeRef={outputVolumeRef}
          getOutputVolume={getOutputVolume}
          theme={theme}
          intensity={intensity}
          pointerRef={pointerRef}
        />
      </Canvas>
    </div>
  )
}

interface SceneProps {
  colors?: [string, string]
  colorsRef?: React.RefObject<[string, string]>
  seed: number
  agentState: AgentState
  ready: boolean
  volumeMode: 'auto' | 'manual'
  manualOutput?: number
  outputVolumeRef?: React.RefObject<number>
  getOutputVolume?: () => number
  theme: OrbTheme
  intensity: OrbIntensity
  pointerRef: React.RefObject<{ x: number; y: number }>
}

function LiquidGlassOrbScene({
  colors,
  colorsRef,
  seed,
  agentState,
  ready,
  volumeMode,
  manualOutput,
  outputVolumeRef,
  getOutputVolume,
  theme,
  intensity,
  pointerRef,
}: SceneProps) {
  const { gl, size } = useThree()
  const matRef = useRef<THREE.ShaderMaterial>(null)

  const paleta = PALETAS[theme]
  const targetLuz = useRef(new THREE.Color(colors?.[0] ?? paleta.luz))
  const targetCielo = useRef(new THREE.Color(paleta.cielo))
  const targetProfundo = useRef(new THREE.Color(colors?.[1] ?? paleta.profundo))
  const targetNacar = useRef(new THREE.Color(paleta.nacar))
  const targetNucleo = useRef(new THREE.Color(paleta.nucleo))
  const targetHalo = useRef(new THREE.Color(paleta.halo))

  const curVoice = useRef(0)
  const curPulse = useRef(0)
  const curReady = useRef(ready ? 1 : 0)
  const smoothTime = useRef(0)
  const curPointer = useRef({ x: 0, y: 0 })
  const intensityRef = useRef(ESCALA_INTENSIDAD[intensity])
  const seedOffset = useMemo(() => (seed % 997) * 0.017, [seed])

  useEffect(() => {
    const p = PALETAS[theme]
    const pair = colorsRef?.current ?? colors
    targetLuz.current.set(pair?.[0] ?? p.luz)
    targetCielo.current.set(p.cielo)
    targetProfundo.current.set(pair?.[1] ?? p.profundo)
    targetNacar.current.set(p.nacar)
    targetNucleo.current.set(p.nucleo)
    targetHalo.current.set(p.halo)
  }, [theme, colors, colorsRef])

  useEffect(() => {
    intensityRef.current = ESCALA_INTENSIDAD[intensity]
  }, [intensity])

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uSwirlTime: { value: 0 },
      uSeed: { value: seedOffset },
      uAspect: { value: 1 },
      uVoice: { value: 0 },
      uPulse: { value: 0 },
      uReady: { value: ready ? 1 : 0 },
      uIntensity: { value: ESCALA_INTENSIDAD[intensity] },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uLuz: { value: new THREE.Color(paleta.luz) },
      uCielo: { value: new THREE.Color(paleta.cielo) },
      uProfundo: { value: new THREE.Color(paleta.profundo) },
      uNacar: { value: new THREE.Color(paleta.nacar) },
      uNucleo: { value: new THREE.Color(paleta.nucleo) },
      uHalo: { value: new THREE.Color(paleta.halo) },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )

  useEffect(() => {
    const canvas = gl.domElement
    const onContextLost = (e: Event) => {
      e.preventDefault()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)
    return () => {
      canvas.removeEventListener('webglcontextlost', onContextLost)
    }
  }, [gl])

  useFrame((state, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05)
    const elapsed = state.clock.getElapsedTime()

    // Reacciona EXCLUSIVAMENTE cuando Eloísa está hablando ('talking').
    // En reposo ('null') o preparada ('ready') conserva un flujo líquido vivo y cristalino.
    const isSpeaking = agentState === 'talking'

    let externalLevel = 0
    if (isSpeaking) {
      if (volumeMode === 'manual') {
        externalLevel = manualOutput ?? outputVolumeRef?.current ?? getOutputVolume?.() ?? 0.65
      } else {
        externalLevel = outputVolumeRef?.current ?? getOutputVolume?.() ?? 0
      }
    }

    const clampedExternal = Math.max(0, Math.min(1, externalLevel))
    const syllableEnvelope = isSpeaking
      ? Math.max(
          clampedExternal,
          0.48 +
            0.24 * Math.sin(elapsed * 7.6 + seedOffset) +
            0.16 * Math.sin(elapsed * 13.4 + 1.3) +
            0.12 * Math.cos(elapsed * 4.2),
        )
      : 0

    const targetVoice = isSpeaking ? 1 : 0
    const targetPulse = isSpeaking ? Math.min(1, Math.max(0.25, syllableEnvelope)) : 0
    const targetReady = ready && !isSpeaking ? 1 : 0

    const smoothVoice = 1 - Math.exp(-delta * (isSpeaking ? 7.0 : 3.2))
    const smoothPulse = 1 - Math.exp(-delta * (isSpeaking ? 11.0 : 4.2))
    const smoothReady = 1 - Math.exp(-delta * 4.5)
    curVoice.current += (targetVoice - curVoice.current) * smoothVoice
    curPulse.current += (targetPulse - curPulse.current) * smoothPulse
    curReady.current += (targetReady - curReady.current) * smoothReady

    // Flujo hipnótico constante en reposo, más vibrante al quedar lista y con impulso al hablar.
    const flowRate = 0.52 + curReady.current * 0.18 + curVoice.current * 0.72 + curPulse.current * 0.52 * intensityRef.current
    smoothTime.current += delta * flowRate

    // Parallax amortiguado del puntero.
    const px = pointerRef.current.x
    const py = pointerRef.current.y
    const pSmooth = 1 - Math.exp(-delta * 5.2)
    curPointer.current.x += (px - curPointer.current.x) * pSmooth
    curPointer.current.y += (py - curPointer.current.y) * pSmooth

    const mat = matRef.current
    if (!mat) return

    const pair = colorsRef?.current ?? colors
    if (pair) {
      targetLuz.current.set(pair[0])
      targetProfundo.current.set(pair[1])
    }

    const colLerp = 1 - Math.exp(-delta * 6)
    mat.uniforms.uTime.value = elapsed
    mat.uniforms.uSwirlTime.value = smoothTime.current
    mat.uniforms.uSeed.value = seedOffset
    mat.uniforms.uAspect.value = size.height > 0 ? size.width / size.height : 1
    mat.uniforms.uVoice.value = curVoice.current
    mat.uniforms.uPulse.value = curPulse.current
    mat.uniforms.uReady.value = curReady.current
    mat.uniforms.uIntensity.value += (intensityRef.current - mat.uniforms.uIntensity.value) * (1 - Math.exp(-delta * 5))
    mat.uniforms.uPointer.value.set(curPointer.current.x, curPointer.current.y)
    mat.uniforms.uLuz.value.lerp(targetLuz.current, colLerp)
    mat.uniforms.uCielo.value.lerp(targetCielo.current, colLerp)
    mat.uniforms.uProfundo.value.lerp(targetProfundo.current, colLerp)
    mat.uniforms.uNacar.value.lerp(targetNacar.current, colLerp)
    mat.uniforms.uNucleo.value.lerp(targetNucleo.current, colLerp)
    mat.uniforms.uHalo.value.lerp(targetHalo.current, colLerp)
  })

  return (
    <mesh frustumCulled={false}>
      <planeGeometry args={[2, 2]} />
      <shaderMaterial
        ref={matRef}
        uniforms={uniforms}
        vertexShader={glassVertexShader}
        fragmentShader={glassFragmentShader}
        transparent
        depthWrite={false}
        depthTest={false}
      />
    </mesh>
  )
}

const glassVertexShader = /* glsl */ `
varying vec2 vClip;

void main() {
  vClip = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`

const glassFragmentShader = /* glsl */ `
precision highp float;

uniform float uTime;
uniform float uSwirlTime;
uniform float uSeed;
uniform float uAspect;
uniform float uVoice;
uniform float uPulse;
uniform float uReady;
uniform float uIntensity;
uniform vec2 uPointer;

uniform vec3 uLuz;
uniform vec3 uCielo;
uniform vec3 uProfundo;
uniform vec3 uNacar;
uniform vec3 uNucleo;
uniform vec3 uHalo;

varying vec2 vClip;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
    i.z + vec4(0.0, i1.z, i2.z, 1.0)) +
    i.y + vec4(0.0, i1.y, i2.y, 1.0)) +
    i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

mat2 rot2(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}

// Arco cáustico asimétrico: borde nítido por un lado y estela sedosa por el otro.
float crescentArc(vec2 p, vec2 center, float angle, float radius, float width, float sharpSide) {
  vec2 q = rot2(angle) * (p - center);
  q.x *= 0.84;
  float d = length(q) - radius;
  float span = smoothstep(0.70, 0.12, abs(q.x));
  float outer = smoothstep(-width * 0.22, width * 0.12, d * sharpSide);
  float tail = exp(-max(0.0, d * sharpSide) / max(0.015, width * 1.65));
  float coreEdge = exp(-abs(d) / max(0.006, width * 0.26));
  return span * (outer * tail * 0.78 + coreEdge * 0.50);
}

void main() {
  // Coordenadas corregidas por aspecto para esfera perfecta y margen libre del halo.
  vec2 p = vClip;
  if (uAspect >= 1.0) {
    p.x *= uAspect;
  } else {
    p.y /= uAspect;
  }

  // Respiración viva en reposo y expansión orgánica cuando Eloísa habla.
  float speakLift = uPulse * uIntensity;
  float breath = 1.0 + 0.018 * sin(uTime * 1.65) + 0.036 * speakLift;
  vec2 centerShift = uPointer * 0.020;
  vec2 sp = (p - centerShift) / breath;

  float radius = 0.64;
  float dist = length(sp);
  float rn = dist / radius;

  // --------- 1. Halo atmosférico cálido exterior ---------
  float ringBand = exp(-pow((dist - 0.665) / 0.135, 2.0));
  float outerGlow = smoothstep(0.99, 0.58, dist);
  float outerBloom = outerGlow * (0.18 + 0.54 * ringBand);
  float outerShimmer = 0.92 + 0.08 * sin(atan(sp.y, sp.x) * 2.0 - uSwirlTime * 1.55 + uSeed);
  float readyGlow = 1.0 + 0.16 * uReady;
  float haloAlpha = clamp(outerBloom * outerShimmer * readyGlow * (0.68 + 0.26 * speakLift), 0.0, 0.86);
  vec3 haloCol = mix(uHalo, vec3(1.0, 0.95, 0.91), 0.30 + 0.24 * ringBand + 0.12 * uReady);

  // --------- 2. Superficie analítica de vidrio líquido (r <= 1.0) ---------
  float sphereMask = 1.0 - smoothstep(0.88, 1.06, rn);
  if (sphereMask <= 0.001 && haloAlpha <= 0.001) {
    discard;
  }

  float rClamped = min(rn, 0.999);
  float z = sqrt(max(0.0001, 1.0 - rClamped * rClamped));
  vec3 N = normalize(vec3(sp / radius, z));

  // Rotación 3D orgánica + parallax del cursor.
  vec3 V = N;
  V.xz = rot2(uPointer.x * 0.30 + uSwirlTime * 0.28) * V.xz;
  V.yz = rot2(-uPointer.y * 0.26 + sin(uSwirlTime * 0.42) * 0.16) * V.yz;

  // Coordenadas esféricas retorcidas para múltiples cintas de seda líquida.
  float sw = uSwirlTime;
  float radialTwist = (1.0 - rClamped * 0.62) * 1.72 + sw * 0.56;
  vec2 q2 = rot2(radialTwist * 0.44 + snoise(V * 1.75 + vec3(sw * 0.22, uSeed, 0.0)) * 0.62) * (sp / radius);

  float flowA = snoise(vec3(q2 * 1.85, sw * 0.32 + uSeed));
  float flowB = snoise(vec3(q2.yx * 2.35 - flowA * 0.58, -sw * 0.26 + 3.1));
  float flowC = snoise(vec3((q2 + vec2(0.4, -0.3)) * 2.75, sw * 0.29 + 5.7));
  float ribbonWave = sin((q2.x * 2.25 + q2.y * 1.72) + flowA * 2.35 + sw * 0.72);
  float ribbonWave2 = cos((q2.x * 1.38 - q2.y * 2.52) + flowB * 2.15 - sw * 0.56);

  // Paleta de amanecer luminosa: naranjo dominante, durazno dorado, nácar rosado y pliegue terracota.
  float wLuz = smoothstep(-0.28, 0.76, ribbonWave * 0.62 + flowA * 0.46);
  float wCielo = smoothstep(-0.18, 0.80, (-q2.x * 0.70 + q2.y * 0.55) + flowB * 0.52);
  float wNacar = smoothstep(0.06, 0.86, (q2.x * 0.40 + q2.y * 0.74) - flowA * 0.44 + flowC * 0.20) * smoothstep(0.18, 0.86, rClamped);
  float wPliegue = smoothstep(0.28, 0.90, abs(flowB) * 0.60 + (1.0 - max(ribbonWave, 0.0)) * 0.30) * smoothstep(0.24, 0.88, rClamped);

  vec3 glassCol = mix(vec3(0.996, 0.93, 0.88), uLuz, 0.62 + 0.34 * wLuz);
  glassCol = mix(glassCol, uCielo, 0.56 * wCielo);
  glassCol = mix(glassCol, uNacar, 0.46 * wNacar);
  glassCol = mix(glassCol, uProfundo, 0.22 * wPliegue);

  // Dispersión nacarada suave en el borde interno del vidrio.
  float fresnel = pow(clamp(1.0 - z, 0.0, 1.0), 1.95);
  vec3 prism = mix(uHalo, mix(uNacar, vec3(1.0, 0.94, 0.90), 0.32), 0.5 + 0.5 * sin(atan(sp.y, sp.x) * 2.0 + 1.05 + sw * 0.38));
  glassCol = mix(glassCol, prism, fresnel * 0.46);

  // Núcleo neblinoso porcelana más compacto y flotante para no blanquear todo el interior.
  vec2 mistOffset = 0.08 * vec2(cos(sw * 0.60), sin(sw * 0.50));
  float mistDist = length((sp / radius) - mistOffset);
  float centerMist = exp(-pow(mistDist / (0.34 + 0.05 * speakLift), 2.1));
  float mistMod = 0.88 + 0.12 * snoise(vec3(q2 * 2.0, sw * 0.28));
  glassCol = mix(glassCol, uNucleo, clamp(centerMist * mistMod * 0.56, 0.0, 0.54));

  // --------- 3. Arcos cáusticos curvos internos (pliegues de vidrio) ---------
  vec2 arcUv = sp / radius;
  float arcDrift = 0.075 * sin(sw * 0.62) + 0.045 * speakLift * sin(uTime * 3.1);
  float arc1 = crescentArc(arcUv, vec2(-0.18 + arcDrift, 0.06), -0.58 + 0.15 * sin(sw * 0.36), 0.52, 0.052, 1.0);
  float arc2 = crescentArc(arcUv, vec2(0.22 - arcDrift * 0.8, -0.10), 2.48 + 0.16 * cos(sw * 0.32), 0.48, 0.046, 1.0);
  float arc3 = crescentArc(arcUv, vec2(0.06, -0.32 + arcDrift * 0.6), 0.62 - 0.13 * sin(sw * 0.44), 0.58, 0.058, -1.0);

  float causticMask = smoothstep(0.95, 0.18, rClamped);
  float arcEnergy = 0.92 + 0.18 * uReady + 0.65 * speakLift;
  glassCol += vec3(0.86, 0.52, 0.36) * arc1 * causticMask * 0.46 * arcEnergy;
  glassCol += mix(uLuz, vec3(1.0), 0.60) * arc2 * causticMask * 0.48 * arcEnergy;
  glassCol += mix(uCielo, uNacar, 0.44) * arc3 * causticMask * 0.38 * arcEnergy;

  // Destello especular orbital + halo luminoso suave en el borde.
  vec2 specCenter = vec2(-0.24 + 0.10 * cos(sw * 0.48), 0.28 + 0.08 * sin(sw * 0.42));
  float topGlow = exp(-pow(length(arcUv - specCenter) / 0.42, 2.0)) * 0.28;
  float rimSoftLight = smoothstep(0.62, 0.98, rClamped) * (0.30 + 0.12 * uReady + 0.18 * speakLift);
  glassCol = mix(glassCol, mix(uHalo, uNucleo, 0.42), rimSoftLight * 0.58);
  glassCol += vec3(1.0) * topGlow * (0.68 + 0.32 * ribbonWave2);

  // Compuesto suave de halo + esfera sin borde gris ni costura dura.
  float innerFill = smoothstep(1.06, 0.84, rn);
  float combinedAlpha = clamp(max(haloAlpha, sphereMask), 0.0, 1.0);
  vec3 finalCol = mix(haloCol, glassCol, innerFill);
  finalCol = mix(finalCol, haloCol, ringBand * (1.0 - innerFill * 0.72) * (0.50 + 0.12 * uReady));
  finalCol = clamp(finalCol, 0.0, 1.0);

  gl_FragColor = vec4(finalCol, combinedAlpha);
}
`
