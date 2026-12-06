# syntax=docker/dockerfile:1
# Catalog monitor. Build from the repository root, which holds the catalog bundle:
#   docker build -f services/catalog-monitor/Dockerfile .
# Vet and tests run as part of the build.
ARG GO_IMAGE=golang:1.25-bookworm@sha256:3b4a11519ad929d1e1d261a12cff056f0c85b735253d7d861346b9c6f8b36437
ARG RUNTIME_IMAGE=gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab

FROM ${GO_IMAGE} AS build
WORKDIR /src
COPY services/catalog-monitor/go.mod services/catalog-monitor/go.sum ./
RUN go mod download
COPY services/catalog-monitor/*.go ./
RUN go vet ./... && go test ./... && CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /out/catalog-monitor .

FROM ${RUNTIME_IMAGE}
COPY --from=build /out/catalog-monitor /usr/local/bin/catalog-monitor
COPY packages/catalog/generated/catalog.json /app/catalog.json
ENV FM_CATALOG_PATH=/app/catalog.json
USER nonroot
ENTRYPOINT ["/usr/local/bin/catalog-monitor"]
