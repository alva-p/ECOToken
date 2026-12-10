# E2E (E11-HU01)

Suite Playwright del flujo principal: **registro de empresa → ingreso de material
por la cooperativa → mint on-chain → la empresa ve su saldo**.

Corre contra un ambiente Docker aislado (`docker-compose.yml` de esta carpeta):

| Servicio | Qué hace |
|---|---|
| `postgres` | Base efímera (tmpfs): cada `up` arranca de cero |
| `anvil` | Nodo EVM local (Foundry) |
| `deployer` | Despliega `ECOToken` (proxy UUPS) con `contracts/script/DeployECOToken.s.sol` y da `VALIDATOR_ROLE` a la cooperativa del seed; termina y sale |
| `backend` | `infra/docker/backend.Dockerfile` + migraciones + seed (usuarios de prueba) → `localhost:3100` |
| `frontend` | `infra/docker/frontend.Dockerfile` (nginx) → `localhost:8080` |

Todas las claves son las cuentas públicas de prueba de anvil: no hay secretos.

## Local

Requisitos: Docker con Compose v2, Node 20+, `contracts/lib` inicializado
(`git submodule update --init --recursive`).

```bash
cd e2e
npm ci
npx playwright install chromium   # una vez
npm run env:up                    # build + espera a que todo esté healthy (~2 min la 1ª vez)
npm test                          # la suite; repetible sin reiniciar el ambiente
npx playwright show-report        # reporte HTML (trazas y capturas si falla)
npm run env:down                  # baja todo y borra los datos
```

Cada corrida usa una empresa nueva (CUIT y email aleatorios), así que se puede
repetir contra el mismo ambiente.

## CI

Job `e2e` de `.github/workflows/ci.yml`: corre en cada PR a `develop`/`main`,
levanta el mismo `docker-compose.yml`, ejecuta la suite y sube
`playwright-report` como artefacto. Si falla, imprime los logs de los contenedores.
