FROM oven/bun:1.4.5 AS web
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY index.html tsconfig.json ./
COPY src src
RUN bun --bun run build

FROM rust:1.98-trixie AS build
WORKDIR /app
COPY Cargo.toml Cargo.lock build.rs ./
COPY backend backend
COPY --from=web /app/dist dist
RUN cargo build --locked --release && mkdir /data

FROM gcr.io/distroless/cc-debian13:nonroot
COPY --from=build --chown=1000:1000 /data /data
COPY --from=build /app/target/release/board /board
USER 1000:1000
ENV DATA_DIR=/data HOST=0.0.0.0
EXPOSE 8080
HEALTHCHECK CMD ["/board","--health"]
ENTRYPOINT ["/board"]
