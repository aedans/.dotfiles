# The workspace-colors GNOME Shell extension. It needs the shell patched with
# patches/st-tint.patch and patches/workspace-backgrounds.patch, and mutter
# with patches/cursor-recolor.patch.
# themes: see themes.nix. workspaces: theme names, one per workspace;
# workspaces past the end wrap around. cursorAccent: the color the cursor
# theme draws its accent with, which each workspace recolors.
{ lib, stdenvNoCC, callPackage, runCommand, imagemagick, writeText, themes, workspaces, cursorAccent }:
let
  uuid = "workspace-colors@hans";

  # The extension's JavaScript, compiled from extension/.
  compiled = callPackage ./extension { };

  # Screen shapes an anchored wallpaper is cropped for; each monitor shows the
  # closest crop, which GNOME can only zoom about its center.
  shapes = [ [ 16 9 ] [ 16 10 ] [ 21 9 ] [ 32 9 ] [ 3 2 ] [ 4 3 ] [ 5 4 ] ];
  shapeName = shape: "${toString (lib.elemAt shape 0)}x${toString (lib.elemAt shape 1)}";

  # A crop as the top bar's backdrop (see panelBackdrop.ts): blurred and
  # darkened as Blur my Shell's default blur does, and shrunk, since GNOME's
  # zooming it back up to fill the monitor can't lose any detail it still has.
  # The blur's spread is a fraction of the image's height, so it looks the
  # same at any size it's shown.
  blurredHeight = 270;
  blurredSigma = 6;
  blurredBrightness = 60;
  blur = from: to: ''
    magick ${from} -resize x${toString blurredHeight} -blur 0x${toString blurredSigma} \
      -fill black -colorize ${toString (100 - blurredBrightness)}% ${to}
  '';

  # [{ aspect; file; blurred; }]: the image cropped to each shape about its
  # anchor.
  crops = { image, anchor ? null, ... }:
    if anchor == null then
      let
        blurred = runCommand "wallpaper-blurred.png" { nativeBuildInputs = [ imagemagick ]; } (blur image "png:$out");
      in
      [ { aspect = 1; file = image; inherit blurred; } ]
    else
      let
        cropped = runCommand "wallpaper-crops" { nativeBuildInputs = [ imagemagick ]; } ''
          mkdir $out
          read width height < <(magick identify -format '%w %h\n' ${image})
          for shape in ${lib.concatMapStringsSep " " shapeName shapes}; do
            geometry=$(awk -v W=$width -v H=$height -v w=''${shape%x*} -v h=''${shape#*x} \
              -v ax=${toString anchor.x} -v ay=${toString anchor.y} 'BEGIN {
                if (W * h > H * w) { cw = int(H * w / h); ch = H } else { cw = W; ch = int(W * h / w) }
                printf "%dx%d+%d+%d", cw, ch, int((W - cw) * ax), int((H - ch) * ay)
              }')
            magick ${image} -crop "$geometry" +repage -quality 92 $out/$shape.jpg
            ${blur "$out/$shape.jpg" "$out/$shape-blurred.png"}
          done
        '';
      in
      map (shape: {
        aspect = lib.elemAt shape 0 * 1.0 / lib.elemAt shape 1;
        file = "${cropped}/${shapeName shape}.jpg";
        blurred = "${cropped}/${shapeName shape}-blurred.png";
      }) shapes;

  schemes = map (name:
    let desktop = themes.${name}.desktop; in
    builtins.removeAttrs desktop [ "anchor" ]
    // { theme = name; }
    // lib.optionalAttrs (desktop ? image) { image = crops desktop; }
  ) workspaces;

  # A theme's tint and accent, as St's inherited tint properties (see
  # patches/st-tint.patch).
  tintDeclarations = { tint, ui, ... }: ''
    -st-tint-hue: ${toString tint.hue};
    -st-tint-saturation: ${toString tint.saturation};
    -st-tint-accent-color: ${ui.accent};
    -st-tint-accent-fg-color: ${ui.accentForeground};
  '';
  themeRules = lib.concatStrings (lib.mapAttrsToList (name: theme: ''

    .ws-${name} {
    ${tintDeclarations theme}}
  '') themes);

  # The first workspace's colors for the whole shell, for a stylesheet the
  # shell loads before extensions (see session-mode.nix). The extension's own
  # rules for the same widgets come later, so they win once it loads.
  first = themes.${lib.head workspaces};
  startupCss = ''

    stage {
    ${tintDeclarations first}}
    #panel,
    #overviewGroup {
      background-color: ${first.desktop.panel};
    }
    #dash .dash-background {
      background-color: ${first.desktop.dock};
    }
  '';
in
stdenvNoCC.mkDerivation {
  pname = "gnome-shell-extension-workspace-colors";
  version = "1";
  src = lib.fileset.toSource {
    root = ./extension;
    fileset = lib.fileset.unions [ ./extension/metadata.json ./extension/stylesheet.css ];
  };
  installPhase = ''
    dir=$out/share/gnome-shell/extensions/${uuid}
    install -Dm644 -t $dir metadata.json ${compiled}/*.js
    install -Dm644 ${writeText "schemes.json" (builtins.toJSON schemes)} $dir/schemes.json
    install -Dm644 ${writeText "cursor.json" (builtins.toJSON { accent = cursorAccent; })} $dir/cursor.json
    cat stylesheet.css ${writeText "themes.css" themeRules} > $dir/stylesheet.css
  '';
  passthru = {
    extensionUuid = uuid;
    inherit (compiled) types;
    inherit startupCss;
  };
}
