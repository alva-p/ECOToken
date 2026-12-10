#!/usr/bin/env bash
# Actividad de demo: carga aportes aleatorios reales (acuñados en Sepolia).
# El cron lo llama todos los días; solo corre los días 0, 3 y 7 de un ciclo de
# 9 días (contados desde la época Unix), o sea con intervalos de 3, 4 y 2 días.
set -euo pipefail

case $(( $(date +%s) / 86400 % 9 )) in
  0 | 3 | 7)
    exec docker exec ecotoken-develop-backend-1 \
      node dist/scripts/cargar-aportes-reales.js --aleatorio --ejecutar
    ;;
esac
