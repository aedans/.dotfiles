# The extension's TypeScript, compiled to the JavaScript GNOME Shell loads,
# against the types of the libraries it runs with, so that an API they drop
# fails the build rather than the extension's load. @girs' published types lag
# GNOME's releases, so the gi:// libraries' are generated here from this
# system's own mutter and shell, patches included; GNOME Shell's JS modules
# keep @girs' types, with what the patches add to them in ambient.d.ts.
# out: the JavaScript. types: the generated @girs packages, for editors (see
# install-types.sh).
{ lib, buildNpmPackage, mutter, gnome-shell, gobject-introspection, glib
, gsettings-desktop-schemas, graphene, pango, harfbuzz, at-spi2-core, gdk-pixbuf, gcr_4
, networkmanager, polkit, json-glib }:
let
  mutterVersion = lib.versions.major mutter.version;
  shellVersion = lib.versions.major gnome-shell.version;
  # The shell installs only typelibs for these; their GIRs are regenerated
  # from those.
  shellNamespaces = map (name: "${name}-${shellVersion}") [ "St" "Shell" ];
  namespaces = map (name: "${name}-${mutterVersion}") [ "Meta" "Clutter" "Cogl" "Mtk" ]
    ++ shellNamespaces;

  # What the shell's libraries include, by GIR and by typelib.
  girLibraries = [
    gobject-introspection glib gsettings-desktop-schemas graphene pango harfbuzz at-spi2-core
    gdk-pixbuf gcr_4 networkmanager polkit json-glib
  ];
  girDirectories = map (p: "${lib.getDev p}/share/gir-1.0") girLibraries
    ++ [ "${gnome-shell}/share/gnome-shell" ];
  typelibPath = lib.concatStringsSep ":" ([
    "${mutter}/lib/mutter-${mutterVersion}"
    "${gnome-shell}/lib/gnome-shell"
  ] ++ map (p: "${lib.getLib p}/lib/girepository-1.0") girLibraries);
in
buildNpmPackage {
  pname = "gnome-shell-extension-workspace-colors-js";
  version = "1";
  outputs = [ "out" "types" ];
  src = lib.fileset.toSource {
    root = ./.;
    fileset = lib.fileset.difference
      (lib.fileset.unions [
        ./package.json
        ./package-lock.json
        ./tsconfig.json
        (lib.fileset.fileFilter (f: f.hasExt "ts") ./.)
      ])
      (lib.fileset.unions [
        (lib.fileset.maybeMissing ./node_modules)
        (lib.fileset.maybeMissing ./dist)
      ]);
  };
  npmDepsHash = "sha256-aq+8V9XBoHac2Cwya6RkYRlB3SixRsfAzSNnJm0Q+S4=";
  # The generated packages replace @girs' published ones, except GJS's own,
  # which ts-for-gir only templates.
  preBuild = ''
    mkdir girs
    cp ${mutter}/lib/mutter-${mutterVersion}/*.gir girs/
    for namespace in ${lib.escapeShellArgs shellNamespaces}; do
      GI_TYPELIB_PATH=${typelibPath} ${lib.getDev gobject-introspection}/bin/g-ir-generate \
        -o girs/$namespace.gir ${gnome-shell}/lib/gnome-shell/$namespace.typelib
    done
    node_modules/.bin/ts-for-gir generate ${lib.escapeShellArgs namespaces} --package \
      --outdir generated --ignoreVersionConflicts --noComments \
      -g girs ${lib.concatMapStringsSep " " (d: "-g ${d}") girDirectories}
    rm -rf generated/gjs
    for package in generated/*; do
      rm -rf node_modules/@girs/$(basename $package)
      cp -r $package node_modules/@girs/
    done
  '';
  installPhase = ''
    cp -r dist $out
    cp -r generated $types
  '';
}
