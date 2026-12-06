# Fase 0 — Setup y Pre-chequeos Críticos (15 minutos antes de programar)

> **Objetivo:** Destrabar telefonía real, URL HTTPS pública, voz, LLM y base de datos **antes** de escribir una sola línea de lógica. Si Twilio o la URL pública fallan en la hora 10, pierdes el MVP; si los pruebas en los primeros 15 minutos, trabajas sobre seguro.

---

## 1. Pre-chequeo crítico de 15 min (ANTES de programar)

### 1.1 Cuenta Twilio (telefonía saliente real a Chile `+56`)

- [ ] **Verificar tipo de cuenta:** Si la cuenta es *Trial*, tener presente 3 restricciones críticas:
  1. Solo permite llamar a números previamente verificados en **Verified Caller IDs** (agrega aquí los teléfonos de prueba del equipo y del presentador).
  2. Agrega una locución automática al inicio (*"You have a trial account..."*), lo que puede confundir al paciente o al agente ElevenLabs en los primeros 3 segundos.
  3. **Recomendación `[D0]`:** cargar al menos USD $20 para pasar a cuenta paga (*Upgrade*), eliminar la locución trial y poder marcar a cualquier teléfono sin verificación previa.
- [ ] **Habilitar permisos geográficos para Chile (`+56`):**
  - En Twilio Console → **Voice** → **Settings** → **Geo Permissions** → buscar **Chile (+56)** y activar la casilla. Sin esto, las llamadas salientes fallan con error `21215` (*Account not authorized to call +56...*).
- [ ] **Número comprado / habilitado para voz:**
  - En **Phone Numbers** → **Manage** → **Active numbers**, confirmar que tienes al menos 1 número con capacidad **Voice** (`+1...` o `+56...`) y copiarlo en formato E.164 (ej. `+14155550100`).
- [ ] **Copiar credenciales:** `Account SID` (`AC...`) y `Auth Token`.

### 1.2 URL HTTPS pública desde el minuto 1

ElevenLabs y Twilio necesitan alcanzar tus endpoints (`/api/herramientas/[nombre]` y `/api/voz/eventos`) por HTTPS público, **no** `localhost`.

- [ ] **Opción A (Desarrollo local rápido):** Instalar y levantar `cloudflared` o `ngrok`:
  - `cloudflared tunnel --url http://localhost:3000` (te da `https://xxxx.trycloudflare.com` sin login), o `ngrok http 3000`.
- [ ] **Opción B (Staging continuo):** Conectar el repo a **Vercel** (Preview/Production URL) y desplegar desde el inicio.
- [ ] Guardar la URL pública en `PUBLIC_BASE_URL` (sin barra final, ej. `https://pabellon-demo.trycloudflare.com`).

### 1.3 ElevenLabs Agents conectado a Twilio

- [ ] Crear cuenta / workspace en **ElevenLabs** con acceso a **Conversational AI / Agents**.
- [ ] En **ElevenLabs** → **Phone Numbers** → **Import Phone Number (Twilio)**:
  - Ingresar el número Twilio (`TWILIO_PHONE_NUMBER`), `TWILIO_ACCOUNT_SID` y `TWILIO_AUTH_TOKEN`.
  - Confirmar que ElevenLabs muestra el número como **Connected / Active** y copiar el `ELEVENLABS_PHONE_NUMBER_ID`.
- [ ] Generar API Key de ElevenLabs (`ELEVENLABS_API_KEY`) y anotar que en la Fase 3 configuraremos el `ELEVENLABS_AGENT_ID` y el `ELEVENLABS_WEBHOOK_SECRET`.

### 1.4 DeepSeek V4.1 Flash (API OpenAI-compatible)

- [ ] Obtener API Key en la consola de **DeepSeek** (`DEEPSEEK_API_KEY`).
- [ ] Verificar que el endpoint `https://api.deepseek.com/v1` responde con el modelo `deepseek-chat` (o el identificador vigente de DeepSeek V4.1 Flash) mediante un `curl` simple de prueba.

### 1.5 Postgres administrado (Neon o Supabase)

- [ ] Crear proyecto en **Neon** (recomendado por velocidad de ramas y serverless) o **Supabase**.
- [ ] Copiar la cadena de conexión `DATABASE_URL` con SSL (`?sslmode=require`).

---

## 2. Variables de entorno exactas (`.env.example`)

Crea `.env.example` en la raíz del proyecto (y copia a `.env.local` con valores reales; **nunca** subas `.env.local` a Git):

