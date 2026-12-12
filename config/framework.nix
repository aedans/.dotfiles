{ pkgs, ... }:

{
  imports = [
    /home/hans/.dotfiles/nix/shared.nix
    /home/hans/.dotfiles/nix/boot/systemd.nix
    /home/hans/.dotfiles/nix/de/gnome.nix
  ];

  networking.hostName = "framework";

  # BIOS and input module firmware updates via `fwupdmgr update`.
  services.fwupd.enable = true;

  # The Goodix reader in the power button; Secrets uses it for quick unlock.
  services.fprintd.enable = true;

  # A fingerprint login gives PAM no password to unlock the login keyring with,
  # so the greeter is password-only. The lock screen runs the same
  # gdm-fingerprint PAM service, so it stays installed; only the greeter's
  # dconf turns fingerprint off.
  programs.dconf.profiles.gdm.databases = [
    {
      settings."org/gnome/login-screen".enable-fingerprint-authentication = false;
    }
  ];

  # Claude Code against the llama-server on orange, which speaks Anthropic's
  # Messages API. Every model alias maps to the one loaded model, the dummy
  # token keeps the claude.ai login out of it, and a separate config dir keeps
  # these sessions out of the normal history. Permissions are skipped because
  # auto mode's classifier requests (~32k tokens each) evict the conversation
  # from the server's single-slot cache. Nothing reviews the tool calls, so it
  # runs in bubblewrap: the filesystem is read-only except the project (the git
  # repo around the working directory, else the directory itself), /tmp, the
  # config dir and ~/.cache (Nix's eval and fetcher caches; npm's is moved
  # there). The network is shared.
  programs.fish.interactiveShellInit = ''
    function claude-local --wraps claude
      set -lx ANTHROPIC_BASE_URL http://orange:8080
      set -lx ANTHROPIC_AUTH_TOKEN local
      for var in ANTHROPIC_MODEL ANTHROPIC_DEFAULT_OPUS_MODEL ANTHROPIC_DEFAULT_SONNET_MODEL ANTHROPIC_DEFAULT_HAIKU_MODEL CLAUDE_CODE_SUBAGENT_MODEL
        set -lx $var qwen
      end
      set -lx CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC 1
      set -lx CLAUDE_CONFIG_DIR ~/.claude-local
      set -l project (git rev-parse --show-toplevel 2>/dev/null; or pwd)
      if contains -- $project / $HOME
        echo "claude-local: $project would be writable; run it in a project directory" >&2
        return 1
      end
      set -lx npm_config_cache ~/.cache/npm
      mkdir -p $CLAUDE_CONFIG_DIR ~/.cache
      ${pkgs.bubblewrap}/bin/bwrap --ro-bind / / --dev /dev --proc /proc \
        --bind /tmp /tmp --bind ~/.cache ~/.cache --bind $CLAUDE_CONFIG_DIR $CLAUDE_CONFIG_DIR \
        --bind $project $project \
        --unshare-all --share-net --die-with-parent --chdir $PWD \
        claude --dangerously-skip-permissions $argv
    end
  '';
}
