.PHONY: build web test docker clean
build: web
	go build -trimpath -o build/agy-proxy ./cmd/agy-proxy
web:
	cd web && npm ci && npm run build
test:
	go test ./...
	go vet ./...
	cd web && npm test
docker:
	docker build -t agy-proxy-manager:local .
clean:
	rm -rf build web/dist