```env
# Base de datos Postgres (Neon / Supabase)
DATABASE_URL="postgresql://user:password@ep-example.us-east-2.aws.neon.tech/pabellon?sslmode=require"

# URL pública HTTPS (cloudflared / ngrok / Vercel) sin slash final
PUBLIC_BASE_URL="https://tu-tunel-o-dominio.trycloudflare.com"

# Telefonía Twilio
TWILIO_ACCOUNT_SID="ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
TWILIO_AUTH_TOKEN="xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
TWILIO_PHONE_NUMBER="+14155550100"

# Voz ElevenLabs Agents
ELEVENLABS_API_KEY="sk_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
ELEVENLABS_AGENT_ID="agent_xxxxxxxxxxxxxxxxxxxxxxxx"
ELEVENLABS_PHONE_NUMBER_ID="phnum_xxxxxxxxxxxxxxxxxxxxxxxx"
ELEVENLABS_WEBHOOK_SECRET="whsec_xxxxxxxxxxxxxxxxxxxxxxxx"
ELEVENLABS_TOOL_TOKEN="token-compartido-herramientas-demo"

# Extractor LLM (DeepSeek V4.1 Flash - OpenAI compatible)
DEEPSEEK_API_KEY="sk-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
DEEPSEEK_BASE_URL="https://api.deepseek.com/v1"
DEEPSEEK_MODEL="deepseek-chat"

# Teléfono real del presentador para prueba en vivo (formato E.164)
DEMO_PRESENTER_PHONE="+56912345678"
```

---

## 3. Scaffold del proyecto (Next.js + TS `strict` + Tailwind + Drizzle + Vitest)

Ejecuta estos comandos en la raíz del proyecto (`C:\Users\ben\paseo-plugins\hackinfrafuturo`) cuando empieces la implementación:

- [ ] **Inicializar Next.js App Router con TypeScript y Tailwind:**
  ```bash
  npx create-next-app@latest . --typescript --tailwind --eslint --app --src-dir --import-alias "@/*"
  ```
  *(Nota: si el repo ya tiene `docs/` y `.gitignore`, verifica que `create-next-app` no sobrescriba `docs/` ni `.gitignore` sin revisar `git status`.)*

- [ ] **Verificar `tsconfig.json` con `"strict": true`:**
  - Confirmar `"strict": true`, `"noUncheckedIndexedAccess": true` y alias `"@/*": ["./src/*"]`.

- [ ] **Instalar dependencias de producción y desarrollo:**
  ```bash
  npm install drizzle-orm postgres zod openai lucide-react
  npm install -D drizzle-kit vitest @vitejs/plugin-react tsx
  ```

- [ ] **Crear estructura de las 4 capas SWE:**
  ```text
  src/
    domain/          # Reglas puras sin I/O (Pre-flight, ruteo, reemplazos, estados)
    adapters/        # ElevenLabs+Twilio, DeepSeek, Drizzle repos
    application/     # Casos de uso transaccionales e idempotentes
    app/             # UI Next.js + Route Handlers delgados con Zod
  ```

- [ ] **Configurar `drizzle.config.ts` y `vitest.config.ts`:**
  - `drizzle.config.ts` apuntando a `src/adapters/db/schema.ts` y leyendo `DATABASE_URL`.
  - `vitest.config.ts` con alias `@` hacia `./src` para correr pruebas puras en milisegundos.

- [ ] **Agregar scripts en `package.json`:**
  - `"test": "vitest run"`
  - `"test:watch": "vitest"`
  - `"db:push": "drizzle-kit push"`
  - `"db:seed": "tsx src/adapters/db/seed.ts"`
  - `"typecheck": "tsc --noEmit"`

---

## 4. Checklist de "Hello World" verificado

Antes de pasar a la Fase 1, valida que todo lo siguiente esté en verde:

- [ ] `npm run dev` levanta en `http://localhost:3000` sin errores.
- [ ] `curl https://<tu-PUBLIC_BASE_URL>/api/health` (un endpoint mínimo `{ ok: true }`) responde `200 OK` desde Internet.
- [ ] `npm run typecheck` pasa con `0` errores bajo `strict: true`.
- [ ] `npm test` ejecuta Vitest correctamente (aunque sea 1 test dummy inicial).
- [ ] Twilio tiene **Geo Permissions Chile (+56)** activado y el número importado aparece activo en ElevenLabs.
- [ ] `DATABASE_URL` conecta a Neon/Supabase (`npx drizzle-kit push` no da error de red/auth).

> **Siguiente paso:** Continúa con [01-datos-y-contratos.md](01-datos-y-contratos.md) para crear el esquema Drizzle, los índices de concurrencia y los contratos Zod.
