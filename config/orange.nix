{ pkgs, avalon-server, ... }:

{
  imports = [
    /home/hans/.dotfiles/nix/shared.nix
    /home/hans/.dotfiles/nix/boot/systemd.nix
    /home/hans/.dotfiles/nix/gpu/nvidia.nix
    /home/hans/.dotfiles/nix/de/gnome.nix
    /home/hans/.dotfiles/nix/remote/rdp.nix
    # /home/hans/.dotfiles/nix/backup/usb.nix
  ];

  networking.hostName = "orange";

  # Serves models remotely, so never suspend or hibernate (including GDM/GNOME idle)
  systemd.sleep.settings.Sleep = {
    AllowSuspend = "no";
    AllowHibernation = "no";
    AllowHybridSleep = "no";
    AllowSuspendThenHibernate = "no";
  };
  services.displayManager.gdm.autoSuspend = false;

  # The LLM server (~/models/tune/NOTES.md), started by hand:
  # `systemctl --user start avalon` loads the model and `stop` unloads it. After
  # an idle hour it unloads itself, and the next request loads it again (~15 s).
  # Lingering keeps it running without a login session.
  users.users.hans.linger = true;
  systemd.user.services.avalon = {
    description = "Avalon llama-server on port 8080";
    serviceConfig = {
      ExecStart = "${avalon-server}/bin/avalon-server --sleep-idle-seconds 3600";
      MemorySwapMax = 0;
      # then SIGKILL: a hung slot ignores SIGTERM
      TimeoutStopSec = 20;
    };
  };

  # Shrink ext4's root-reserved space on / from the default 5% (~42G) to 1%
  systemd.services.root-reserved-blocks = {
    description = "Set ext4 reserved blocks on / to 1%";
    wantedBy = [ "multi-user.target" ];
    serviceConfig = {
      Type = "oneshot";
      ExecStart = "${pkgs.e2fsprogs}/bin/tune2fs -m 1 /dev/disk/by-uuid/893f3f0b-b74f-4e3b-a25b-b46c5ebe449d";
    };
  };
}
