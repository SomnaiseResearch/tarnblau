# syntax=docker/dockerfile:1
# Key custody service: docker build services/vault. The tests run as part of the build.
ARG RUST_IMAGE=rust:1.99.1-slim-bookworm@sha256:f2c004e3d2d8b547e8cf7ffbc29205385f4e71d23e53e4e383065db5e9f822cd
ARG RUNTIME_IMAGE=gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f

FROM ${RUST_IMAGE} AS build
WORKDIR /src
# Fetch dependencies in their own layer, with placeholder sources that the real ones replace.
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
RUN mkdir src && echo 'fn main() {}' > src/main.rs && touch src/lib.rs && cargo fetch --locked
COPY src ./src
COPY examples ./examples
COPY testdata ./testdata
RUN cargo test --release --locked && cargo build --release --locked --bin forget-me-vault

FROM ${RUNTIME_IMAGE}
COPY --from=build /src/target/release/forget-me-vault /usr/local/bin/forget-me-vault
ENV FM_VAULT_BIND=0.0.0.0:4010
EXPOSE 4010
USER nonroot
ENTRYPOINT ["/usr/local/bin/forget-me-vault"]
