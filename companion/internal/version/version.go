package version

// Version is the companion release version (e.g. "3.0"), injected at build time
// with -ldflags "-X github.com/maksimts-kool/scrshift2/companion/internal/version.Version=...".
var Version = "3.0"

const (
	ReleasesRepo = "maksimts-kool/scrshift2"
	ReleasesPage = "https://github.com/" + ReleasesRepo + "/releases"
	DefaultSite  = "https://scrshift2.vercel.app"
)
