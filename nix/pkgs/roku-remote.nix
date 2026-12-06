{ rustPlatform, fetchFromGitHub, pkg-config, wrapGAppsHook4, gtk4, libadwaita, lib }:
rustPlatform.buildRustPackage (finalAttrs: {
  pname = "roku-remote";
  version = "0.2.0";

  src = fetchFromGitHub {
    owner = "NelsonScott";
    repo = "remote";
    rev = "v${finalAttrs.version}";
    hash = "sha256-0fsYCrNG/3/nZjpal9PGbIg6HfYZrBMDxleUQy+CB+Y=";
  };

  cargoHash = "sha256-ZO+zAYZsGvjyFHAP6UMqWRVl8sj413DNeCXdmGyT81M=";

  nativeBuildInputs = [ pkg-config wrapGAppsHook4 ];
  buildInputs = [ gtk4 libadwaita ];

  # Single-line header title, and colors from libadwaita's variables instead
  # of a hardcoded palette, so the system theme applies.
  patches = [ ./roku-remote-theme.patch ];

  cargoBuildFlags = [ "--bin" "remote" ];

  # Same files the upstream RPM spec installs.
  postInstall = ''
    rm -f $out/bin/fake-roku
    id=xyz.scottnelson.Remote
    install -Dm644 data/$id.desktop $out/share/applications/$id.desktop
    for s in 16 24 32 48 64 128 256 512; do
      install -Dm644 data/icons/hicolor/''${s}x''${s}/apps/$id.png \
        $out/share/icons/hicolor/''${s}x''${s}/apps/$id.png
    done
    install -Dm644 data/$id-symbolic.svg $out/share/icons/hicolor/symbolic/apps/$id-symbolic.svg
    install -Dm644 data/$id.metainfo.xml $out/share/metainfo/$id.metainfo.xml
  '';

  meta = {
    description = "Roku remote for the GNOME desktop (GTK4, libadwaita)";
    homepage = "https://github.com/NelsonScott/remote";
    license = lib.licenses.mit;
    platforms = lib.platforms.linux;
    mainProgram = "remote";
  };
})
