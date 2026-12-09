FROM golang:1.25-bookworm AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY *.go schema.sql ./
RUN CGO_ENABLED=0 go build -trimpath -o /cardloop .
FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /cardloop /cardloop
ENTRYPOINT ["/cardloop"]
