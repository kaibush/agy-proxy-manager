# Third-party components

AGY Proxy Manager is licensed under MIT. It runs Mihomo as a separate executable; the Docker image copies that executable from the official `metacubex/mihomo` image.

Mihomo is licensed under GNU GPL v3. Its source, license and release history are available at https://github.com/MetaCubeX/mihomo. The image pins version `v1.19.33`; corresponding source is https://github.com/MetaCubeX/mihomo/tree/v1.19.33. Users distributing modified Mihomo binaries must satisfy its license requirements.

AGY itself is not bundled. Supply your own executable and authentication data if you want in-container AGY verification. The image can provide proxy forwarding without AGY installed.

Frontend and backend dependencies retain their respective upstream licenses. Dependency versions are recorded in `go.sum` and `web/package-lock.json`.
