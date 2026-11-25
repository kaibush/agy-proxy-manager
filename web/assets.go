package web

import "embed"

// Assets contains the production frontend. Build web/ before compiling Go.
//
//go:embed all:dist
var Assets embed.FS
