# Build del frontend Vite y servido con nginx.
# Contexto: frontend/. nginx.conf llega por el contexto adicional `docker`
# (infra/docker), p. ej. en compose: additional_contexts: { docker: ../infra/docker }.
FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
# Vite embebe las VITE_* en el bundle al compilar: se pasan como build args.
ARG VITE_API_URL=http://localhost:3000
ENV VITE_API_URL=$VITE_API_URL
RUN npm run build

FROM nginx:alpine AS runtime
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=docker nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
