package main

import (
	"fmt"
	"os"
	"path/filepath"

	"github.com/maksimts-kool/scrshift2/companion/internal/icons"
)

func main() {
	outDir := "packaging/icons"
	if len(os.Args) > 1 {
		outDir = os.Args[1]
	}
	if err := os.MkdirAll(outDir, 0o755); err != nil {
		panic(err)
	}

	png256 := icons.DrawPNG(icons.StateApp, 256)
	if err := os.WriteFile(filepath.Join(outDir, "scr-companion-256.png"), png256, 0o644); err != nil {
		panic(err)
	}

	ico := icons.DrawICO(icons.StateApp, []int{16, 24, 32, 48, 64, 128, 256})
	if err := os.WriteFile(filepath.Join(outDir, "scr-companion.ico"), ico, 0o644); err != nil {
		panic(err)
	}

	fmt.Printf("wrote icons to %s\n", outDir)
}
