{ pkgs, ... }:
let
  codexbar = pkgs.callPackage ../pkgs/codexbar.nix { };
  colloidIcons = pkgs.callPackage ../pkgs/colloid-icons.nix { };
  # Sidebars ask mutter to blur just what's behind them (see workspace-colors'
  # stylesheets.nix). Blur my Shell blurs the shell's menus, notifications and
  # OSDs, which GNOME doesn't yet; once it does, drop Blur my Shell: the top
  # bar and dock show pre-blurred wallpapers (see workspace-colors'
  # wallpaperStrip.ts).
  roundedBlur = pkgs.callPackage ../pkgs/gnome-rounded-blur.nix { };
  # v78 (nixpkgs has 72) blurs menus, notifications and OSDs.
  blurMyShell = pkgs.gnomeExtensions.blur-my-shell.overrideAttrs (old: {
    version = "78";
    src = pkgs.fetchzip {
      url = "https://extensions.gnome.org/extension-data/blur-my-shellaunetx.v78.shell-extension.zip";
      hash = "sha256-HlaJCzOdjs7L/36tr54SEvulyqynNm0teatftZlpM+8=";
      stripRoot = false;
    };
  });
  # Extensions whose releases stop at GNOME 50, let load on 51; drop each once
  # its release lists 51.
  forShell51 = extension: extension.overrideAttrs (old: {
    postPatch = (old.postPatch or "") + ''
      substituteInPlace metadata.json --replace-fail '"50"' '"50", "51"'
    '';
  });
  # Usage text (showInPanel, in dconf) sits on the left of the panel. GNOME 51
  # dropped St.BoxLayout's vertical for orientation.
  codexbarExtension = forShell51 (pkgs.gnomeExtensions.codexbar.overrideAttrs (old: {
    patches = (old.patches or [ ]) ++ [ ../pkgs/codexbar-extension-left.patch ];
    postPatch = (old.postPatch or "") + ''
      substituteInPlace extension.js \
        --replace-fail 'vertical: true' 'orientation: Clutter.Orientation.VERTICAL' \
        --replace-fail 'vertical: false' 'orientation: Clutter.Orientation.HORIZONTAL'
    '';
  }));
in
{
  imports = [ ./shell-theme.nix ./workspace-colors.nix ./login-background.nix ];

  # Smooth window paths as the overview opens and closes. Between the session
  # and the window picker, windows move in a straight line relative to the
  # workspace, from their own size to their slots in the window picker, so a
  # centered window doesn't drift or change size in jumps, and a fullscreen
  # one doesn't uncover the workspace background's fill. Windows smaller than
  # their slots grow about their centers, and only as they head to them, so
  # leaving the app grid doesn't snap them to slot size halfway.
  nixpkgs.overlays = [
    (final: prev: {
      gnome-shell = prev.gnome-shell.overrideAttrs (old: {
        patches = (old.patches or [ ]) ++ [ ../pkgs/gnome-shell-overview-windows.patch ];
      });
    })
  ];

  services = {
    displayManager.gdm.enable = true;
    desktopManager.gnome.enable = true;
    # Rounds Blur my Shell's dynamic blur.
    desktopManager.gnome.sessionPath = [ roundedBlur ];
  };

  environment.gnome.excludePackages = (with pkgs; [
    gnome-text-editor
    gnome-tour
    gnome-console
    epiphany
    seahorse
  ]);

  users.users.hans.packages = with pkgs; [
    ptyxis
    gnome-tweaks
    gnome-connections
    apostrophe
    colloidIcons
    gnomeExtensions.auto-move-windows
    gnomeExtensions.caffeine
    gnomeExtensions.user-themes
    gnomeExtensions.just-perfection
    gnomeExtensions.dash-to-dock
    blurMyShell
    gnomeExtensions.vitals
    gnomeExtensions.appindicator
    gnomeExtensions.gsconnect
    (forShell51 gnomeExtensions.tailscale-status)
    codexbarExtension
    codexbar
  ];

  # GTK 3 only knows Adwaita-dark as an installed theme; without it, apps that
  # read the GTK theme instead of the portal (Electron under X11) see light.
  environment.systemPackages = [ pkgs.gnome-themes-extra ];

  # The CodexBar extension only probes fixed paths for its CLI, not PATH.
  home-manager.users.hans.home.file.".local/bin/codexbar".source =
    "${codexbar}/bin/codexbar";
}
