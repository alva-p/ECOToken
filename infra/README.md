# ECOToken — Despliegue e infraestructura (E11-HU02)

Cómo configurar, desplegar y verificar cada componente de ECOToken: **backend**
(NestJS + PostgreSQL), **frontend** (React + Vite) y **contratos** (Solidity, Foundry).
Cada procedimiento indica cómo comprobar que funcionó. Ningún archivo de este repo
contiene secretos reales: los valores sensibles van en `.env` (no versionado).

```
infra/
├── docker/
│   ├── backend.Dockerfile    # imagen de producción del backend (build multi-stage)
│   ├── frontend.Dockerfile   # build Vite servido con nginx
│   └── nginx.conf            # SPA fallback para el frontend
└── deploy/
    └── homelab/              # backend de develop 24/7 (compose + systemd + backups)
```

## 1. Ambientes

| Ambiente | Para qué | Backend | Frontend | Blockchain | Detalle |
|---|---|---|---|---|---|
| **Local** | Desarrollo | `docker compose` raíz → `localhost:3000` | Vite dev → `localhost:5173` | Sin configurar, o anvil, o Sepolia | [§4](#4-local-con-docker) |
| **E2E / CI** | Tests end-to-end | Imagen `backend.Dockerfile` → `localhost:3100` | Imagen `frontend.Dockerfile` → `localhost:8080` | anvil + deploy automático | [`e2e/README.md`](../e2e/README.md) |
| **Develop (demo)** | El sistema que usa el equipo | Homelab (Docker) detrás de Cloudflare Tunnel | Vercel, rama `main` | Sepolia | [§6](#6-backend-homelab) y [§7](#7-frontend-vercel) |

```
Usuarios ─► eco-token-ruddy.vercel.app ─(/api/*)─► ecotoken-api.alvaropineda.xyz
             (Vercel, rama main)                    └─ Cloudflare Tunnel ─► homelab:3300 (Docker, rama develop)
                                                                              └─ Sepolia (contrato ECOToken)
```

Flujo de ramas: los PR se integran a `develop`. El homelab se actualiza solo desde
`develop` (cada 5 min) y la Action `sync-main.yml` deja `main` igual a `develop`
cuando el CI pasa, lo que dispara el deploy de Vercel.

## 2. Prerrequisitos

| Herramienta | Versión | Para |
|---|---|---|
| Git | cualquiera reciente | clonar con submódulos (`contracts/lib`) |
| Docker + Docker Compose v2 | Compose ≥ 2.20 | ambiente local, E2E y homelab |
| Node.js + npm | 20 o 22 (CI usa 20; imágenes, 22) | backend y frontend fuera de Docker, E2E |
| Foundry (`forge`, `cast`, `anvil`) | estable (`foundryup`) | contratos (solc 0.8.24, lo baja Foundry) |

```bash
git clone --recurse-submodules https://github.com/alva-p/ECOToken.git
cd ECOToken && git checkout develop
# si ya estaba clonado sin submódulos:
git submodule update --init --recursive
```

## 3. Variables de entorno

Las plantillas son `.env.example` (raíz, para `docker compose`), `backend/.env.example`,
`frontend/.env.example` e `infra/deploy/homelab/.env.example`. **Copiarlas a `.env` y nunca
commitear el `.env`.** Para generar secretos: `openssl rand -hex 32`.

### Backend

| Variable | Obligatoria | Descripción |
|---|---|---|
| `DATABASE_URL` | sí | `postgresql://usuario:clave@host:5432/ecotoken?schema=public` |
| `PORT` | no (3000) | Puerto HTTP |
| `CORS_ORIGIN` | sí | URL del frontend (también se usa en los links de verificación de certificados) |
| `JWT_SECRET` / `JWT_EXPIRES_IN` | sí / no (`1d`) | Firma de sesiones |
| `WALLET_ENCRYPTION_KEY` | sí | Cifra las claves custodiales de las empresas. **Si se pierde, no se recuperan las billeteras**: guardarla aparte del backup de la base |
| `SEPOLIA_RPC_URL` | para on-chain | RPC de la red (Alchemy/Infura en Sepolia, `http://localhost:8545` con anvil) |
| `ECOTOKEN_CONTRACT_ADDRESS` | para on-chain | Dirección del **proxy** (ver §5) |
| `ADMIN_PRIVATE_KEY` | para on-chain | Cuenta con `ADMIN_ROLE`: otorga roles y emite certificados |
| `MINTER_PRIVATE_KEY` | para acuñar | Cuenta con `MINTER_ROLE` |
| `BURNER_PRIVATE_KEY` | no | Burn (canjes); todavía no se usa |
| `EXPLORER_URL` | no | Explorador para los links de transacciones |
| `GAS_PRIORITY_GWEI` | no | Propina para acuñar más rápido si Sepolia se congestiona |
| `TRUST_PROXY` | no | Saltos de proxy delante del backend (homelab: `2`) |
| `UPLOADS_DIR` / `UPLOADS_DIR_LOGOS` | no | Dónde se guardan documentos de verificación y logos |
| `CERTIFICADOS_TOP_X`, `CERTIFICADOS_FACTOR_CO2_*` | no | Certificados mensuales (ver `backend/.env.example`) |

Si faltan `SEPOLIA_RPC_URL`, `ECOTOKEN_CONTRACT_ADDRESS` o `ADMIN_PRIVATE_KEY`, el backend
**arranca igual**, con la integración on-chain deshabilitada (lo avisa en el log). En ese modo
las entregas se registran pero no se acuñan (quedan en REGISTRADO) y el saldo se calcula desde la base.

### Frontend

Vite embebe estas variables **al compilar**: un cambio exige rebuild/redeploy.

| Variable | Descripción |
|---|---|
| `VITE_API_URL` | URL del backend. Local: `http://localhost:3000`; Vercel: `/api` (usa el rewrite) |
| `VITE_EXPLORER_URL` | Explorador de bloques para los links (`https://sepolia.etherscan.io`) |
| `VITE_WS_URL` | Reservada (sin uso por ahora) |

## 4. Local con Docker

Levanta PostgreSQL, el backend (`start:dev`, con recarga) y el frontend (Vite) montando el
código del repo.

```bash
cp .env.example .env           # opcional: cambiar puertos, secretos o la conexión a Sepolia
docker compose up -d           # la 1ª vez tarda unos minutos (npm install dentro de los contenedores)
docker compose exec backend npx prisma db seed     # estados, materiales y usuarios de prueba
```

**Verificación:**

```bash
curl localhost:3000/health     # {"status":"ok","db":"up",...}
```

- Abrir <http://localhost:5173> e ingresar con `admin@ecotoken.test` / `admin1234`.
- Otros usuarios del seed: `coop@ecotoken.test` / `coop1234` y `municipio@ecotoken.test` / `municipio1234`.
- Datos de demostración (opcional, una sola vez): `docker compose exec backend npm run prisma:seed:demo`.

Logs: `docker compose logs -f backend`. Para bajar todo: `docker compose down`, o `down -v` si además
querés borrar la base. Puertos por defecto: 5432, 3000 y 5173 (se cambian con `POSTGRES_PORT`,
`BACKEND_PORT` y `FRONTEND_PORT`; si cambiás los dos últimos, ajustá también `CORS_ORIGIN` y `VITE_API_URL`).

Sin Docker para backend y frontend (solo la base en Docker): `docker compose up -d postgres` y seguir
[`backend/README.md`](../backend/README.md) (`npm install`, `prisma migrate dev`, `prisma db seed`,
`npm run start:dev`) y, en `frontend/`, `npm install && npm run dev`.

**On-chain en local:** hay dos opciones. Una es apuntar `SEPOLIA_RPC_URL`/`ECOTOKEN_CONTRACT_ADDRESS`/claves a
Sepolia, con billeteras de testnet propias. La otra es usar anvil como en §5.1. En ambos casos la cooperativa
del seed (`0x1111…111a`) necesita `VALIDATOR_ROLE` para registrar entregas.

## 5. Contratos

El token es `contracts/src/ECOToken.sol`, desplegado detrás de un **proxy UUPS**. Siempre se usa la
dirección del proxy; la implementación es interna.

```bash
cd contracts
forge build
forge test            # el CI exige además ≥ 90 % de cobertura de funciones: forge coverage
```

### 5.1 Red local (anvil)

```bash
anvil                                   # terminal aparte, RPC http://localhost:8545
# Cuenta 0 de anvil (pública, solo para pruebas):
export PK=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
export ADDR=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
ADMIN_ADDRESS=$ADDR MINTER_ADDRESS=$ADDR forge script script/DeployECOToken.s.sol \
  --rpc-url http://localhost:8545 --private-key $PK --broadcast
# En un anvil recién iniciado, el proxy queda en 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512
cast send 0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512 "grantRole(bytes32,address)" \
  $(cast keccak VALIDATOR_ROLE) 0x111111111111111111111111111111111111111a \
  --rpc-url http://localhost:8545 --private-key $PK
```

Después, en el backend: `SEPOLIA_RPC_URL=http://localhost:8545` (o `http://host.docker.internal:8545`
desde el contenedor), `ECOTOKEN_CONTRACT_ADDRESS` = proxy y `ADMIN_PRIVATE_KEY` = `MINTER_PRIVATE_KEY` = `$PK`.
Es lo mismo que automatiza el servicio `deployer` de [`e2e/docker-compose.yml`](../e2e/docker-compose.yml).

**Verificación:** `cast call <proxy> "symbol()(string)" --rpc-url http://localhost:8545` → `"ECO"`.

### 5.2 Sepolia

Despliegue vigente, upgrades históricos y la Vault (cuenta admin) están documentados en
[`contracts/README.md`](../contracts/README.md). **Antes de desplegar, leerlo:** en general no
corresponde un deploy nuevo sino un **upgrade** del proxy existente, para conservar balances y roles.

Requisitos: ETH de Sepolia en la cuenta admin (faucets en `contracts/README.md`), un RPC
(`SEPOLIA_RPC_URL`) y, para verificar el código, `ETHERSCAN_API_KEY`. La clave se usa desde un
keystore de Foundry y nunca en texto plano:

```bash
cast wallet import ecotoken-admin --interactive      # una vez; pide la clave privada y una contraseña

# Upgrade (caso normal): sube una implementación nueva al proxy existente
ECOTOKEN_PROXY_ADDRESS=0x659BDe074Dd65f9C443705Be9225bd823029E49E \
forge script script/UpgradeECOToken.s.sol --rpc-url $SEPOLIA_RPC_URL --account ecotoken-admin \
  --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY

# Deploy desde cero (solo para un ambiente nuevo: crea otro token, sin saldos ni roles)
ADMIN_ADDRESS=<admin> MINTER_ADDRESS=<minter> \
forge script script/DeployECOToken.s.sol --rpc-url $SEPOLIA_RPC_URL --account ecotoken-admin \
  --broadcast --verify --etherscan-api-key $ETHERSCAN_API_KEY
```

Después de un deploy desde cero:
1. Poner la dirección del **proxy** en `ECOTOKEN_CONTRACT_ADDRESS` del backend y reiniciarlo.
2. `initialize()` solo asigna `ADMIN`, `MINTER` y `EMERGENCY`. El `VALIDATOR_ROLE` de cada cooperativa
   se otorga al darla de alta desde el panel admin (E4-HU01) o desde `/admin/roles`.
3. Registrar el deploy (dirección, tx, bloque) en `contracts/README.md`.

**Verificación:** el contrato aparece verificado en `https://sepolia.etherscan.io/address/<proxy>#code`
y el panel admin → *Contrato* muestra los datos on-chain.

## 6. Backend (homelab)

El backend de `develop` corre 24/7 en el homelab con
[`deploy/homelab/docker-compose.yml`](deploy/homelab/docker-compose.yml): Postgres sin puerto publicado
y el backend en `127.0.0.1:3300`, publicado por Cloudflare Tunnel. La puesta en marcha completa
(secretos, túnel, timer de actualización y backups) está en
[`deploy/homelab/README.md`](deploy/homelab/README.md). En resumen:

```bash
cd infra/deploy/homelab
cp .env.example .env && chmod 600 .env      # completar (claves de testnet sin fondos reales)
./actualizar.sh --forzar                      # build de backend.Dockerfile + migraciones al arrancar
curl localhost:3300/health                    # {"status":"ok","db":"up",...}
```

- **Actualización:** `ecotoken-actualizar.timer` corre `actualizar.sh` cada 5 min. Si hay commits
  nuevos en `origin/develop`, hace rebuild. Redeploy manual: `./actualizar.sh --forzar`.
- **Migraciones:** el contenedor corre `prisma migrate deploy` al arrancar. No hace falta correrlas a mano.
- **Backups:** `backup.sh` (cron diario) hace `pg_dump` y conserva 7. Guardar también `WALLET_ENCRYPTION_KEY`.

La misma imagen sirve en cualquier host con Docker: `docker build -f infra/docker/backend.Dockerfile backend`
y correrla con las variables de §3.

## 7. Frontend (Vercel)

Vercel despliega **producción desde `main`** y previews de cada PR.

| Configuración del proyecto | Valor |
|---|---|
| Root Directory | `frontend` |
| Framework / Build / Output | Vite / `npm run build` / `dist` |
| Variable `VITE_API_URL` | `/api` (Production y Preview) |

`frontend/vercel.json` reenvía `/api/*` al backend del homelab, así el navegador solo habla con
el dominio de Vercel (sin CORS ni URL del backend expuesta). También define el fallback SPA y los headers de seguridad.
Si cambia el dominio del backend, se edita la regla `/api/:path*` de ese archivo.

Fuera de Vercel: `docker build -f infra/docker/frontend.Dockerfile --build-context docker=infra/docker
--build-arg VITE_API_URL=<url-backend> frontend` genera una imagen nginx con el fallback SPA.

**Verificación:** abrir la URL de Vercel e iniciar sesión. En DevTools → Network, las llamadas van a
`/api/...` y responden 200.

## 8. Problemas frecuentes

| Síntoma | Causa / solución |
|---|---|
| `Could not parse schema engine response` / `failed to detect libssl` | Prisma en Alpine sin OpenSSL. Las imágenes y el compose ya lo instalan (`apk add openssl`). Si se usa otra imagen, agregarlo |
| `ECONNREFUSED`/`Can't reach database server` al migrar | La base todavía no aceptaba conexiones o el `DATABASE_URL` apunta a `localhost` desde un contenedor (usar el nombre del servicio, `postgres`) |
| Error de CORS en el navegador | `CORS_ORIGIN` no coincide exacto (esquema + host + puerto) con la URL del frontend |
| La cooperativa no puede registrar entregas (`403 … VALIDATOR_ROLE`) | Su wallet no tiene el rol en *ese* contrato. Otorgarlo (§5) o revisar que `ECOTOKEN_CONTRACT_ADDRESS` sea el proxy correcto |
| Entrega registrada pero sin tx | Falta `MINTER_PRIVATE_KEY`, la cuenta no tiene ETH o el RPC no responde: queda en REGISTRADO y se reintenta desde el panel de la cooperativa |
| Saldo ECO "~0" en MetaMask/Etherscan | Implementación vieja con 18 decimales: el upgrade del 2026-08-31 lo pone en 0 (ver `contracts/README.md`) |
| Producción: **todas** las llamadas `/api` dan 403 | Challenge de Cloudflare al proxy de Vercel. Mirar el header `cf-mitigated: challenge` de la respuesta y desactivar el challenge/bot fight para el host del API |
| Muchos usuarios comparten el límite de 5 logins/min | `TRUST_PROXY` mal configurado para la cadena de proxies (homelab: `2`) |
| `forge build` falla por imports de OpenZeppelin | Faltan los submódulos: `git submodule update --init --recursive` |
| Puerto ocupado al levantar el compose | Cambiar `POSTGRES_PORT`/`BACKEND_PORT`/`FRONTEND_PORT` en `.env` (§4) |

## 9. Validación cruzada

Criterio de E11-HU02: un integrante **distinto del autor** reproduce los ambientes siguiendo solo
este documento. Anotar el resultado y corregir el documento si algún paso no alcanzó.

| Fecha | Integrante | Sección | Resultado | Observaciones / correcciones |
|---|---|---|---|---|
| 09/12/2026 | Pineda Álvaro (autor) | §4 Local, §5.1 anvil, e2e | OK | Arreglados en esta misma HU: faltaba OpenSSL en el compose y `BACKEND_PORT` rompía el puerto interno |
| 09/12/2026 | Rojas Pessuto Tobías | §4 Local con Docker | OK | Compose, seed y login siguiendo los pasos, sin correcciones |
| 09/12/2026 | Rojas Pessuto Tobías | §5 Contratos (anvil y build/test) | OK | Sin correcciones |
| 09/12/2026 | Rojas Pessuto Tobías | §6 / §7 (lectura y verificación de los ambientes desplegados) | OK | Sin correcciones |
