{
  description = "A simple NixOS flake";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.11";
    nixpkgs-unstable.url = "github:NixOS/nixpkgs/nixos-unstable";
    # MTGO's wine carries patches, so it has no binary cache; pinned so that
    # updating nixpkgs doesn't recompile it
    nixpkgs-wine.url = "github:NixOS/nixpkgs/cf5e76507c6e23b59f7e0ffcc7baa2a39ddd8442";
    # Avalon's build is tested against this nixpkgs (CUDA 12.8); pinned so that
    # updating nixpkgs-unstable doesn't recompile or break it
    nixpkgs-avalon.url = "github:NixOS/nixpkgs/2786a2a72088ecf32aea5b3ec52099e6a7cff78f";
    chaotic.url = "github:chaotic-cx/nyx/nyxpkgs-unstable";
    nixos-hardware = {
      url = "github:NixOS/nixos-hardware";
      inputs.nixpkgs.follows = "nixpkgs";
    };
    stylix = {
      url = "github:nix-community/stylix"; # TODO: release-26.11 once cut
      inputs.nixpkgs.follows = "nixpkgs";
    };
    home-manager = {
      url = "github:nix-community/home-manager"; # TODO: release-26.11 once cut
      inputs.nixpkgs.follows = "nixpkgs";
    };
    llm-agents = {
      url = "github:numtide/llm-agents.nix";
      # llm-agents pins nixpkgs (25.11-era), which is required for its
      # packages to evaluate (e.g. pnpm_11); following our nixpkgs here breaks it.
      inputs.nixpkgs.follows = "nixpkgs-unstable";
    };
    # Avalon's source only; built by nix/pkgs/avalon.nix
    avalon = {
      url = "github:freriadoc/Avalon/2526ed9b4faa39dc1f18f681b567606d93229050";
      flake = false;
    };
  };

  outputs = { 
      nixpkgs,
      nixpkgs-unstable,
      nixpkgs-wine,
      nixpkgs-avalon,
      stylix,
      home-manager,
      llm-agents,
      chaotic,
      nixos-hardware,
      ...
  }@inputs: {
    # The LLM server on orange: `nix run ~/.dotfiles#avalon` (see ~/models/tune/NOTES.md)
    packages.x86_64-linux = let
      pkgs = import nixpkgs-avalon {
        system = "x86_64-linux";
        config = {
          allowUnfree = true;
          cudaSupport = true;
          cudaCapabilities = [ "8.9" ]; # RTX 4080 SUPER
        };
      };
    in rec {
      avalon-llama-server = pkgs.callPackage ./nix/pkgs/avalon.nix {
        src = inputs.avalon;
        cudaPackages = pkgs.cudaPackages_12_8;
      };
      avalon = pkgs.callPackage ./nix/pkgs/avalon-server.nix {
        avalon = avalon-llama-server;
      };
    };

    nixosConfigurations.orange = nixpkgs.lib.nixosSystem {
      specialArgs = let
        system = "x86_64-linux";
      in {
        pkgs-unstable = import nixpkgs-unstable {
          inherit system;
          config.allowUnfree = true;
        };
        pkgs-llm-agents = llm-agents.packages.${system};
        pkgs-wine = import nixpkgs-wine { inherit system; };
        avalon-server = inputs.self.packages.${system}.avalon;
      };

      system = "x86_64-linux";

      modules = [
        stylix.nixosModules.stylix
        chaotic.nixosModules.default
        ./config/orange.nix
        home-manager.nixosModules.home-manager {
          home-manager.useUserPackages = true;
          home-manager.users.hans = {
            imports = [ ./home/shared.nix ];
          };
        }
      ];
    };

    nixosConfigurations.framework = nixpkgs.lib.nixosSystem {
      specialArgs = let
        system = "x86_64-linux";
      in {
        pkgs-unstable = import nixpkgs-unstable {
          inherit system;
          config.allowUnfree = true;
        };
        pkgs-llm-agents = llm-agents.packages.${system};
        pkgs-wine = import nixpkgs-wine { inherit system; };
      };

      system = "x86_64-linux";
      
      modules = [
        stylix.nixosModules.stylix
        chaotic.nixosModules.default
        nixos-hardware.nixosModules.framework-16-amd-ai-300-series
        ./config/framework.nix
        home-manager.nixosModules.home-manager {
          home-manager.useUserPackages = true;
          home-manager.users.hans = {
            imports = [ ./home/shared.nix ];
          };
        }
      ];
    };
  };
}
